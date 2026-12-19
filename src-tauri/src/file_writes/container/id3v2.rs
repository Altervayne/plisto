/*
 * The ID3v2 tag walker every container holding an ID3v2 tag shares: the head of an MP3 and the
 * `id3 ` chunk of a WAV. It reads versions 2.3 and 2.4 into frames, each a unit keyed by its frame
 * id and its index among the frames of that id, with the header and footer as derived fields and
 * the zero padding as slack. Frames are hashed as stored, flags included, and never decoded, so a
 * frame the walker cannot read still passes through a rebuild byte for byte. A shape the walker
 * does not fully understand is `Unparsed`.
 */

// -- Module Declarations --
pub mod credential;
pub mod frame;
pub mod rebuild;

// -- Library Imports --
use std::collections::BTreeMap;
use std::io::{Read, Seek, SeekFrom};
use std::ops::Range;

// -- Local Imports --
use super::hash::{all_zero, hash_range};
use super::pace::Pace;
use super::{Derived, Layout, Unit, UnitKey};
use crate::file_writes::verify::WalkError;

/// The container path of every unit of an ID3v2 tag.
pub const PATH: &str = "id3v2";

/// The unit id of an extended header, which no frame id can equal.
pub const EXTENDED: &[u8] = b"extended header";

/// The derived field of the tag header, which holds the tag size.
pub const HEADER_FIELD: &str = "id3v2 header";

/// The derived field of a 2.4 footer, a copy of the header.
pub const FOOTER_FIELD: &str = "id3v2 footer";

/// The length of the tag header, the footer and a frame header.
pub const HEADER_LEN: u64 = 10;

const UNSYNC: u8 = 0x80;
const EXTENDED_FLAG: u8 = 0x40;
const EXPERIMENTAL: u8 = 0x20;
const FOOTER: u8 = 0x10;

/// The 2.4 extended header flag of a CRC over the frames.
const EXTENDED_CRC: u8 = 0x20;

/// How a tag stores its frame sizes.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum Sizes {
    /// Seven bits per byte, as 2.4 says.
    Synchsafe,
    /// Plain big-endian, as 2.3 says and as some 2.4 writers do by mistake.
    Plain,
}

/// An extended header, kept as raw bytes.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct Extended {
    pub unit: Unit,
    /// Whether it holds a value computed from the frames: a CRC, or the 2.3 padding size. A tag
    /// with such a header is not rebuilt.
    pub tied: bool,
}

/// One frame as stored.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct Frame {
    pub unit: Unit,
    /// The status flag byte, then the format flag byte.
    pub flags: [u8; 2],
    /// The encoding byte of a text frame stored with no format flags.
    pub encoding: Option<u8>,
}

impl Frame {
    pub fn id(&self) -> [u8; 4] {
        let id = &self.unit.key.id;
        [id[0], id[1], id[2], id[3]]
    }
}

/// A walked ID3v2 tag.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct Tag {
    /// The whole tag, header to footer. Empty for the tag a file without one gets.
    pub range: Range<u64>,
    pub major: u8,
    pub revision: u8,
    pub flags: u8,
    pub sizes: Sizes,
    pub extended: Option<Extended>,
    pub frames: Vec<Frame>,
    /// The zero bytes after the last frame; empty when there are none.
    pub padding: Range<u64>,
}

impl Tag {
    /// The tag a file without one gets at offset `at`: version 2.3, which most players read, with
    /// no frames and no source bytes.
    pub fn fresh(at: u64) -> Self {
        Tag {
            range: at..at,
            major: 3,
            revision: 0,
            flags: 0,
            sizes: Sizes::Plain,
            extended: None,
            frames: Vec::new(),
            padding: at..at,
        }
    }

    pub fn has_footer(&self) -> bool {
        self.flags & FOOTER != 0
    }

    /// The bytes between the header and the footer: extended header, frames and padding.
    pub fn body_len(&self) -> u64 {
        match self.range.is_empty() {
            true => 0,
            false => self.padding.end - self.range.start - HEADER_LEN,
        }
    }

    /// Adds the tag's units, slack and derived fields to `layout`, in file order.
    pub fn add_to(&self, layout: &mut Layout) {
        if self.range.is_empty() {
            return;
        }
        let start = self.range.start;
        layout.derived.push(Derived {
            field: HEADER_FIELD,
            range: start..start + HEADER_LEN,
        });
        if let Some(extended) = &self.extended {
            layout.units.push(extended.unit.clone());
        }
        layout
            .units
            .extend(self.frames.iter().map(|f| f.unit.clone()));
        if !self.padding.is_empty() {
            layout.slack.push(self.padding.clone());
        }
        if self.has_footer() {
            layout.derived.push(Derived {
                field: FOOTER_FIELD,
                range: self.padding.end..self.range.end,
            });
        }
    }
}

/// Walks the ID3v2 tag that starts at `at` and must end by `end`, which is at most the length of
/// the reader.
pub fn walk_tag<R: Read + Seek>(
    reader: &mut R,
    at: u64,
    end: u64,
    pace: &mut Pace,
) -> Result<Tag, WalkError> {
    if end.saturating_sub(at) < HEADER_LEN {
        return Err(unparsed("short id3v2 header"));
    }
    let mut head = [0u8; 10];
    read_at(reader, at, &mut head)?;
    if &head[..3] != b"ID3" {
        return Err(unparsed("no id3v2 header"));
    }
    let (major, revision, flags) = (head[3], head[4], head[5]);
    if !(3..=4).contains(&major) || revision == 0xFF {
        return Err(unparsed(format!("id3v2.{major}.{revision}")));
    }
    if flags & UNSYNC != 0 {
        return Err(unparsed("tag-level unsynchronisation"));
    }
    let known = match major {
        3 => EXTENDED_FLAG | EXPERIMENTAL,
        _ => EXTENDED_FLAG | EXPERIMENTAL | FOOTER,
    };
    if flags & !known != 0 {
        return Err(unparsed(format!("unknown tag flags {flags:#04x}")));
    }
    let size = synchsafe_value(&head[6..10]).ok_or_else(|| unparsed("tag size not synchsafe"))?;
    let body = at + HEADER_LEN..at + HEADER_LEN + size;
    let tag_end = body.end + if flags & FOOTER != 0 { HEADER_LEN } else { 0 };
    if tag_end > end {
        return Err(unparsed("tag runs past its room"));
    }

    let extended = match flags & EXTENDED_FLAG != 0 {
        true => Some(extended(reader, major, &body, pace)?),
        false => None,
    };
    let frames_at = extended.as_ref().map_or(body.start, |e| e.unit.range.end);
    let (sizes, chain) = chain_frames(reader, major, frames_at..body.end, pace)?;

    let mut seen: BTreeMap<[u8; 4], u32> = BTreeMap::new();
    let mut frames = Vec::with_capacity(chain.links.len());
    for link in chain.links {
        let occurrence = seen.entry(link.id).or_default();
        let blake3 = hash_range::<_, WalkError>(reader, link.range.clone(), pace)?;
        frames.push(Frame {
            unit: Unit {
                key: key(&link.id, *occurrence),
                range: link.range,
                blake3,
            },
            flags: link.flags,
            encoding: link.encoding,
        });
        *occurrence += 1;
    }

    let padding = chain.padding..body.end;

    if flags & FOOTER != 0 {
        let mut foot = [0u8; 10];
        read_at(reader, body.end, &mut foot)?;
        if &foot[..3] != b"3DI" || foot[3..] != head[3..] {
            return Err(unparsed("footer does not match the header"));
        }
    }
    Ok(Tag {
        range: at..tag_end,
        major,
        revision,
        flags,
        sizes,
        extended,
        frames,
        padding,
    })
}

/// Whether a 2.4 footer ends at `end`: the mark of a tag appended after the audio.
pub fn footer_ends_at<R: Read + Seek>(reader: &mut R, end: u64) -> std::io::Result<bool> {
    if end < HEADER_LEN {
        return Ok(false);
    }
    let mut foot = [0u8; 4];
    read_at(reader, end - HEADER_LEN, &mut foot)?;
    Ok(&foot[..3] == b"3DI" && foot[3] == 4)
}

/// The unit key of the frame `id` at `occurrence`.
pub fn key(id: &[u8; 4], occurrence: u32) -> UnitKey {
    UnitKey {
        path: PATH.to_string(),
        id: id.to_vec(),
        occurrence,
    }
}

/// The value of a synchsafe integer; None when a byte has its high bit set.
pub fn synchsafe_value(bytes: &[u8]) -> Option<u64> {
    if bytes.iter().any(|b| b & 0x80 != 0) {
        return None;
    }
    Some(bytes.iter().fold(0, |n, &b| (n << 7) | u64::from(b)))
}

/// `n` as a four-byte synchsafe integer; None when it needs more than 28 bits.
pub fn synchsafe(n: u64) -> Option<[u8; 4]> {
    if n >= 1 << 28 {
        return None;
    }
    Some([3u32, 2, 1, 0].map(|i| ((n >> (7 * i)) & 0x7F) as u8))
}

/// Whether `id` is a frame id: four upper-case letters or digits.
pub fn is_frame_id(id: &[u8]) -> bool {
    id.len() == 4
        && id
            .iter()
            .all(|b| b.is_ascii_uppercase() || b.is_ascii_digit())
}

fn unparsed(detail: impl Into<String>) -> WalkError {
    WalkError::Unparsed(detail.into())
}

fn read_at<R: Read + Seek>(reader: &mut R, at: u64, buf: &mut [u8]) -> std::io::Result<()> {
    reader.seek(SeekFrom::Start(at))?;
    reader.read_exact(buf)
}

fn extended<R: Read + Seek>(
    reader: &mut R,
    major: u8,
    body: &Range<u64>,
    pace: &mut Pace,
) -> Result<Extended, WalkError> {
    let room = body.end - body.start;
    if room < 6 {
        return Err(unparsed("short extended header"));
    }
    let mut head = [0u8; 6];
    read_at(reader, body.start, &mut head)?;
    let (len, tied) = match major {
        // 2.3: a plain size after itself, then flags; the CRC flag adds four bytes. It always
        // carries the padding size.
        3 => {
            let n = u64::from(u32::from_be_bytes([head[0], head[1], head[2], head[3]]));
            let crc = head[4] & 0x80 != 0;
            let want = if crc { 10 } else { 6 };
            if n != want {
                return Err(unparsed("extended header size"));
            }
            (4 + n, true)
        }
        // 2.4: a synchsafe size of the whole header, one flag byte count, then the flags.
        _ => {
            let n = synchsafe_value(&head[..4]).ok_or_else(|| unparsed("extended header size"))?;
            if n < 6 || head[4] != 1 {
                return Err(unparsed("extended header size"));
            }
            (n, head[5] & EXTENDED_CRC != 0)
        }
    };
    if len > room {
        return Err(unparsed("extended header runs past the tag"));
    }
    let range = body.start..body.start + len;
    let blake3 = hash_range::<_, WalkError>(reader, range.clone(), pace)?;
    let key = UnitKey {
        path: PATH.to_string(),
        id: EXTENDED.to_vec(),
        occurrence: 0,
    };
    Ok(Extended {
        unit: Unit { key, range, blake3 },
        tied,
    })
}

// A frame header as the chain read it.
struct Link {
    id: [u8; 4],
    range: Range<u64>,
    flags: [u8; 2],
    encoding: Option<u8>,
}

// The frames of a tag read with one size style, and where the padding starts.
struct Chain {
    links: Vec<Link>,
    padding: u64,
}

impl Chain {
    // Whether this chain reads a frame header after the first frame where it parts from `other`.
    // A reading whose one larger frame swallows the other's frames and lands in the padding proves
    // nothing against it.
    fn lands_past(&self, other: &Chain) -> bool {
        let parted = self
            .links
            .iter()
            .zip(&other.links)
            .position(|(a, b)| a.range != b.range);
        parted.is_some_and(|i| self.links.len() > i + 1)
    }
}

// A 2.3 tag has plain sizes. A 2.4 tag should have synchsafe ones, but some writers store plain
// ones. A reading chains when its frames run from the first to all-zero padding or the tag end. A
// 2.4 tag takes the synchsafe reading when it chains, and the plain one only when it alone chains;
// it is refused when the plain reading also chains and reads a frame header past the frame where
// the two part, since either could be the frames the writer meant.
fn chain_frames<R: Read + Seek>(
    reader: &mut R,
    major: u8,
    span: Range<u64>,
    pace: &mut Pace,
) -> Result<(Sizes, Chain), WalkError> {
    let plain = clean_chain(reader, span.clone(), Sizes::Plain, pace);
    if major == 3 {
        return plain.map(|c| (Sizes::Plain, c));
    }
    match (clean_chain(reader, span, Sizes::Synchsafe, pace), plain) {
        (Ok(safe), Ok(plain)) if plain.lands_past(&safe) => {
            Err(unparsed("frame sizes read two ways"))
        }
        (Ok(safe), Ok(_) | Err(WalkError::Unparsed(_))) => Ok((Sizes::Synchsafe, safe)),
        (Err(WalkError::Unparsed(_)), Ok(plain)) => Ok((Sizes::Plain, plain)),
        (Err(e), _) | (_, Err(e)) => Err(e),
    }
}

// The frames read with `sizes`, when the padding after them is all zero.
fn clean_chain<R: Read + Seek>(
    reader: &mut R,
    span: Range<u64>,
    sizes: Sizes,
    pace: &mut Pace,
) -> Result<Chain, WalkError> {
    let end = span.end;
    let chain = chain(reader, span, sizes)?;
    match all_zero::<_, WalkError>(reader, chain.padding..end, pace)? {
        true => Ok(chain),
        false => Err(unparsed("padding is not zero")),
    }
}

fn chain<R: Read + Seek>(
    reader: &mut R,
    span: Range<u64>,
    sizes: Sizes,
) -> Result<Chain, WalkError> {
    let mut links = Vec::new();
    let mut at = span.start;
    loop {
        let room = span.end - at;
        if room == 0 {
            return Ok(Chain { links, padding: at });
        }
        let mut head = [0u8; 10];
        let n = room.min(HEADER_LEN) as usize;
        read_at(reader, at, &mut head[..n])?;
        if head[0] == 0 {
            return Ok(Chain { links, padding: at });
        }
        if n < HEADER_LEN as usize {
            return Err(unparsed("frame header runs past the tag"));
        }
        let id = [head[0], head[1], head[2], head[3]];
        if !is_frame_id(&id) {
            let shown = String::from_utf8_lossy(&id).into_owned();
            return Err(unparsed(format!("frame id {shown:?}")));
        }
        let len =
            frame::header_len(&head, sizes).ok_or_else(|| unparsed("frame size not synchsafe"))?;
        if len > room - HEADER_LEN {
            return Err(unparsed("frame runs past the tag"));
        }
        let flags = [head[8], head[9]];
        let range = at..at + HEADER_LEN + len;
        let encoding = match id[0] == b'T' && flags[1] == 0 && len > 0 {
            true => {
                let mut byte = [0u8; 1];
                read_at(reader, at + HEADER_LEN, &mut byte)?;
                Some(byte[0])
            }
            false => None,
        };
        at = range.end;
        links.push(Link {
            id,
            range,
            flags,
            encoding,
        });
    }
}

#[cfg(test)]
mod tests;
