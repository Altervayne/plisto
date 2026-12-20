/*
 * The FLAC metadata block walker. After the `fLaC` marker every metadata block is a unit keyed by
 * its block type, hashed over its body, except the ones a write rebuilds: an all-zero PADDING
 * block, whose body is slack, and the VORBIS_COMMENT block, whose vendor string and entries are
 * units of their own. Block headers carry the length and the last-block flag, so they are derived
 * fields. The frames after the last block are the payload. A leading ID3v2 tag is one unit, kept
 * as stored and never read past its header. A second STREAMINFO or VORBIS_COMMENT block, a block
 * that runs past the file and metadata not followed by a frame sync code read as `Unparsed`.
 */

// -- Module Declarations --
pub mod cuesheet;
pub mod frames;
pub mod seektable;
pub mod streaminfo;
pub mod tags;
pub mod trim;

// -- Library Imports --
use std::collections::BTreeMap;
use std::fs::File;
use std::io::{Read, Seek, SeekFrom};
use std::ops::Range;

// -- Local Imports --
use super::hash::{all_zero, hash_range};
use super::id3v2::synchsafe_value;
use super::pace::Pace;
use super::vorbis::{walk_comment, Comment};
use super::{Derived, Layout, Unit, UnitKey};
use crate::file_writes::verify::{Walk, WalkError};

/// The container path of the metadata blocks.
pub const PATH: &str = "flac/meta";

/// The container path of a leading ID3v2 tag.
pub const FILE_PATH: &str = "flac";

/// The unit id of a leading ID3v2 tag.
pub const ID3_ID: &[u8] = b"id3v2";

/// The derived field of a block header: the last-block flag, the type and the length.
pub const BLOCK_HEADER_FIELD: &str = "flac block header";

pub const MARKER: &[u8; 4] = b"fLaC";

/// The length of a block header.
pub const BLOCK_HEADER_LEN: u64 = 4;

/// The longest block body a 24-bit length can hold.
pub const MAX_BLOCK_LEN: u64 = (1 << 24) - 1;

pub const STREAMINFO: u8 = 0;
pub const PADDING: u8 = 1;
pub const VORBIS_COMMENT: u8 = 4;

const LAST: u8 = 0x80;
const STREAMINFO_LEN: u64 = 34;
const INVALID: u8 = 127;

/// What a block holds, as a write sees it.
#[derive(Debug, Clone, PartialEq, Eq)]
pub enum Body {
    /// A block kept whole, hashed over its body.
    Unit(Unit),
    /// A PADDING block whose body is all zero.
    Slack,
    Comment(Comment),
}

/// One metadata block. `range` runs from its header to the end of its body.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct Block {
    pub kind: u8,
    pub last: bool,
    pub range: Range<u64>,
    pub body: Body,
}

impl Block {
    /// The body, after the header.
    pub fn body_range(&self) -> Range<u64> {
        self.range.start + BLOCK_HEADER_LEN..self.range.end
    }
}

/// A walked FLAC file.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct FlacFile {
    pub len: u64,
    /// A leading ID3v2 tag, as one unit.
    pub id3: Option<Unit>,
    /// Where the `fLaC` marker starts.
    pub marker: u64,
    pub blocks: Vec<Block>,
}

impl FlacFile {
    /// The frames, from the end of the last block to the end of the file.
    pub fn frames(&self) -> Range<u64> {
        let start = self.blocks.last().map_or(self.marker + 4, |b| b.range.end);
        start..self.len
    }

    pub fn comment(&self) -> Option<&Comment> {
        self.blocks.iter().find_map(|b| match &b.body {
            Body::Comment(comment) => Some(comment),
            _ => None,
        })
    }

    /// The units, payload, slack and derived fields, in file order.
    pub fn layout(&self) -> Layout {
        let mut layout = Layout {
            len: self.len,
            units: self.id3.iter().cloned().collect(),
            payload: Vec::new(),
            slack: Vec::new(),
            derived: Vec::new(),
            chunk_offsets: Vec::new(),
        };
        for block in &self.blocks {
            let body = block.body_range();
            layout.derived.push(Derived {
                field: BLOCK_HEADER_FIELD,
                range: block.range.start..body.start,
            });
            match &block.body {
                Body::Unit(unit) => layout.units.push(unit.clone()),
                Body::Slack if !body.is_empty() => layout.slack.push(body),
                Body::Slack => {}
                Body::Comment(comment) => comment.add_to(&mut layout),
            }
        }
        let frames = self.frames();
        if !frames.is_empty() {
            layout.payload.push(frames);
        }
        layout
    }
}

/// The walker of FLAC files.
pub struct Flac;

impl Walk for Flac {
    fn walk(&self, file: &mut File, pace: &mut Pace) -> Result<Layout, WalkError> {
        let len = file.metadata()?.len();
        walk_flac(file, len, pace).map(|flac| flac.layout())
    }
}

/// Walks the FLAC file of `len` bytes that `reader` holds.
pub fn walk_flac<R: Read + Seek>(
    reader: &mut R,
    len: u64,
    pace: &mut Pace,
) -> Result<FlacFile, WalkError> {
    let id3 = leading_id3(reader, len, pace)?;
    let marker = id3.as_ref().map_or(0, |u| u.range.end);
    if len - marker < 4 {
        return Err(unparsed("short flac marker"));
    }
    let mut magic = [0u8; 4];
    read_at(reader, marker, &mut magic)?;
    if &magic != MARKER {
        return Err(unparsed("not a flac file"));
    }

    let mut blocks = Vec::new();
    let mut seen: BTreeMap<u8, u32> = BTreeMap::new();
    let mut at = marker + 4;
    loop {
        if len - at < BLOCK_HEADER_LEN {
            return Err(unparsed("short block header"));
        }
        let mut head = [0u8; 4];
        read_at(reader, at, &mut head)?;
        let kind = head[0] & !LAST;
        let last = head[0] & LAST != 0;
        let size = u64::from(u32::from_be_bytes([0, head[1], head[2], head[3]]));
        let range = at..at + BLOCK_HEADER_LEN + size;
        if range.end > len {
            return Err(unparsed("block runs past the file"));
        }
        let body_range = range.start + BLOCK_HEADER_LEN..range.end;
        match (kind, blocks.is_empty()) {
            (INVALID, _) => return Err(unparsed("invalid block type")),
            (STREAMINFO, true) if size == STREAMINFO_LEN => {}
            (STREAMINFO, true) => return Err(unparsed("streaminfo length")),
            (_, true) => return Err(unparsed("the first block is not streaminfo")),
            (STREAMINFO, false) => return Err(unparsed("two streaminfo blocks")),
            _ => {}
        }
        let body = match kind {
            PADDING if all_zero::<_, WalkError>(reader, body_range.clone(), pace)? => Body::Slack,
            VORBIS_COMMENT => Body::Comment(walk_comment(reader, body_range, pace)?),
            _ => {
                let occurrence = seen.entry(kind).or_default();
                let blake3 = hash_range::<_, WalkError>(reader, body_range.clone(), pace)?;
                let unit = Unit {
                    key: key(kind, *occurrence),
                    range: body_range,
                    blake3,
                };
                *occurrence += 1;
                Body::Unit(unit)
            }
        };
        at = range.end;
        blocks.push(Block {
            kind,
            last,
            range,
            body,
        });
        if last {
            break;
        }
    }

    let comments = blocks
        .iter()
        .filter(|b| matches!(b.body, Body::Comment(_)))
        .count();
    if comments > 1 {
        return Err(unparsed("two vorbis comment blocks"));
    }
    if at < len {
        let mut sync = [0u8; 2];
        if len - at < 2 || {
            read_at(reader, at, &mut sync)?;
            sync[0] != 0xFF || sync[1] & 0xFE != 0xF8
        } {
            return Err(unparsed("no frame after the metadata"));
        }
    }
    Ok(FlacFile {
        len,
        id3,
        marker,
        blocks,
    })
}

/// The unit key of the block of type `kind` at `occurrence`.
pub fn key(kind: u8, occurrence: u32) -> UnitKey {
    UnitKey {
        path: PATH.to_string(),
        id: vec![kind],
        occurrence,
    }
}

/// A block header for a block of type `kind` with a body of `len` bytes; None when the length does
/// not fit 24 bits.
pub fn block_header(kind: u8, last: bool, len: u64) -> Option<[u8; 4]> {
    if len > MAX_BLOCK_LEN {
        return None;
    }
    let size = (len as u32).to_be_bytes();
    let flag = if last { LAST } else { 0 };
    Some([kind | flag, size[1], size[2], size[3]])
}

fn unparsed(detail: impl Into<String>) -> WalkError {
    WalkError::Unparsed(detail.into())
}

fn read_at<R: Read + Seek>(reader: &mut R, at: u64, buf: &mut [u8]) -> std::io::Result<()> {
    reader.seek(SeekFrom::Start(at))?;
    reader.read_exact(buf)
}

// The ID3v2 tag in front of the marker, read only as far as its header to know where it ends.
fn leading_id3<R: Read + Seek>(
    reader: &mut R,
    len: u64,
    pace: &mut Pace,
) -> Result<Option<Unit>, WalkError> {
    if len < 10 {
        return Ok(None);
    }
    let mut head = [0u8; 10];
    read_at(reader, 0, &mut head)?;
    if &head[..3] != b"ID3" {
        return Ok(None);
    }
    if !(2..=4).contains(&head[3]) || head[4] == 0xFF {
        return Err(unparsed(format!("id3v2.{}.{}", head[3], head[4])));
    }
    let size = synchsafe_value(&head[6..10]).ok_or_else(|| unparsed("tag size not synchsafe"))?;
    let footer = if head[3] == 4 && head[5] & 0x10 != 0 {
        10
    } else {
        0
    };
    let end = 10 + size + footer;
    if end > len {
        return Err(unparsed("id3v2 tag runs past the file"));
    }
    let range = 0..end;
    Ok(Some(Unit {
        key: UnitKey {
            path: FILE_PATH.to_string(),
            id: ID3_ID.to_vec(),
            occurrence: 0,
        },
        range: range.clone(),
        blake3: hash_range::<_, WalkError>(reader, range, pace)?,
    }))
}

#[cfg(test)]
pub(crate) mod tests;
