/*
 * The durations a trim rewrites: the media length in `mdhd`, in the track's own timescale, and the
 * track and movie lengths in `tkhd` and `mvhd`, in the movie's. Each box is rewritten in its own
 * version, 32-bit or 64-bit fields, with every other byte kept.
 */

// -- Library Imports --
use std::io::{Read, Seek};

// -- Local Imports --
use super::super::{read_at, Node};
use super::stbl::{layout, name};
use crate::file_writes::container::riff::trim::TrimError;

/// The longest header box read: far beyond any real `mvhd`, `tkhd` or `mdhd`.
const MAX_BOX: u64 = 4096;

/// A header box read whole.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct Header {
    pub fourcc: [u8; 4],
    /// Where the box starts in the source.
    pub at: u64,
    bytes: Vec<u8>,
    /// Where the body starts in `bytes`.
    body: usize,
}

/// Reads the `mvhd`, `tkhd` or `mdhd` box `node`, checking it holds the fields of its version.
pub fn read<R: Read + Seek>(reader: &mut R, node: &Node) -> Result<Header, TrimError> {
    let what = name(&node.fourcc);
    if node.len() > MAX_BOX {
        return Err(layout(format!("{what} too large")));
    }
    let mut bytes = vec![0u8; node.len() as usize];
    read_at(reader, node.range.start, &mut bytes)?;
    let header = Header {
        fourcc: node.fourcc,
        at: node.range.start,
        bytes,
        body: node.header as usize,
    };
    let need = match header.version()? {
        0 => 20,
        _ => 32,
    } + if &node.fourcc == b"tkhd" { 4 } else { 0 };
    if header.bytes.len() - header.body < need {
        return Err(layout(format!("{what} size")));
    }
    Ok(header)
}

impl Header {
    fn version(&self) -> Result<u8, TrimError> {
        match self.bytes.get(self.body) {
            Some(v @ (0 | 1)) => Ok(*v),
            _ => Err(layout(format!(
                "a {} version the writer does not read",
                name(&self.fourcc)
            ))),
        }
    }

    // Where the timescale and the duration sit in the body, and the duration's width.
    fn fields(&self) -> (usize, usize, usize) {
        let wide = self.bytes[self.body] == 1;
        match (&self.fourcc, wide) {
            (b"tkhd", false) => (0, 20, 4),
            (b"tkhd", true) => (0, 28, 8),
            (_, false) => (12, 16, 4),
            (_, true) => (20, 24, 8),
        }
    }

    /// The timescale of an `mvhd` or `mdhd`.
    pub fn timescale(&self) -> Result<u32, TrimError> {
        let at = self.body + self.fields().0;
        let scale = u32::from_be_bytes(self.bytes[at..at + 4].try_into().expect("four bytes"));
        match scale {
            0 => Err(layout(format!("a {} timescale of 0", name(&self.fourcc)))),
            n => Ok(n),
        }
    }

    /// The box with its duration set to `duration`.
    pub fn with_duration(&self, duration: u64) -> Result<Vec<u8>, TrimError> {
        let (_, at, width) = self.fields();
        let at = self.body + at;
        let mut out = self.bytes.clone();
        match width {
            4 => {
                let short = u32::try_from(duration).map_err(|_| {
                    layout(format!("a {} duration past 32 bits", name(&self.fourcc)))
                })?;
                out[at..at + 4].copy_from_slice(&short.to_be_bytes());
            }
            _ => out[at..at + 8].copy_from_slice(&duration.to_be_bytes()),
        }
        Ok(out)
    }
}

/// `duration` in units of `from` per second, in units of `to`, rounded to the nearest.
pub fn rescaled(duration: u64, from: u32, to: u32) -> u64 {
    let (from, to) = (u128::from(from), u128::from(to));
    let scaled = (u128::from(duration) * to + from / 2) / from;
    u64::try_from(scaled).unwrap_or(u64::MAX)
}
