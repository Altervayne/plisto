/*
 * The MP3 frame table: one entry per Layer III frame of the audio, read in one streaming pass that
 * holds only the frame headers in memory. Frames follow each other with no gap; the first bytes
 * that are not a whole frame of the same stream, such as a Lyrics3 tag, end the frames, and they
 * and everything after them up to the trailing tags are kept as stored after the last frame.
 */

// -- Library Imports --
use std::io::{BufReader, Read, Seek, SeekFrom};
use std::ops::Range;

// -- Local Imports --
use super::{frame_header, FrameHeader, Version};
use crate::file_writes::container::pace::Pace;
use crate::file_writes::verify::WalkError;

/// The bytes of a frame read for its table entry: the header, a CRC and the main_data_begin field.
const HEAD_READ: usize = 8;

/// The buffer the frames are read through.
const READ_BYTES: usize = 1 << 16;

/// One frame of the audio.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub struct Frame {
    pub at: u64,
    pub len: u32,
    /// How many bytes of main data before this frame's own it reads, from the frames before it.
    pub main_data_begin: u16,
    /// The main data bytes the frame carries after its header, CRC and side information.
    pub main_len: u32,
}

impl Frame {
    pub fn end(&self) -> u64 {
        self.at + u64::from(self.len)
    }
}

/// The frames of an MP3 audio range.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct FrameTable {
    pub frames: Vec<Frame>,
    /// The bytes after the last frame, up to the end of the audio range.
    pub trailing: Range<u64>,
}

impl FrameTable {
    /// The bytes the frames in `frames` take.
    pub fn bytes(&self, frames: Range<usize>) -> u64 {
        self.frames[frames].iter().map(|f| u64::from(f.len)).sum()
    }
}

/// Reads the frames filling `audio` of `reader`. Every frame must have the version and sample rate
/// of `first`, the stream's first frame; one that does not refuses the file.
pub fn frame_table<R: Read + Seek>(
    reader: &mut R,
    audio: Range<u64>,
    first: &FrameHeader,
    pace: &mut Pace,
) -> Result<FrameTable, WalkError> {
    reader.seek(SeekFrom::Start(audio.start))?;
    let mut buffered = BufReader::with_capacity(READ_BYTES, reader);
    let mut frames = Vec::new();
    let mut at = audio.start;
    let mut head = [0u8; HEAD_READ];
    while audio.end - at >= HEAD_READ as u64 {
        buffered.read_exact(&mut head)?;
        let Some(header) = frame_header([head[0], head[1], head[2], head[3]]) else {
            break;
        };
        if header.version != first.version || header.sample_rate != first.sample_rate {
            return Err(WalkError::Unparsed(format!(
                "the frame at {at} belongs to another stream"
            )));
        }
        if at + header.len > audio.end {
            break;
        }
        frames.push(Frame {
            at,
            len: header.len as u32,
            main_data_begin: main_data_begin(&head, &header),
            main_len: header.len.saturating_sub(header.data_at()) as u32,
        });
        buffered.seek_relative(header.len as i64 - HEAD_READ as i64)?;
        at += header.len;
        pace.advance(header.len)?;
    }
    Ok(FrameTable {
        frames,
        trailing: at..audio.end,
    })
}

// The main_data_begin field at the start of the side information: 9 bits in MPEG-1, 8 otherwise.
fn main_data_begin(head: &[u8; HEAD_READ], header: &FrameHeader) -> u16 {
    let at = if header.protected { 6 } else { 4 };
    let side = u16::from_be_bytes([head[at], head[at + 1]]);
    match header.version {
        Version::Mpeg1 => side >> 7,
        _ => side >> 8,
    }
}

/// The most frames the estimate of `estimated_frames` averages.
pub const ESTIMATE_FRAMES: usize = 17;

/// The frames a decoder counts in a stream with no info frame to state them: the stream length
/// divided by the average length of its first frames, the first 17 or the first 16 KiB, rounded
/// down. symphonia ends the stream there, so the frames past the estimate do not decode.
pub fn estimated_frames(first_lens: &[u32], stream_len: u64) -> u64 {
    const MAX_LEN: u64 = 16 * 1024;
    let (mut frames, mut bytes) = (0usize, 0u64);
    for &len in first_lens {
        frames += 1;
        bytes += u64::from(len);
        if frames >= ESTIMATE_FRAMES || bytes > MAX_LEN {
            return (stream_len as f64 / (bytes as f64 / frames as f64)) as u64;
        }
    }
    // A stream too short to average decodes in full.
    u64::MAX
}
