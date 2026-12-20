/*
 * The MP3 layout walker. A file is an optional leading ID3v2 tag, zero bytes before the first
 * frame, the MPEG Layer III frames, then an optional APE tag and an optional ID3v1 tag at the end.
 * The ID3v2 frames are units through the shared tag walker, its padding and the zero gap are slack,
 * and the frames are the payload, except a first frame holding a Xing, Info or VBRI header: that
 * frame is one unit, so a tag write proves its bytes unchanged and a trim names it as an edit when
 * it rewrites the gapless and seek fields. The APE tag and the ID3v1 tag are units kept whole. A
 * second leading tag, an appended ID3v2 tag, a broken APE tag and bytes before the first frame that
 * are neither zero nor a frame read as `Unparsed`.
 */

// -- Module Declarations --
pub mod frames;
pub mod id3v1;
pub mod lame;
mod reported;
pub mod reservoir;
pub mod tags;
pub mod time_frames;
pub mod trim;

// -- Library Imports --
use std::fs::File;
use std::io::{Read, Seek, SeekFrom};
use std::ops::Range;

// -- Local Imports --
use super::hash::hash_range;
use super::id3v2::{footer_ends_at, walk_tag, Tag};
use super::pace::Pace;
use super::{Layout, Unit, UnitKey};
use crate::file_writes::verify::{Walk, WalkError};

/// The container path of the units outside the ID3v2 tag.
pub const PATH: &str = "mp3";

/// The unit id of an APE tag, header to footer.
pub const APE_ID: &[u8] = b"APE";

/// The unit id of an ID3v1 tag.
pub const V1_ID: &[u8] = b"TAG";

/// The length of an ID3v1 tag.
pub const V1_LEN: u64 = 128;

/// The length of an APE header or footer.
pub const APE_FOOTER_LEN: u64 = 32;

const APE_MAGIC: &[u8; 8] = b"APETAGEX";
const APE_HAS_HEADER: u32 = 1 << 31;
const APE_IS_HEADER: u32 = 1 << 29;

/// Where the bytes before the first frame are scanned for it, a block at a time.
const GAP_BLOCK: usize = 4096;

// Layer III bitrates in kbps by the header's index; 0 is free format and 15 is invalid.
const BITRATES_V1: [u32; 16] = [
    0, 32, 40, 48, 56, 64, 80, 96, 112, 128, 160, 192, 224, 256, 320, 0,
];
const BITRATES_V2: [u32; 16] = [
    0, 8, 16, 24, 32, 40, 48, 56, 64, 80, 96, 112, 128, 144, 160, 0,
];

/// The MPEG version of a frame.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum Version {
    Mpeg1,
    Mpeg2,
    Mpeg25,
}

/// A Layer III frame header.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub struct FrameHeader {
    pub version: Version,
    /// Whether a CRC-16 follows the header.
    pub protected: bool,
    /// In bits per second.
    pub bitrate: u32,
    pub sample_rate: u32,
    pub padded: bool,
    pub mono: bool,
    /// The whole frame, header included.
    pub len: u64,
    /// Samples per channel the frame decodes to.
    pub samples: u64,
}

impl FrameHeader {
    /// The length of the side information after the header and its CRC.
    pub fn side_info_len(&self) -> u64 {
        match (self.version, self.mono) {
            (Version::Mpeg1, false) => 32,
            (Version::Mpeg1, true) | (_, false) => 17,
            (_, true) => 9,
        }
    }

    /// Where the frame's main data starts, from the start of the frame: a Xing or Info header sits
    /// here.
    pub fn data_at(&self) -> u64 {
        4 + if self.protected { 2 } else { 0 } + self.side_info_len()
    }
}

/// Reads a Layer III frame header; None for a bad sync, a reserved version or sample rate, another
/// layer, or a free-format or invalid bitrate.
pub fn frame_header(head: [u8; 4]) -> Option<FrameHeader> {
    if head[0] != 0xFF || head[1] & 0xE0 != 0xE0 {
        return None;
    }
    let version = match (head[1] >> 3) & 0x3 {
        0 => Version::Mpeg25,
        2 => Version::Mpeg2,
        3 => Version::Mpeg1,
        _ => return None,
    };
    if (head[1] >> 1) & 0x3 != 1 {
        return None;
    }
    let rate_index = usize::from(head[2] >> 4);
    let bitrate = match version {
        Version::Mpeg1 => BITRATES_V1[rate_index],
        _ => BITRATES_V2[rate_index],
    } * 1000;
    let base = match (head[2] >> 2) & 0x3 {
        0 => 44_100,
        1 => 48_000,
        2 => 32_000,
        _ => return None,
    };
    if bitrate == 0 {
        return None;
    }
    let sample_rate = match version {
        Version::Mpeg1 => base,
        Version::Mpeg2 => base / 2,
        Version::Mpeg25 => base / 4,
    };
    let padded = head[2] & 0x2 != 0;
    let (coefficient, samples) = match version {
        Version::Mpeg1 => (144, 1152),
        _ => (72, 576),
    };
    let len = u64::from(coefficient * bitrate / sample_rate) + u64::from(padded);
    Some(FrameHeader {
        version,
        protected: head[1] & 0x1 == 0,
        bitrate,
        sample_rate,
        padded,
        mono: head[3] >> 6 == 3,
        len,
        samples,
    })
}

/// The header a first frame carries in place of audio.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum InfoKind {
    /// A Xing header, which a VBR encoder writes.
    Xing,
    /// The same layout as Xing, which a CBR encoder writes.
    Info,
    /// The Fraunhofer header.
    Vbri,
}

/// A first frame with a Xing, Info or VBRI header, kept as one unit.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct InfoFrame {
    pub kind: InfoKind,
    pub header: FrameHeader,
    /// The whole frame.
    pub unit: Unit,
    /// Where the header's magic starts.
    pub tag_at: u64,
    /// Where the encoder tag after a Xing or Info header starts (LAME, or the same layout from
    /// another encoder); None when the header ends without one.
    pub encoder_at: Option<u64>,
}

/// A walked MP3 file.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct Mp3File {
    pub len: u64,
    /// The leading ID3v2 tag.
    pub tag: Option<Tag>,
    /// The zero bytes between the tag, or the start of the file, and the first frame.
    pub gap: Range<u64>,
    pub first: FrameHeader,
    pub info: Option<InfoFrame>,
    /// The frames after the info frame, and anything else up to the trailing tags.
    pub audio: Range<u64>,
    pub ape: Option<Unit>,
    pub v1: Option<Unit>,
}

impl Mp3File {
    /// The units, payload, slack and derived fields, in file order.
    pub fn layout(&self) -> Layout {
        let mut layout = Layout {
            len: self.len,
            units: Vec::new(),
            payload: Vec::new(),
            slack: Vec::new(),
            derived: Vec::new(),
            chunk_offsets: Vec::new(),
        };
        if let Some(tag) = &self.tag {
            tag.add_to(&mut layout);
        }
        if !self.gap.is_empty() {
            layout.slack.push(self.gap.clone());
        }
        if let Some(info) = &self.info {
            layout.units.push(info.unit.clone());
        }
        if !self.audio.is_empty() {
            layout.payload.push(self.audio.clone());
        }
        layout.units.extend(self.ape.iter().cloned());
        layout.units.extend(self.v1.iter().cloned());
        layout
    }
}

/// The walker of MP3 files.
pub struct Mp3;

impl Walk for Mp3 {
    fn walk(&self, file: &mut File, pace: &mut Pace) -> Result<Layout, WalkError> {
        let len = file.metadata()?.len();
        walk_mp3(file, len, pace).map(|mp3| mp3.layout())
    }
}

/// Walks the MP3 file of `len` bytes that `reader` holds.
pub fn walk_mp3<R: Read + Seek>(
    reader: &mut R,
    len: u64,
    pace: &mut Pace,
) -> Result<Mp3File, WalkError> {
    let tag = match starts_with(reader, 0, len, b"ID3")? {
        true => Some(walk_tag(reader, 0, len, pace)?),
        false => None,
    };
    let start = tag.as_ref().map_or(0, |t| t.range.end);
    if starts_with(reader, start, len, b"ID3")? {
        return Err(unparsed("two id3v2 tags"));
    }

    let mut end = len;
    let v1 = match end - start >= V1_LEN && starts_with(reader, end - V1_LEN, end, V1_ID)? {
        true => {
            end -= V1_LEN;
            Some(unit(reader, V1_ID, end..len, pace)?)
        }
        false => None,
    };
    let ape = match ape_tag(reader, start, end)? {
        Some(range) => {
            end = range.start;
            Some(unit(reader, APE_ID, range, pace)?)
        }
        None => None,
    };
    if footer_ends_at(reader, end)? || footer_ends_at(reader, len)? {
        return Err(unparsed("appended id3v2 tag"));
    }

    let at = first_nonzero(reader, start..end, pace)?
        .ok_or_else(|| unparsed("no frame after the tag"))?;
    if end - at < 4 {
        return Err(unparsed("no frame after the tag"));
    }
    let mut head = [0u8; 4];
    read_at(reader, at, &mut head)?;
    let first = frame_header(head).ok_or_else(|| unparsed("no frame after the tag"))?;
    let frame = at..at + first.len;
    if frame.end > end {
        return Err(unparsed("the first frame runs past the audio"));
    }
    if end - frame.end >= 4 {
        read_at(reader, frame.end, &mut head)?;
        if frame_header(head).is_none() {
            return Err(unparsed("the first frame is not followed by a frame"));
        }
    }
    let info = info_frame(reader, &first, frame.clone(), pace)?;
    let audio = info.as_ref().map_or(at, |i| i.unit.range.end)..end;
    Ok(Mp3File {
        len,
        tag,
        gap: start..at,
        first,
        info,
        audio,
        ape,
        v1,
    })
}

/// The unit key of the unit `id` outside the ID3v2 tag.
pub fn key(id: &[u8]) -> UnitKey {
    UnitKey {
        path: PATH.to_string(),
        id: id.to_vec(),
        occurrence: 0,
    }
}

fn unit<R: Read + Seek>(
    reader: &mut R,
    id: &[u8],
    range: Range<u64>,
    pace: &mut Pace,
) -> Result<Unit, WalkError> {
    Ok(Unit {
        key: key(id),
        blake3: hash_range::<_, WalkError>(reader, range.clone(), pace)?,
        range,
    })
}

fn unparsed(detail: impl Into<String>) -> WalkError {
    WalkError::Unparsed(detail.into())
}

fn read_at<R: Read + Seek>(reader: &mut R, at: u64, buf: &mut [u8]) -> std::io::Result<()> {
    reader.seek(SeekFrom::Start(at))?;
    reader.read_exact(buf)
}

// Whether `magic` starts at `at`, with room for it before `end`.
fn starts_with<R: Read + Seek>(
    reader: &mut R,
    at: u64,
    end: u64,
    magic: &[u8],
) -> std::io::Result<bool> {
    let n = magic.len() as u64;
    if end < at || end - at < n {
        return Ok(false);
    }
    let mut buf = vec![0u8; magic.len()];
    read_at(reader, at, &mut buf)?;
    Ok(buf == magic)
}

// The APE tag whose footer ends at `end`, header included when it has one. None when no footer is
// there; a footer whose sizes do not fit between `start` and `end` is `Unparsed`.
fn ape_tag<R: Read + Seek>(
    reader: &mut R,
    start: u64,
    end: u64,
) -> Result<Option<Range<u64>>, WalkError> {
    if end - start < APE_FOOTER_LEN {
        return Ok(None);
    }
    let footer_at = end - APE_FOOTER_LEN;
    let mut foot = [0u8; 32];
    read_at(reader, footer_at, &mut foot)?;
    if &foot[..8] != APE_MAGIC {
        return Ok(None);
    }
    let le = |i: usize| u32::from_le_bytes([foot[i], foot[i + 1], foot[i + 2], foot[i + 3]]);
    let (version, size, flags) = (le(8), u64::from(le(12)), le(20));
    if !matches!(version, 1000 | 2000) || flags & APE_IS_HEADER != 0 {
        return Err(unparsed("ape footer"));
    }
    let header = match flags & APE_HAS_HEADER != 0 {
        true => APE_FOOTER_LEN,
        false => 0,
    };
    if size < APE_FOOTER_LEN || size + header > end - start {
        return Err(unparsed("ape tag size"));
    }
    let tag_start = end - size - header;
    if header > 0 && !starts_with(reader, tag_start, end, APE_MAGIC)? {
        return Err(unparsed("ape header"));
    }
    Ok(Some(tag_start..end))
}

// The offset of the first byte of `range` that is not zero.
fn first_nonzero<R: Read + Seek>(
    reader: &mut R,
    range: Range<u64>,
    pace: &mut Pace,
) -> Result<Option<u64>, WalkError> {
    let mut buf = [0u8; GAP_BLOCK];
    let mut at = range.start;
    while at < range.end {
        let n = (range.end - at).min(GAP_BLOCK as u64) as usize;
        read_at(reader, at, &mut buf[..n])?;
        if let Some(i) = buf[..n].iter().position(|&b| b != 0) {
            return Ok(Some(at + i as u64));
        }
        at += n as u64;
        pace.advance(n as u64)?;
    }
    Ok(None)
}

// The first frame as an info frame when it holds a Xing, Info or VBRI header.
fn info_frame<R: Read + Seek>(
    reader: &mut R,
    header: &FrameHeader,
    frame: Range<u64>,
    pace: &mut Pace,
) -> Result<Option<InfoFrame>, WalkError> {
    let mut bytes = vec![0u8; header.len as usize];
    read_at(reader, frame.start, &mut bytes)?;
    let at = |offset: u64, magic: &[u8]| {
        let o = offset as usize;
        bytes.get(o..o + magic.len()) == Some(magic)
    };
    let data = header.data_at();
    let (kind, offset) = match () {
        _ if at(data, b"Xing") => (InfoKind::Xing, data),
        _ if at(data, b"Info") => (InfoKind::Info, data),
        // VBRI sits 32 bytes after the header whatever the channel mode.
        _ if at(36, b"VBRI") => (InfoKind::Vbri, 36),
        _ => return Ok(None),
    };
    let encoder_at = match kind {
        InfoKind::Vbri => None,
        _ => encoder_tag(&bytes, offset),
    };
    let blake3 = hash_range::<_, WalkError>(reader, frame.clone(), pace)?;
    let id: &[u8] = match kind {
        InfoKind::Xing => b"Xing",
        InfoKind::Info => b"Info",
        InfoKind::Vbri => b"VBRI",
    };
    Ok(Some(InfoFrame {
        kind,
        header: *header,
        unit: Unit {
            key: key(id),
            range: frame.clone(),
            blake3,
        },
        tag_at: frame.start + offset,
        encoder_at: encoder_at.map(|o| frame.start + o),
    }))
}

// The offset in the frame of the encoder tag after the Xing or Info header at `xing`: past the
// flags and the fields they name (frame count, byte count, seek table, quality), when it starts
// with four ASCII letters or digits.
fn encoder_tag(frame: &[u8], xing: u64) -> Option<u64> {
    let x = xing as usize;
    let flags = u32::from_be_bytes(frame.get(x + 4..x + 8)?.try_into().ok()?);
    let fields = [(0x1, 4), (0x2, 4), (0x4, 100), (0x8, 4)];
    let skip: usize = fields
        .iter()
        .filter(|(bit, _)| flags & bit != 0)
        .map(|(_, n)| n)
        .sum();
    let at = x + 8 + skip;
    let name = frame.get(at..at + 4)?;
    name.iter()
        .all(u8::is_ascii_alphanumeric)
        .then_some(at as u64)
}

#[cfg(test)]
pub(crate) mod tests;
