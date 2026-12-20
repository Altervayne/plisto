/*
 * The Xing or Info header of an MP3's first frame and the LAME tag after it, read and rewritten for
 * a trim. The Xing fields give the frame count, the byte count and a seek table of 100 points; the
 * LAME tag gives the encoder delay and padding that make playback gapless, ReplayGain values, the
 * music length, a CRC of the music and a CRC of the tag itself. Both CRCs are CRC-16/ARC. A decoder
 * honours the delay only when the encoder name is LAME, Lavf or Lavc, and for LAME only when the tag
 * CRC holds, so a stream is gapless only under the same rule.
 */

// -- Library Imports --
use std::io::{self, Read, Seek};
use std::ops::Range;

use symphonia::core::checksum::Crc16AnsiLe;
use symphonia::core::io::Monitor;

// -- Local Imports --
use crate::file_writes::container::emit::BLOCK_BYTES;
use crate::file_writes::container::hash::read_blocks;
use crate::file_writes::container::pace::{Pace, Paused};

/// The Xing flags of the frame count, the byte count and the seek table.
const FRAMES_FLAG: u32 = 0x1;
const BYTES_FLAG: u32 = 0x2;
const TOC_FLAG: u32 = 0x4;
const QUALITY_FLAG: u32 = 0x8;

/// The points of a Xing seek table.
pub const TOC_LEN: usize = 100;

/// The encoder names whose delay and padding a decoder applies.
const GAPLESS_ENCODERS: [&[u8; 4]; 3] = [b"LAME", b"Lavf", b"Lavc"];

// Offsets in a LAME tag, from its encoder name.
const REPLAYGAIN: Range<usize> = 11..19;
const DELAY_PADDING: usize = 21;
const MUSIC_LENGTH: usize = 28;
const MUSIC_CRC: usize = 32;
const TAG_CRC: usize = 34;
const LAME_LEN: usize = 36;

/// Where the fields of an info frame sit, as offsets in the frame.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub struct Fields {
    pub frames: Option<usize>,
    pub bytes: Option<usize>,
    pub toc: Option<usize>,
    /// The encoder tag, when the frame holds a whole one.
    pub lame: Option<usize>,
}

impl Fields {
    /// Reads the field offsets of the Xing or Info header at `tag_at` of `frame`, with the encoder
    /// tag the walker found at `encoder_at`.
    pub fn read(frame: &[u8], tag_at: usize, encoder_at: Option<usize>) -> Option<Fields> {
        let flags = u32::from_be_bytes(frame.get(tag_at + 4..tag_at + 8)?.try_into().ok()?);
        let mut at = tag_at + 8;
        let mut field = |flag: u32, len: usize| {
            let here = (flags & flag != 0).then_some(at);
            if here.is_some() {
                at += len;
            }
            here
        };
        let frames = field(FRAMES_FLAG, 4);
        let bytes = field(BYTES_FLAG, 4);
        let toc = field(TOC_FLAG, TOC_LEN);
        field(QUALITY_FLAG, 4);
        if at > frame.len() {
            return None;
        }
        let lame = encoder_at.filter(|&q| q + LAME_LEN <= frame.len());
        Some(Fields {
            frames,
            bytes,
            toc,
            lame,
        })
    }

    pub fn frame_count(&self, frame: &[u8]) -> Option<u32> {
        self.frames.map(|at| be32(frame, at))
    }

    pub fn byte_count(&self, frame: &[u8]) -> Option<u32> {
        self.bytes.map(|at| be32(frame, at))
    }

    /// The delay and padding the stream decodes with: Some only when a decoder applies them.
    pub fn gapless(&self, frame: &[u8]) -> Option<(u64, u64)> {
        let q = self.lame?;
        let name: &[u8; 4] = frame[q..q + 4].try_into().ok()?;
        // The decoder checks the tag CRC of a LAME tag only, as the frame is unprotected.
        if !GAPLESS_ENCODERS.contains(&name) || (name == b"LAME" && !self.tag_crc_holds(frame)) {
            return None;
        }
        let packed = u32::from_be_bytes([
            0,
            frame[q + DELAY_PADDING],
            frame[q + DELAY_PADDING + 1],
            frame[q + DELAY_PADDING + 2],
        ]);
        Some((u64::from(packed >> 12), u64::from(packed & 0xFFF)))
    }

    /// Whether the LAME tag CRC matches the frame bytes before it.
    pub fn tag_crc_holds(&self, frame: &[u8]) -> bool {
        let Some(q) = self.lame else {
            return false;
        };
        let stored = u16::from_be_bytes([frame[q + TAG_CRC], frame[q + TAG_CRC + 1]]);
        crc16_arc(&frame[..q + TAG_CRC]) == stored
    }

    /// Whether the LAME tag holds a ReplayGain peak or gain.
    pub fn has_replaygain(&self, frame: &[u8]) -> bool {
        self.lame.is_some_and(|q| {
            frame[q + REPLAYGAIN.start..q + REPLAYGAIN.end]
                .iter()
                .any(|&b| b != 0)
        })
    }
}

/// The values a trimmed stream's info frame states.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct Stream {
    pub frames: u32,
    pub bytes: u32,
    pub toc: [u8; TOC_LEN],
}

/// The LAME fields of a gapless trim.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub struct Gapless {
    pub delay: u64,
    pub padding: u64,
    pub music_length: u32,
    pub music_crc: u16,
}

/// `frame` with the stream's counts and seek table and the LAME ReplayGain fields cleared, and on a
/// gapless trim the delay, padding, music length and music CRC. The tag CRC is recomputed when it
/// held in `frame`, so a tag a decoder trusted stays trusted.
pub fn rewritten(
    frame: &[u8],
    fields: &Fields,
    stream: &Stream,
    gapless: Option<&Gapless>,
) -> Vec<u8> {
    let mut out = frame.to_vec();
    if let Some(at) = fields.frames {
        out[at..at + 4].copy_from_slice(&stream.frames.to_be_bytes());
    }
    if let Some(at) = fields.bytes {
        out[at..at + 4].copy_from_slice(&stream.bytes.to_be_bytes());
    }
    if let Some(at) = fields.toc {
        out[at..at + TOC_LEN].copy_from_slice(&stream.toc);
    }
    let Some(q) = fields.lame else {
        return out;
    };
    out[q + REPLAYGAIN.start..q + REPLAYGAIN.end].fill(0);
    if let Some(g) = gapless {
        let packed = ((g.delay as u32) << 12) | g.padding as u32;
        out[q + DELAY_PADDING..q + DELAY_PADDING + 3].copy_from_slice(&packed.to_be_bytes()[1..]);
        out[q + MUSIC_LENGTH..q + MUSIC_LENGTH + 4].copy_from_slice(&g.music_length.to_be_bytes());
        out[q + MUSIC_CRC..q + MUSIC_CRC + 2].copy_from_slice(&g.music_crc.to_be_bytes());
    }
    if fields.tag_crc_holds(frame) {
        let crc = crc16_arc(&out[..q + TAG_CRC]);
        out[q + TAG_CRC..q + TAG_CRC + 2].copy_from_slice(&crc.to_be_bytes());
    }
    out
}

/// The music length a LAME tag stores.
pub fn music_length(frame: &[u8], fields: &Fields) -> Option<u32> {
    fields.lame.map(|q| be32(frame, q + MUSIC_LENGTH))
}

/// The seek table of a stream whose info frame is `info_len` bytes and whose frames have the
/// lengths `lens`: point i is the byte position, in 256ths of `bytes`, of the frame at i percent
/// of the frames.
pub fn toc(info_len: u64, lens: &[u32], bytes: u32) -> [u8; TOC_LEN] {
    let mut starts = Vec::with_capacity(lens.len());
    let mut at = info_len;
    for &len in lens {
        starts.push(at);
        at += u64::from(len);
    }
    let mut out = [0u8; TOC_LEN];
    for (i, point) in out.iter_mut().enumerate() {
        let frame = i * lens.len() / TOC_LEN;
        let offset = starts.get(frame).copied().unwrap_or(at);
        *point = (offset * 256 / u64::from(bytes.max(1))).min(255) as u8;
    }
    out
}

/// The music CRC of the frames in `range` of `reader`, read through `pace`.
pub fn music_crc<R, E>(reader: &mut R, range: Range<u64>, pace: &mut Pace) -> Result<u16, E>
where
    R: Read + Seek,
    E: From<io::Error> + From<Paused>,
{
    let len = range.end.saturating_sub(range.start);
    let mut buf = vec![0u8; len.clamp(1, BLOCK_BYTES as u64) as usize];
    let mut crc = Crc16AnsiLe::new(0);
    read_blocks(reader, range, &mut buf, pace, |_, block| -> Result<(), E> {
        crc.process_buf_bytes(block);
        Ok(())
    })?;
    Ok(crc.crc())
}

/// The CRC-16/ARC of `bytes`, as LAME computes both of its CRCs.
pub fn crc16_arc(bytes: &[u8]) -> u16 {
    let mut crc = Crc16AnsiLe::new(0);
    crc.process_buf_bytes(bytes);
    crc.crc()
}

fn be32(bytes: &[u8], at: usize) -> u32 {
    u32::from_be_bytes([bytes[at], bytes[at + 1], bytes[at + 2], bytes[at + 3]])
}
