/*
 * The RIFF/WAVE chunk walker. Every top-level chunk is a unit keyed by its chunk id, except the
 * ones a write rebuilds or never changes as a whole: the `data` chunk, whose body is the payload,
 * all-zero JUNK, `PAD ` and FLLR chunks, whose bodies are slack, the LIST/INFO chunk, whose
 * subchunks are units of their own, and the `id3 ` or `ID3 ` chunk, whose ID3v2 frames are units.
 * Their headers, the RIFF size and every pad byte after an odd-sized chunk are derived fields.
 * RF64 and BW64, a second data, INFO or ID3 chunk, a RIFF size that is not the file length and
 * bytes after the RIFF chunk are outside the grammar and read as `Unparsed`.
 */

// -- Module Declarations --
pub mod info;
pub mod tags;
pub mod trim;

// -- Library Imports --
use std::collections::BTreeMap;
use std::fs::File;
use std::io::{Read, Seek, SeekFrom};
use std::ops::Range;

// -- Local Imports --
use super::emit::BLOCK_BYTES;
use super::hash::{hash_range, read_blocks};
use super::id3v2::{footer_ends_at, walk_tag, Tag};
use super::pace::Pace;
use super::{Derived, Layout, Unit, UnitKey};
use crate::file_writes::verify::{Walk, WalkError};

/// The container path of the top-level chunks.
pub const PATH: &str = "riff";

/// The container path of the LIST/INFO subchunks.
pub const INFO_PATH: &str = "riff/LIST:INFO";

/// The derived field of the RIFF size, bytes 4 to 8.
pub const SIZE_FIELD: &str = "riff size";

/// The derived field of the id and size of a chunk that is not a unit as a whole.
pub const CHUNK_HEADER_FIELD: &str = "riff chunk header";

/// The derived field of a LIST/INFO header: id, size and list type.
pub const LIST_HEADER_FIELD: &str = "riff list header";

/// The derived field of the zero byte after a chunk of odd size.
pub const PAD_FIELD: &str = "riff pad";

/// The length of a chunk header: id, then a little-endian size.
pub const CHUNK_HEADER_LEN: u64 = 8;

/// The length of the RIFF header and of a LIST header: id, size and form or list type.
pub const LIST_HEADER_LEN: u64 = 12;

/// What a top-level chunk holds, as a write sees it.
#[derive(Debug, Clone, PartialEq, Eq)]
pub enum Body {
    /// A chunk kept whole, hashed as stored, header included.
    Unit(Unit),
    /// The audio; the body is the payload.
    Data,
    /// A JUNK, `PAD ` or FLLR chunk whose body is all zero.
    Slack,
    Info(Info),
    Id3(Id3),
}

/// The LIST/INFO subchunks, each a unit, header included, pad byte excluded.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct Info {
    pub subchunks: Vec<Sub>,
}

/// One LIST/INFO subchunk.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct Sub {
    pub unit: Unit,
    pub padded: bool,
}

/// The ID3v2 tag at the start of an `id3 ` chunk, and the zero bytes after it in the chunk.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct Id3 {
    pub tag: Tag,
    pub rest: Range<u64>,
}

/// One top-level chunk. `range` runs from its header to the end of its body; a chunk of odd size
/// is followed by one pad byte.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct Chunk {
    pub id: [u8; 4],
    pub range: Range<u64>,
    pub padded: bool,
    pub body: Body,
}

impl Chunk {
    /// The end of the chunk with its pad byte.
    pub fn end(&self) -> u64 {
        self.range.end + u64::from(self.padded)
    }

    /// The body, after the header.
    pub fn body_range(&self) -> Range<u64> {
        self.range.start + CHUNK_HEADER_LEN..self.range.end
    }
}

/// A walked RIFF/WAVE file.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct Riff {
    pub len: u64,
    pub chunks: Vec<Chunk>,
}

impl Riff {
    pub fn info(&self) -> Option<&Info> {
        self.chunks.iter().find_map(|c| match &c.body {
            Body::Info(info) => Some(info),
            _ => None,
        })
    }

    pub fn id3(&self) -> Option<&Id3> {
        self.chunks.iter().find_map(|c| match &c.body {
            Body::Id3(id3) => Some(id3),
            _ => None,
        })
    }

    /// The units, payload, slack and derived fields, in file order.
    pub fn layout(&self) -> Layout {
        let mut layout = Layout {
            len: self.len,
            units: Vec::new(),
            payload: Vec::new(),
            slack: Vec::new(),
            derived: vec![derived(SIZE_FIELD, 4..8)],
        };
        for chunk in &self.chunks {
            let body = chunk.body_range();
            let header = chunk.range.start..body.start;
            match &chunk.body {
                Body::Unit(unit) => layout.units.push(unit.clone()),
                Body::Data => {
                    layout.derived.push(derived(CHUNK_HEADER_FIELD, header));
                    layout.payload.push(body);
                }
                Body::Slack => {
                    layout.derived.push(derived(CHUNK_HEADER_FIELD, header));
                    if !body.is_empty() {
                        layout.slack.push(body);
                    }
                }
                Body::Info(info) => {
                    let start = chunk.range.start;
                    let list = start..start + LIST_HEADER_LEN;
                    layout.derived.push(derived(LIST_HEADER_FIELD, list));
                    for sub in &info.subchunks {
                        layout.units.push(sub.unit.clone());
                        if sub.padded {
                            let at = sub.unit.range.end;
                            layout.derived.push(derived(PAD_FIELD, at..at + 1));
                        }
                    }
                }
                Body::Id3(id3) => {
                    layout.derived.push(derived(CHUNK_HEADER_FIELD, header));
                    id3.tag.add_to(&mut layout);
                    if !id3.rest.is_empty() {
                        layout.slack.push(id3.rest.clone());
                    }
                }
            }
            if chunk.padded {
                let at = chunk.range.end;
                layout.derived.push(derived(PAD_FIELD, at..at + 1));
            }
        }
        layout
    }
}

/// The walker of WAV files.
pub struct Wav;

impl Walk for Wav {
    fn walk(&self, file: &mut File, pace: &mut Pace) -> Result<Layout, WalkError> {
        let len = file.metadata()?.len();
        walk_riff(file, len, pace).map(|riff| riff.layout())
    }
}

/// Walks the RIFF/WAVE file of `len` bytes that `reader` holds.
pub fn walk_riff<R: Read + Seek>(
    reader: &mut R,
    len: u64,
    pace: &mut Pace,
) -> Result<Riff, WalkError> {
    if len < LIST_HEADER_LEN {
        return Err(unparsed("short riff header"));
    }
    let mut head = [0u8; 12];
    read_at(reader, 0, &mut head)?;
    match &head[..4] {
        b"RIFF" => {}
        b"RF64" => return Err(unparsed("rf64")),
        b"BW64" => return Err(unparsed("bw64")),
        _ => return Err(unparsed("not a riff file")),
    }
    if &head[8..] != b"WAVE" {
        return Err(unparsed("not a wave file"));
    }
    let end = 8 + u64::from(le32(&head[4..8]));
    if end > len {
        return Err(unparsed("riff size runs past the file"));
    }
    if end < len {
        return Err(match appended_tag(reader, end, len)? {
            true => unparsed("appended id3v2 tag"),
            false => unparsed("bytes after the riff chunk"),
        });
    }

    let mut chunks = Vec::new();
    let mut seen: BTreeMap<[u8; 4], u32> = BTreeMap::new();
    let mut at = LIST_HEADER_LEN;
    while at < len {
        let (id, range, padded) = match header(reader, at, len) {
            Err(WalkError::Unparsed(_)) if appended_tag(reader, at, len)? => {
                return Err(unparsed("appended id3v2 tag"));
            }
            other => other?,
        };
        let body = range.start + CHUNK_HEADER_LEN..range.end;
        let kind = match &id {
            b"data" => Body::Data,
            b"JUNK" | b"PAD " | b"FLLR" if all_zero(reader, body.clone(), pace)? => Body::Slack,
            b"LIST" if list_type(reader, &body)? == *b"INFO" => {
                Body::Info(info(reader, body.start + 4..body.end, len, pace)?)
            }
            b"id3 " | b"ID3 " => Body::Id3(id3(reader, body.clone(), pace)?),
            _ => {
                let occurrence = seen.entry(id).or_default();
                let blake3 = hash_range::<_, WalkError>(reader, range.clone(), pace)?;
                let unit = Unit {
                    key: key(PATH, &id, *occurrence),
                    range: range.clone(),
                    blake3,
                };
                *occurrence += 1;
                Body::Unit(unit)
            }
        };
        at = range.end + u64::from(padded);
        chunks.push(Chunk {
            id,
            range,
            padded,
            body: kind,
        });
    }

    let count = |f: fn(&Body) -> bool| chunks.iter().filter(|c| f(&c.body)).count();
    match count(|b| matches!(b, Body::Data)) {
        0 => return Err(unparsed("no data chunk")),
        1 => {}
        _ => return Err(unparsed("two data chunks")),
    }
    if count(|b| matches!(b, Body::Info(_))) > 1 {
        return Err(unparsed("two info lists"));
    }
    if count(|b| matches!(b, Body::Id3(_))) > 1 {
        return Err(unparsed("two id3 chunks"));
    }
    Ok(Riff { len, chunks })
}

/// The unit key of the chunk or subchunk `id` at `occurrence` under `path`.
pub fn key(path: &str, id: &[u8; 4], occurrence: u32) -> UnitKey {
    UnitKey {
        path: path.to_string(),
        id: id.to_vec(),
        occurrence,
    }
}

/// Whether `id` is a chunk id: four printable ASCII bytes.
pub fn is_chunk_id(id: &[u8]) -> bool {
    id.len() == 4 && id.iter().all(|b| (0x20..=0x7E).contains(b))
}

/// A chunk header for `id` with a body of `len` bytes; None when the size does not fit 32 bits.
pub fn chunk_header(id: &[u8; 4], len: u64) -> Option<[u8; 8]> {
    let size = u32::try_from(len).ok()?.to_le_bytes();
    let mut out = [0u8; 8];
    out[..4].copy_from_slice(id);
    out[4..].copy_from_slice(&size);
    Some(out)
}

fn derived(field: &'static str, range: Range<u64>) -> Derived {
    Derived { field, range }
}

fn unparsed(detail: impl Into<String>) -> WalkError {
    WalkError::Unparsed(detail.into())
}

fn le32(bytes: &[u8]) -> u32 {
    u32::from_le_bytes([bytes[0], bytes[1], bytes[2], bytes[3]])
}

fn read_at<R: Read + Seek>(reader: &mut R, at: u64, buf: &mut [u8]) -> std::io::Result<()> {
    reader.seek(SeekFrom::Start(at))?;
    reader.read_exact(buf)
}

// Reads the chunk header at `at`: its id, its range without the pad byte, and whether a pad byte
// follows. The chunk and its pad byte must end by `end`.
fn header<R: Read + Seek>(
    reader: &mut R,
    at: u64,
    end: u64,
) -> Result<([u8; 4], Range<u64>, bool), WalkError> {
    if end - at < CHUNK_HEADER_LEN {
        return Err(unparsed("short chunk header"));
    }
    let mut head = [0u8; 8];
    read_at(reader, at, &mut head)?;
    let id = [head[0], head[1], head[2], head[3]];
    if !is_chunk_id(&id) {
        return Err(unparsed(format!(
            "chunk id {:?}",
            String::from_utf8_lossy(&id)
        )));
    }
    let size = u64::from(le32(&head[4..]));
    let body_end = at + CHUNK_HEADER_LEN + size;
    let padded = size % 2 == 1;
    if body_end + u64::from(padded) > end {
        return Err(unparsed("chunk runs past its room"));
    }
    Ok((id, at..body_end, padded))
}

// Whether an ID3v2 tag starts at `at` or a 2.4 footer ends the file: a tag outside the chunks.
fn appended_tag<R: Read + Seek>(reader: &mut R, at: u64, len: u64) -> std::io::Result<bool> {
    if footer_ends_at(reader, len)? {
        return Ok(true);
    }
    let mut magic = [0u8; 3];
    Ok(len - at >= 3 && {
        read_at(reader, at, &mut magic)?;
        &magic == b"ID3"
    })
}

fn all_zero<R: Read + Seek>(
    reader: &mut R,
    range: Range<u64>,
    pace: &mut Pace,
) -> Result<bool, WalkError> {
    let mut buf = vec![0u8; (range.end - range.start).clamp(1, BLOCK_BYTES as u64) as usize];
    let mut zero = true;
    read_blocks(
        reader,
        range,
        &mut buf,
        pace,
        |_, block| -> Result<(), WalkError> {
            zero &= block.iter().all(|&b| b == 0);
            Ok(())
        },
    )?;
    Ok(zero)
}

fn list_type<R: Read + Seek>(reader: &mut R, body: &Range<u64>) -> Result<[u8; 4], WalkError> {
    if body.end - body.start < 4 {
        return Err(unparsed("short list"));
    }
    let mut kind = [0u8; 4];
    read_at(reader, body.start, &mut kind)?;
    Ok(kind)
}

// The subchunks of a LIST/INFO body after its list type; they must fill it exactly.
fn info<R: Read + Seek>(
    reader: &mut R,
    span: Range<u64>,
    len: u64,
    pace: &mut Pace,
) -> Result<Info, WalkError> {
    let mut subchunks = Vec::new();
    let mut seen: BTreeMap<[u8; 4], u32> = BTreeMap::new();
    let mut at = span.start;
    while at < span.end {
        let (id, range, padded) = header(reader, at, span.end.min(len))?;
        let occurrence = seen.entry(id).or_default();
        let blake3 = hash_range::<_, WalkError>(reader, range.clone(), pace)?;
        subchunks.push(Sub {
            unit: Unit {
                key: key(INFO_PATH, &id, *occurrence),
                range: range.clone(),
                blake3,
            },
            padded,
        });
        *occurrence += 1;
        at = range.end + u64::from(padded);
    }
    Ok(Info { subchunks })
}

// The ID3v2 tag at the start of an `id3 ` chunk body; what follows it must be zero.
fn id3<R: Read + Seek>(
    reader: &mut R,
    body: Range<u64>,
    pace: &mut Pace,
) -> Result<Id3, WalkError> {
    let tag = walk_tag(reader, body.start, body.end, pace)?;
    let rest = tag.range.end..body.end;
    if !all_zero(reader, rest.clone(), pace)? {
        return Err(unparsed("bytes after the id3v2 tag in its chunk"));
    }
    Ok(Id3 { tag, rest })
}

#[cfg(test)]
pub(crate) mod tests;
