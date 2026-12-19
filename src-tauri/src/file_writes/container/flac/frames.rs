/*
 * The FLAC frame walker. A frame stores no length, so a frame ends where the next valid header
 * starts: a sync code at a point where the CRC-16 of the bytes so far holds, followed by a header
 * whose CRC-8 holds and whose frame number is the next one. The last frame ends at the end of the
 * range, where its CRC-16 must hold too. Only fixed-blocksize streams numbered from 0 are read; a
 * variable-blocksize stream counts samples in its headers and is refused. Bytes are read through a
 * window of one frame plus one read, so memory stays bounded whatever the stream's length.
 */

// -- Library Imports --
use std::io::{Read, Seek, SeekFrom};
use std::ops::Range;

use symphonia::core::checksum::{Crc16Ansi, Crc8Ccitt};
use symphonia::core::io::Monitor;

// -- Local Imports --
use crate::file_writes::container::pace::Pace;
use crate::file_writes::verify::WalkError;

/// The longest frame header: sync and codes, a 6-byte frame number, a 16-bit block size, a 16-bit
/// sample rate and the CRC-8.
pub const MAX_HEADER_LEN: usize = 4 + 6 + 2 + 2 + 1;

/// The bytes read into the window at a time.
const READ_BYTES: usize = 1 << 16;

/// A parsed frame header.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct Header {
    /// The header's length, CRC-8 included.
    pub len: usize,
    /// Where the coded frame number starts, and its length.
    pub number_at: usize,
    pub number_len: usize,
    pub number: u64,
    pub block_size: u32,
    /// Whether the stream counts samples instead of frames.
    pub variable: bool,
}

/// Parses the frame header at the start of `bytes`; None when it is not one or its CRC-8 fails.
pub fn parse_header(bytes: &[u8]) -> Option<Header> {
    if bytes.len() < 5 || bytes[0] != 0xFF || bytes[1] & 0xFE != 0xF8 {
        return None;
    }
    let variable = bytes[1] & 1 == 1;
    let (size_code, rate_code) = (bytes[2] >> 4, bytes[2] & 0x0F);
    let (channels, sample_size) = (bytes[3] >> 4, (bytes[3] >> 1) & 0x07);
    if size_code == 0 || rate_code == 15 || channels > 10 || sample_size == 3 || bytes[3] & 1 != 0 {
        return None;
    }
    let number_at = 4;
    let number_len = match bytes[number_at].leading_ones() as usize {
        0 => 1,
        n @ 2..=6 => n,
        7 if variable => 7,
        _ => return None,
    };
    let coded = bytes.get(number_at..number_at + number_len)?;
    let first_bits = match number_len {
        1 => 7,
        n => 7 - n as u32,
    };
    let mut number = u64::from(coded[0]) & ((1 << first_bits) - 1);
    for &b in &coded[1..] {
        if b & 0xC0 != 0x80 {
            return None;
        }
        number = (number << 6) | u64::from(b & 0x3F);
    }
    let mut at = number_at + number_len;
    let block_size = match size_code {
        1 => 192,
        2..=5 => 576 << (size_code - 2),
        6 => u32::from(*bytes.get(at)?) + 1,
        7 => u32::from(u16::from_be_bytes([*bytes.get(at)?, *bytes.get(at + 1)?])) + 1,
        _ => 256 << (size_code - 8),
    };
    at += match size_code {
        6 => 1,
        7 => 2,
        _ => 0,
    };
    at += match rate_code {
        12 => 1,
        13 | 14 => 2,
        _ => 0,
    };
    let crc = *bytes.get(at)?;
    if crc8(&bytes[..at]) != crc {
        return None;
    }
    Some(Header {
        len: at + 1,
        number_at,
        number_len,
        number,
        block_size,
        variable,
    })
}

/// The header `bytes`, parsed as `header`, with the frame number `number` and its CRC-8.
pub fn renumbered(bytes: &[u8], header: &Header, number: u64) -> Vec<u8> {
    let mut out = bytes[..header.number_at].to_vec();
    out.extend(coded_number(number));
    out.extend_from_slice(&bytes[header.number_at + header.number_len..header.len - 1]);
    out.push(crc8(&out));
    out
}

/// The frame number `n` in the UTF-8 style coding of frame headers.
pub fn coded_number(n: u64) -> Vec<u8> {
    if n < 0x80 {
        return vec![n as u8];
    }
    let len = (2..=7).find(|&len| n < 1u64 << (5 * len + 1)).unwrap_or(7);
    let mut out = vec![0u8; len];
    let mut rest = n;
    for b in out[1..].iter_mut().rev() {
        *b = 0x80 | (rest & 0x3F) as u8;
        rest >>= 6;
    }
    out[0] = (0xFF00u16 >> len) as u8 | rest as u8;
    out
}

pub fn crc8(bytes: &[u8]) -> u8 {
    let mut crc = Crc8Ccitt::new(0);
    crc.process_buf_bytes(bytes);
    crc.crc()
}

/// The CRC-16 of a frame made of `header` and then `body`.
pub fn crc16(header: &[u8], body: &[u8]) -> u16 {
    let mut crc = Crc16Ansi::new(0);
    crc.process_buf_bytes(header);
    crc.process_buf_bytes(body);
    crc.crc()
}

/// One frame: its range in the file, its header, and its index in the stream.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct Frame {
    pub range: Range<u64>,
    pub header: Header,
    pub index: u64,
}

/// Walks the frames filling `range` of `reader`, handing each frame and its bytes to `each`. Every
/// frame but the last must hold `block_size` samples, and the last at most that.
pub fn walk_frames<R, E>(
    reader: &mut R,
    range: Range<u64>,
    block_size: u32,
    pace: &mut Pace,
    mut each: impl FnMut(&Frame, &[u8]) -> Result<(), E>,
) -> Result<(), E>
where
    R: Read + Seek,
    E: From<WalkError>,
{
    let mut window = Window {
        bytes: Vec::new(),
        start: range.start,
        end: range.end,
    };
    reader
        .seek(SeekFrom::Start(range.start))
        .map_err(WalkError::from)?;
    let mut index = 0u64;
    while window.start < range.end {
        window.fill(reader, MAX_HEADER_LEN, pace)?;
        let header = parse_header(&window.bytes)
            .ok_or_else(|| unparsed(format!("no frame header at {}", window.start)))?;
        check(&header, index, block_size)?;
        let len = frame_len(reader, &mut window, &header, index, block_size, pace)?;
        let frame = Frame {
            range: window.start..window.start + len as u64,
            header,
            index,
        };
        if frame.range.end < range.end && frame.header.block_size != block_size {
            return Err(unparsed(format!("frame {index} is short")).into());
        }
        each(&frame, &window.bytes[..len])?;
        window.bytes.drain(..len);
        window.start = frame.range.end;
        index += 1;
    }
    Ok(())
}

// The bytes of the file from the start of the current frame, read ahead up to `end`.
struct Window {
    bytes: Vec<u8>,
    start: u64,
    end: u64,
}

impl Window {
    fn read_end(&self) -> u64 {
        self.start + self.bytes.len() as u64
    }

    // Reads until the window holds `need` bytes or reaches the end.
    fn fill<R: Read>(
        &mut self,
        reader: &mut R,
        need: usize,
        pace: &mut Pace,
    ) -> Result<(), WalkError> {
        while self.bytes.len() < need && self.read_end() < self.end {
            let n = (self.end - self.read_end()).min(READ_BYTES as u64) as usize;
            let at = self.bytes.len();
            self.bytes.resize(at + n, 0);
            reader.read_exact(&mut self.bytes[at..])?;
            pace.advance(n as u64)?;
        }
        Ok(())
    }
}

// The length of the frame at the start of the window: up to the next valid header, or to the end.
fn frame_len<R: Read>(
    reader: &mut R,
    window: &mut Window,
    header: &Header,
    index: u64,
    block_size: u32,
    pace: &mut Pace,
) -> Result<usize, WalkError> {
    let mut crc = Crc16Ansi::new(0);
    // A frame holds at least its header, one subframe byte and its CRC-16.
    let first = header.len + 3;
    window.fill(reader, first, pace)?;
    let mut at = header.len.min(window.bytes.len());
    crc.process_buf_bytes(&window.bytes[..at]);
    loop {
        window.fill(reader, at + MAX_HEADER_LEN, pace)?;
        if at == window.bytes.len() {
            return match at >= first && crc.crc() == 0 {
                true => Ok(at),
                false => Err(unparsed(format!(
                    "frame {index} fails its CRC-16, or bytes follow the last frame"
                ))),
            };
        }
        if at >= first && crc.crc() == 0 && window.bytes[at] == 0xFF {
            let next = parse_header(&window.bytes[at..]);
            if next
                .is_some_and(|h| h.number == index + 1 && !h.variable && h.block_size <= block_size)
            {
                return Ok(at);
            }
        }
        crc.process_byte(window.bytes[at]);
        at += 1;
    }
}

// Refuses a header outside the walked grammar.
fn check(header: &Header, index: u64, block_size: u32) -> Result<(), WalkError> {
    if header.variable {
        return Err(unparsed("a variable-blocksize stream"));
    }
    if header.number != index {
        let n = header.number;
        return Err(unparsed(format!("frame {index} is numbered {n}")));
    }
    if header.block_size > block_size {
        return Err(unparsed(format!(
            "frame {index} is longer than its stream's blocks"
        )));
    }
    Ok(())
}

fn unparsed(detail: impl Into<String>) -> WalkError {
    WalkError::Unparsed(detail.into())
}
