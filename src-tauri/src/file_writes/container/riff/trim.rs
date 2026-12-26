/*
 * The WAV trim writer: a plan that keeps one frame range of the `data` chunk and rewrites every
 * chunk tied to sample positions so it still points at the same audio. The data is sliced on whole
 * frames, `fact` gets the new sample count, cue points and sampler loops move back by the head cut,
 * and the bext TimeReference moves forward by it, as do the iXML timestamps that mirror it. adtl
 * labels name their cue by id, and no cue is dropped, so they are copied as stored. A point or loop in the removed part refuses the trim, as
 * does a chunk tied to positions that is not rewritten. A trim makes loudness values wrong, so
 * ReplayGain frames in the `id3 ` chunk are removed and the bext loudness fields are set to "not
 * set"; TLEN gets the new length. A signed content credential is dropped, and every other chunk is
 * copied.
 */

// -- Library Imports --
use std::fmt;
use std::io::{self, Read, Seek, SeekFrom};
use std::ops::Range;

// -- Local Imports --
use super::tags::{Out, TagsError};
use super::{walk_riff, Body, Chunk, CHUNK_HEADER_FIELD, CHUNK_HEADER_LEN, CREDENTIAL, PAD_FIELD};
use crate::file_writes::container::id3v2::credential::removals;
use crate::file_writes::container::id3v2::frame::{LATIN1, UTF16, UTF16BE, UTF8};
use crate::file_writes::container::id3v2::rebuild::{Change, FrameEdit, RebuildError};
use crate::file_writes::container::id3v2::{Tag, HEADER_LEN};
use crate::file_writes::container::pace::{Pace, Paused};
use crate::file_writes::container::{
    Derived, Edit, EditOp, Expect, Layout, Piece, Unit, WritePlan,
};
use crate::file_writes::verify::WalkError;

/// Chunks tied to sample positions that the writer does not rewrite.
const UNWRITTEN: [&[u8; 4]; 3] = [b"plst", b"levl", b"PEAK"];

/// ID3v2 frames tied to positions in the audio that the writer does not rewrite.
const TIMED_FRAMES: [&[u8; 4]; 7] = [
    b"SYLT", b"ETCO", b"MLLT", b"SYTC", b"POSS", b"CHAP", b"CTOC",
];

/// The offset of the TimeReference in a bext body, after the description, originator, its
/// reference, and the origination date and time.
const TIME_REFERENCE_AT: usize = 338;

/// The offset of the bext version, and of the five loudness fields a version 2 bext holds.
const BEXT_VERSION_AT: usize = 346;
const LOUDNESS: Range<usize> = 412..422;

/// The value of a bext loudness field that is not set.
const LOUDNESS_UNSET: [u8; 2] = 0x7FFFu16.to_le_bytes();

/// The iXML timestamps of the first sample, as low and high 32-bit halves of one sample count.
const IXML_TIMESTAMPS: [(&str, &str); 2] = [
    ("BWF_TIME_REFERENCE_LOW", "BWF_TIME_REFERENCE_HIGH"),
    (
        "TIMESTAMP_SAMPLES_SINCE_MIDNIGHT_LO",
        "TIMESTAMP_SAMPLES_SINCE_MIDNIGHT_HI",
    ),
];

/// The length of a cue point, of a sampler loop, and of the smpl header before its loops.
const CUE_POINT_LEN: usize = 24;
const LOOP_LEN: usize = 24;
const SMPL_HEADER_LEN: usize = 36;

/// A planned WAV trim and the source walk it was planned against.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct TrimWav {
    pub layout: Layout,
    pub plan: WritePlan,
    /// The frames kept, the asked range clamped to the data.
    pub kept: Range<u64>,
    pub sample_rate: u32,
    /// The cue points and sampler loops the file holds; a head cut moves them all.
    pub markers: u32,
    /// Whether ReplayGain frames are removed.
    pub loudness_removed: bool,
}

/// Why a WAV trim was not planned.
#[derive(Debug)]
pub enum TrimError {
    /// The file has a shape the writer does not trim.
    Layout(String),
    /// A cue point, loop or region falls in the removed part.
    PointInCut(String),
    Paused(Paused),
    Io(io::Error),
}

impl fmt::Display for TrimError {
    fn fmt(&self, f: &mut fmt::Formatter<'_>) -> fmt::Result {
        match self {
            TrimError::Layout(d) => write!(f, "layout: {d}"),
            TrimError::PointInCut(d) => write!(f, "pointInCut: {d}"),
            TrimError::Paused(Paused::Yielded) => f.write_str("yielded"),
            TrimError::Paused(Paused::Cancelled) => f.write_str("cancelled"),
            TrimError::Io(e) => e.fmt(f),
        }
    }
}

impl From<WalkError> for TrimError {
    fn from(e: WalkError) -> Self {
        match e {
            WalkError::Unparsed(detail) => TrimError::Layout(detail),
            WalkError::Paused(why) => TrimError::Paused(why),
            WalkError::Io(e) => TrimError::Io(e),
        }
    }
}

impl From<TagsError> for TrimError {
    fn from(e: TagsError) -> Self {
        match e {
            TagsError::Layout(detail) | TagsError::Change(detail) => TrimError::Layout(detail),
            TagsError::Paused(why) => TrimError::Paused(why),
            TagsError::Io(e) => TrimError::Io(e),
        }
    }
}

impl From<RebuildError> for TrimError {
    fn from(e: RebuildError) -> Self {
        TagsError::from(e).into()
    }
}

impl From<io::Error> for TrimError {
    fn from(e: io::Error) -> Self {
        TrimError::Io(e)
    }
}

/// The sample format a trim slices by.
struct Pcm {
    sample_rate: u32,
    block_align: u64,
}

/// The kept frames, which positions are measured against.
struct Cut {
    head: u64,
    end: u64,
}

impl Cut {
    // A position kept by the cut, moved back by the head; `end` itself is the new end and is kept.
    fn point(&self, at: u64, what: &str) -> Result<u64, TrimError> {
        match (self.head..=self.end).contains(&at) {
            true => Ok(at - self.head),
            false => Err(TrimError::PointInCut(format!("{what} at {at}"))),
        }
    }
}

/// Walks the WAV file `reader` holds and plans keeping `frames` of it. Nothing is written; a file
/// the writer does not trim is refused here, before any temp exists.
pub fn plan_trim<R: Read + Seek>(
    reader: &mut R,
    frames: Range<u64>,
    pace: &mut Pace,
) -> Result<TrimWav, TrimError> {
    let len = reader.seek(SeekFrom::End(0))?;
    let riff = walk_riff(reader, len, pace)?;
    let pcm = pcm(reader, &riff.chunks)?;
    let data = riff
        .chunks
        .iter()
        .find(|c| matches!(c.body, Body::Data))
        .ok_or_else(|| layout("no data chunk"))?;
    let body = data.body_range();
    let total = (body.end - body.start) / pcm.block_align;
    let kept = frames.start..frames.end.min(total);
    if kept.start >= kept.end {
        return Err(layout("the cut keeps no audio"));
    }
    let cut = Cut {
        head: kept.start,
        end: kept.end,
    };

    let cues = match unit_chunk(&riff.chunks, b"cue ") {
        Some((_, unit)) => cue_points(&read(reader, unit.range.clone())?)?,
        None => Vec::new(),
    };
    let tag = riff.id3().map(|id3| &id3.tag);
    let mut frame_changes = match tag {
        Some(tag) => tag_changes(reader, tag, kept.end - kept.start, pcm.sample_rate)?,
        None => FrameChanges::default(),
    };
    if let Some(tag) = tag {
        frame_changes.changes.extend(removals(reader, tag)?);
    }

    let mut out = Out::new();
    let mut markers = cues.len() as u32;
    let mut bext_loudness = false;
    for chunk in &riff.chunks {
        match &chunk.body {
            Body::Data => {
                let start = body.start + kept.start * pcm.block_align;
                let stop = body.start + kept.end * pcm.block_align;
                data_chunk(&mut out, start..stop)?;
            }
            Body::Unit(unit) if chunk.id == CREDENTIAL => out.remove(unit),
            Body::Unit(unit) if UNWRITTEN.contains(&&chunk.id) => {
                let id = String::from_utf8_lossy(&unit.key.id).into_owned();
                return Err(layout(format!("a {id} chunk")));
            }
            Body::Unit(unit) if &chunk.id == b"iXML" && cut.head > 0 => {
                let body = read(reader, chunk.body_range())?;
                let moved = ixml(&body, cut.head, pcm.sample_rate)?;
                replace(&mut out, chunk, unit, moved)?;
            }
            Body::Unit(unit) if is_timed(&chunk.id) => {
                let mut body = read(reader, chunk.body_range())?;
                match &chunk.id {
                    b"fact" => fact(&mut body, kept.end - kept.start)?,
                    b"cue " => shift_cues(&mut body, &cues, &cut)?,
                    b"smpl" => markers += shift_loops(&mut body, &cut)?,
                    b"bext" => bext_loudness = bext(&mut body, cut.head)?,
                    _ => regions(&mut body, &cues, &cut)?,
                }
                replace(&mut out, chunk, unit, body)?;
            }
            Body::Id3(id3) if !frame_changes.changes.is_empty() => {
                out.id3_chunk(
                    chunk.id,
                    &id3.tag,
                    &frame_changes.changes,
                    Some(chunk),
                    None,
                )?;
            }
            _ => out.copy(chunk.range.start..chunk.end()),
        }
    }

    let samples = kept.end - kept.start;
    Ok(TrimWav {
        layout: riff.layout(),
        plan: out.finish(Expect::Trim { samples, md5: None })?,
        kept,
        sample_rate: pcm.sample_rate,
        markers,
        loudness_removed: frame_changes.loudness_removed || bext_loudness,
    })
}

fn layout(detail: impl Into<String>) -> TrimError {
    TrimError::Layout(detail.into())
}

fn le16(bytes: &[u8], at: usize) -> u16 {
    u16::from_le_bytes([bytes[at], bytes[at + 1]])
}

fn le32(bytes: &[u8], at: usize) -> u32 {
    u32::from_le_bytes(bytes[at..at + 4].try_into().expect("four bytes"))
}

fn put32(bytes: &mut [u8], at: usize, value: u32) {
    bytes[at..at + 4].copy_from_slice(&value.to_le_bytes());
}

fn read<R: Read + Seek>(reader: &mut R, range: Range<u64>) -> io::Result<Vec<u8>> {
    let mut buf = vec![0u8; (range.end - range.start) as usize];
    reader.seek(SeekFrom::Start(range.start))?;
    reader.read_exact(&mut buf)?;
    Ok(buf)
}

fn unit_chunk<'a>(chunks: &'a [Chunk], id: &[u8; 4]) -> Option<(&'a Chunk, &'a Unit)> {
    chunks.iter().find_map(|c| match &c.body {
        Body::Unit(unit) if &c.id == id => Some((c, unit)),
        _ => None,
    })
}

// The chunks a trim rewrites or checks: LIST here is any list but INFO, which the walk reads apart.
fn is_timed(id: &[u8; 4]) -> bool {
    matches!(id, b"fact" | b"cue " | b"smpl" | b"bext" | b"LIST")
}

// The format of the `fmt ` chunk, which must be integer or float PCM, plain or extensible.
fn pcm<R: Read + Seek>(reader: &mut R, chunks: &[Chunk]) -> Result<Pcm, TrimError> {
    let (chunk, _) = unit_chunk(chunks, b"fmt ").ok_or_else(|| layout("no fmt chunk"))?;
    let body = read(reader, chunk.body_range())?;
    if body.len() < 16 {
        return Err(layout("short fmt chunk"));
    }
    let tag = match le16(&body, 0) {
        0xFFFE if body.len() >= 40 => le16(&body, 24),
        0xFFFE => return Err(layout("short extensible fmt chunk")),
        tag => tag,
    };
    if !matches!(tag, 1 | 3) {
        return Err(layout(format!("format tag {tag:#06x}")));
    }
    let (sample_rate, block_align) = (le32(&body, 4), u64::from(le16(&body, 12)));
    if sample_rate == 0 || block_align == 0 {
        return Err(layout("a zero sample rate or block align"));
    }
    Ok(Pcm {
        sample_rate,
        block_align,
    })
}

// Writes the data chunk holding `range` of the source: a new header, the kept frames, and a pad
// byte when their length is odd.
fn data_chunk(out: &mut Out, range: Range<u64>) -> Result<(), TrimError> {
    let len = range.end - range.start;
    let header =
        super::chunk_header(b"data", len).ok_or_else(|| layout("the data chunk is too large"))?;
    out.derived.push(Derived {
        field: CHUNK_HEADER_FIELD,
        range: out.at..out.at + CHUNK_HEADER_LEN,
    });
    out.add(
        vec![Piece::Bytes(header.to_vec())],
        Vec::new(),
        Vec::new(),
        CHUNK_HEADER_LEN,
    );
    out.copy(range);
    if len % 2 == 1 {
        out.derived.push(Derived {
            field: PAD_FIELD,
            range: out.at..out.at + 1,
        });
        out.add(vec![Piece::Bytes(vec![0])], Vec::new(), Vec::new(), 1);
    }
    Ok(())
}

// Writes `body` as the body of the unit `chunk` holds, as an edit when it differs, with a header
// for its length and a pad byte when that length is odd.
fn replace(out: &mut Out, chunk: &Chunk, unit: &Unit, body: Vec<u8>) -> Result<(), TrimError> {
    let header = super::chunk_header(&chunk.id, body.len() as u64)
        .ok_or_else(|| layout("a chunk is too large"))?;
    let bytes = [&header[..], &body].concat();
    if blake3::hash(&bytes) == unit.blake3 {
        out.copy(chunk.range.start..chunk.end());
        return Ok(());
    }
    let edit = Edit {
        key: unit.key.clone(),
        op: EditOp::Replace(blake3::hash(&bytes)),
    };
    let len = bytes.len() as u64;
    out.add(vec![Piece::Bytes(bytes)], vec![edit], Vec::new(), len);
    if body.len() % 2 == 1 {
        out.derived.push(Derived {
            field: PAD_FIELD,
            range: out.at..out.at + 1,
        });
        out.add(vec![Piece::Bytes(vec![0])], Vec::new(), Vec::new(), 1);
    }
    Ok(())
}

fn fact(body: &mut [u8], samples: u64) -> Result<(), TrimError> {
    if body.len() < 4 {
        return Err(layout("short fact chunk"));
    }
    let samples = u32::try_from(samples).map_err(|_| layout("too many samples for fact"))?;
    put32(body, 0, samples);
    Ok(())
}

/// One cue point: its id and its sample offset in the data chunk.
struct CuePoint {
    id: u32,
    offset: u64,
}

// The cue points of a `cue ` chunk, header included. Each must point into the one data chunk by
// sample offset, with no playlist chunk or block offset to keep in step.
fn cue_points(chunk: &[u8]) -> Result<Vec<CuePoint>, TrimError> {
    let body = &chunk[CHUNK_HEADER_LEN as usize..];
    if body.len() < 4 {
        return Err(layout("short cue chunk"));
    }
    let n = le32(body, 0) as usize;
    if body.len() != 4 + n * CUE_POINT_LEN {
        return Err(layout("cue chunk size"));
    }
    body[4..]
        .as_chunks::<CUE_POINT_LEN>()
        .0
        .iter()
        .map(|point| {
            let (chunk_start, block_start) = (le32(point, 12), le32(point, 16));
            if &point[8..12] != b"data" || chunk_start != 0 || block_start != 0 {
                return Err(layout("a cue point outside the data chunk"));
            }
            Ok(CuePoint {
                id: le32(point, 0),
                offset: u64::from(le32(point, 20)),
            })
        })
        .collect()
}

// Moves each cue point's position and sample offset back by the head cut.
fn shift_cues(body: &mut [u8], cues: &[CuePoint], cut: &Cut) -> Result<(), TrimError> {
    for (point, cue) in body[4..]
        .as_chunks_mut::<CUE_POINT_LEN>()
        .0
        .iter_mut()
        .zip(cues)
    {
        let what = format!("cue {}", cue.id);
        let position = cut.point(u64::from(le32(point, 4)), &what)?;
        let offset = cut.point(cue.offset, &what)?;
        put32(point, 4, position as u32);
        put32(point, 20, offset as u32);
    }
    Ok(())
}

// Moves each sampler loop back by the head cut, and returns how many there are. A loop's end is
// its last sample, so it must lie before the kept end.
fn shift_loops(body: &mut [u8], cut: &Cut) -> Result<u32, TrimError> {
    if body.len() < SMPL_HEADER_LEN {
        return Err(layout("short smpl chunk"));
    }
    let n = le32(body, 28) as usize;
    if body.len() < SMPL_HEADER_LEN + n * LOOP_LEN {
        return Err(layout("smpl chunk size"));
    }
    if cut.head > 0 && le32(body, 24) != 0 {
        return Err(layout("a smpl SMPTE offset"));
    }
    let loops = &mut body[SMPL_HEADER_LEN..SMPL_HEADER_LEN + n * LOOP_LEN];
    for (i, lp) in loops.as_chunks_mut::<LOOP_LEN>().0.iter_mut().enumerate() {
        let (start, end) = (u64::from(le32(lp, 8)), u64::from(le32(lp, 12)));
        let what = format!("loop {i}");
        if start > end || end >= cut.end {
            return Err(TrimError::PointInCut(what));
        }
        put32(lp, 8, cut.point(start, &what)? as u32);
        put32(lp, 12, cut.point(end, &what)? as u32);
    }
    Ok(n as u32)
}

// Moves the TimeReference, the sample count since midnight of the first sample, by the head cut, and
// unsets the loudness fields of a version 2 bext. Returns whether a loudness field was set.
fn bext(body: &mut [u8], head: u64) -> Result<bool, TrimError> {
    if body.len() < BEXT_VERSION_AT + 2 {
        return Err(layout("short bext chunk"));
    }
    let field = &mut body[TIME_REFERENCE_AT..TIME_REFERENCE_AT + 8];
    let at = u64::from_le_bytes(field.try_into().expect("eight bytes"));
    let moved = at
        .checked_add(head)
        .ok_or_else(|| layout("bext time reference"))?;
    field.copy_from_slice(&moved.to_le_bytes());
    if le16(body, BEXT_VERSION_AT) < 2 {
        return Ok(false);
    }
    let Some(loudness) = body.get_mut(LOUDNESS) else {
        return Err(layout("short version 2 bext chunk"));
    };
    let was_set = loudness
        .as_chunks::<2>()
        .0
        .iter()
        .any(|f| *f != LOUDNESS_UNSET);
    for field in loudness.as_chunks_mut::<2>().0 {
        *field = LOUDNESS_UNSET;
    }
    Ok(was_set)
}

/// One number of an iXML element: the range of its digits in the text, and its value.
struct IxmlNumber {
    digits: Range<usize>,
    value: u64,
}

// Moves the iXML timestamps of the first sample by the head cut, rewriting only their digits. A
// timestamp that is not one plain decimal element, a half without its other half, or a timestamp
// rate other than the file's is refused: the new value could not be told for sure.
fn ixml(body: &[u8], head: u64, rate: u32) -> Result<Vec<u8>, TrimError> {
    if let Some(stamp_rate) = ixml_number(body, "TIMESTAMP_SAMPLE_RATE")? {
        if stamp_rate.value != u64::from(rate) {
            return Err(layout("an iXML timestamp rate other than the file's"));
        }
    }
    let mut writes = Vec::new();
    for (lo, hi) in IXML_TIMESTAMPS {
        let (low, high) = match (ixml_number(body, lo)?, ixml_number(body, hi)?) {
            (None, None) => continue,
            (Some(low), Some(high)) => (low, high),
            _ => return Err(layout(format!("iXML {lo} without its other half"))),
        };
        if low.value > u64::from(u32::MAX) || high.value > u64::from(u32::MAX) {
            return Err(layout(format!("iXML {lo} out of range")));
        }
        let moved = ((high.value << 32) | low.value)
            .checked_add(head)
            .ok_or_else(|| layout(format!("iXML {lo} out of range")))?;
        writes.push((low.digits, (moved & 0xFFFF_FFFF).to_string()));
        writes.push((high.digits, (moved >> 32).to_string()));
    }
    // Later ranges first, so a rewrite never moves the ranges still to come.
    writes.sort_by_key(|(digits, _)| std::cmp::Reverse(digits.start));
    let mut out = body.to_vec();
    for (digits, value) in writes {
        out.splice(digits, value.into_bytes());
    }
    Ok(out)
}

// The number the one element `name` holds, None when the text has no such element. An element
// with attributes, empty, given twice or holding anything but decimal digits is refused.
fn ixml_number(text: &[u8], name: &str) -> Result<Option<IxmlNumber>, TrimError> {
    let open = format!("<{name}");
    let starts: Vec<usize> = text
        .windows(open.len())
        .enumerate()
        .filter(|(at, w)| {
            *w == open.as_bytes()
                && text
                    .get(at + open.len())
                    .is_none_or(|&b| !(b.is_ascii_alphanumeric() || b == b'_'))
        })
        .map(|(at, _)| at)
        .collect();
    let refuse = || layout(format!("iXML {name} cannot be read"));
    let at = match starts.as_slice() {
        [] => return Ok(None),
        [at] => *at + open.len(),
        _ => return Err(refuse()),
    };
    if text.get(at) != Some(&b'>') {
        return Err(refuse());
    }
    let close = format!("</{name}>");
    let inner = at + 1;
    let end = text[inner..]
        .windows(close.len())
        .position(|w| w == close.as_bytes())
        .ok_or_else(refuse)?
        + inner;
    let lead = text[inner..end]
        .iter()
        .take_while(|b| b.is_ascii_whitespace())
        .count();
    let trail = text[inner..end]
        .iter()
        .rev()
        .take_while(|b| b.is_ascii_whitespace())
        .count();
    let digits = inner + lead..(end - trail).max(inner + lead);
    let raw = &text[digits.clone()];
    if raw.is_empty() || !raw.iter().all(u8::is_ascii_digit) {
        return Err(refuse());
    }
    let value = std::str::from_utf8(raw)
        .ok()
        .and_then(|d| d.parse().ok())
        .ok_or_else(refuse)?;
    Ok(Some(IxmlNumber { digits, value }))
}

// Checks the regions of an adtl list: each `ltxt` spans samples from its cue point, and must end
// within the kept frames. A list of another type is left as it is.
fn regions(body: &mut [u8], cues: &[CuePoint], cut: &Cut) -> Result<(), TrimError> {
    if body.len() < 4 {
        return Err(layout("short list"));
    }
    if &body[..4] != b"adtl" {
        return Ok(());
    }
    let mut at = 4;
    while at < body.len() {
        if body.len() - at < CHUNK_HEADER_LEN as usize {
            return Err(layout("short adtl subchunk"));
        }
        let size = le32(body, at + 4) as usize;
        let sub = at + CHUNK_HEADER_LEN as usize;
        if body.len() - sub < size {
            return Err(layout("adtl subchunk runs past its list"));
        }
        if &body[at..at + 4] == b"ltxt" && size >= 8 {
            let id = le32(body, sub);
            let span = u64::from(le32(body, sub + 4));
            if let Some(cue) = cues.iter().find(|c| c.id == id) {
                cut.point(cue.offset + span, &format!("region {id}"))?;
            }
        }
        at = sub + size + size % 2;
    }
    Ok(())
}

/// The frame changes a trim makes to an ID3v2 tag.
#[derive(Default)]
struct FrameChanges {
    changes: Vec<Change>,
    loudness_removed: bool,
}

// Removes the ReplayGain TXXX frames and sets TLEN to the kept length. TXXX frames are keyed by
// their place among the TXXX frames, so the ones kept move up into the freed places and the last
// places go: no kept frame is left under a key it did not have, except as a named edit.
fn tag_changes<R: Read + Seek>(
    reader: &mut R,
    tag: &Tag,
    samples: u64,
    rate: u32,
) -> Result<FrameChanges, TrimError> {
    let mut changes = Vec::new();
    let mut txxx = Vec::new();
    let mut tlen = 0;
    for frame in &tag.frames {
        let id = frame.id();
        if TIMED_FRAMES.contains(&&id) {
            return Err(layout(format!("{} frame", String::from_utf8_lossy(&id))));
        }
        match &id {
            b"TXXX" => txxx.push(read(reader, frame.unit.range.clone())?),
            b"TLEN" => {
                let ms = samples * 1000 / u64::from(rate);
                changes.push(Change {
                    id,
                    occurrence: tlen,
                    edit: FrameEdit::Text(vec![ms.to_string()]),
                });
                tlen += 1;
            }
            _ => {}
        }
    }
    let mut kept = Vec::new();
    for bytes in &txxx {
        if !replaygain(bytes)? {
            kept.push(bytes);
        }
    }
    let loudness_removed = kept.len() < txxx.len();
    for (i, stored) in txxx.iter().enumerate() {
        let edit = match kept.get(i) {
            Some(&bytes) if bytes == stored => continue,
            Some(&bytes) => FrameEdit::Raw(bytes.clone()),
            None => FrameEdit::Remove,
        };
        changes.push(Change {
            id: *b"TXXX",
            occurrence: i as u32,
            edit,
        });
    }
    Ok(FrameChanges {
        changes,
        loudness_removed,
    })
}

/// Whether a whole TXXX frame's description names a ReplayGain value.
pub(in crate::file_writes::container) fn replaygain(frame: &[u8]) -> Result<bool, TrimError> {
    if frame[9] != 0 {
        return Err(layout("a TXXX frame with format flags"));
    }
    let Some((&encoding, text)) = frame[HEADER_LEN as usize..].split_first() else {
        return Ok(false);
    };
    let description = match encoding {
        LATIN1 | UTF8 => {
            let end = text.iter().position(|&b| b == 0).unwrap_or(text.len());
            String::from_utf8_lossy(&text[..end]).into_owned()
        }
        UTF16 | UTF16BE => {
            let big = encoding == UTF16BE || text.starts_with(&[0xFE, 0xFF]);
            let units: Vec<u16> = text
                .as_chunks::<2>()
                .0
                .iter()
                .map(|p| match big {
                    true => u16::from_be_bytes([p[0], p[1]]),
                    false => u16::from_le_bytes([p[0], p[1]]),
                })
                .skip_while(|&u| u == 0xFEFF)
                .take_while(|&u| u != 0)
                .collect();
            String::from_utf16_lossy(&units)
        }
        _ => return Err(layout("a TXXX frame of unknown encoding")),
    };
    Ok(description.to_ascii_uppercase().starts_with("REPLAYGAIN_"))
}

#[cfg(test)]
pub(crate) mod tests;
