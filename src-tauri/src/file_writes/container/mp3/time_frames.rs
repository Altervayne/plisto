/*
 * The ID3v2 frames of an MP3 that a trim rewrites because they name positions in the audio or its
 * length. TLEN gets the kept length. Chapters (CHAP), event timing codes (ETCO) and synced lyrics
 * (SYLT) in milliseconds move back by the head cut, written in place at their own length, so no
 * frame is renumbered. A chapter the cut falls in is shortened to the kept part, and one wholly
 * removed refuses the trim, as does an event or a synced lyric in the removed part. ReplayGain TXXX frames are
 * removed, since a trim makes their values wrong. Frames tied to positions in another way (MLLT,
 * SYTC, POSS, ASPI, CHAP byte offsets, times counted in MPEG frames) refuse the trim. A rewritten
 * frame must be stored plainly: format flags or a tag-wide unsynchronisation refuse it.
 */

// -- Library Imports --
use std::io::{Read, Seek, SeekFrom};
use std::ops::RangeInclusive;

// -- Local Imports --
use crate::file_writes::container::id3v2::frame::{UTF16, UTF16BE};
use crate::file_writes::container::id3v2::rebuild::{Change, FrameEdit};
use crate::file_writes::container::id3v2::{Tag, HEADER_LEN};
use crate::file_writes::container::riff::trim::{replaygain, TrimError};

/// Frames tied to positions that the writer does not rewrite.
const UNWRITTEN: [&[u8; 4]; 4] = [b"MLLT", b"SYTC", b"POSS", b"ASPI"];

/// The time stamp format of milliseconds in ETCO and SYLT.
const MILLISECONDS: u8 = 2;

/// A CHAP byte offset that is not set.
const NO_OFFSET: u32 = u32::MAX;

/// The tag-wide unsynchronisation flag.
const UNSYNCHRONISED: u8 = 0x80;

/// The kept audio, in milliseconds of the source.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct Cut {
    /// The positions kept: from the head cut to the new end, both included.
    pub kept: RangeInclusive<u64>,
    /// The kept length TLEN states.
    pub length: u64,
}

impl Cut {
    // A kept position moved back by the head cut.
    fn point(&self, at: u32, what: &str) -> Result<u32, TrimError> {
        match self.kept.contains(&u64::from(at)) {
            true => Ok((u64::from(at) - self.kept.start()) as u32),
            false => Err(TrimError::PointInCut(format!("{what} at {at} ms"))),
        }
    }
}

/// The frame changes of a trim, and what they do.
#[derive(Debug, Clone, Default, PartialEq, Eq)]
pub struct FrameChanges {
    pub changes: Vec<Change>,
    pub loudness_removed: bool,
    /// The chapters and timing events that move.
    pub markers: u32,
}

/// The frame changes trimming the audio under `tag` to `cut` makes.
pub fn frame_changes<R: Read + Seek>(
    reader: &mut R,
    tag: &Tag,
    cut: &Cut,
) -> Result<FrameChanges, TrimError> {
    let mut out = FrameChanges::default();
    let mut txxx = Vec::new();
    let mut seen: Vec<([u8; 4], u32)> = Vec::new();
    for frame in &tag.frames {
        let id = frame.id();
        let occurrence = match seen.iter_mut().find(|(i, _)| *i == id) {
            Some((_, n)) => {
                *n += 1;
                *n
            }
            None => {
                seen.push((id, 0));
                0
            }
        };
        if UNWRITTEN.contains(&&id) {
            return Err(layout(format!("{} frame", String::from_utf8_lossy(&id))));
        }
        let timed = matches!(&id, b"CHAP" | b"ETCO" | b"SYLT");
        if !timed && &id != b"TXXX" && &id != b"TLEN" {
            continue;
        }
        let mut bytes = read(reader, frame.unit.range.clone())?;
        if &id == b"TXXX" {
            txxx.push(bytes);
            continue;
        }
        let edit = match &id {
            b"TLEN" => FrameEdit::Text(vec![cut.length.to_string()]),
            _ => {
                if tag.flags & UNSYNCHRONISED != 0 || bytes[9] != 0 {
                    let name = String::from_utf8_lossy(&id);
                    return Err(layout(format!("a stored {name} frame")));
                }
                let body = &mut bytes[HEADER_LEN as usize..];
                out.markers += match &id {
                    b"CHAP" => chapter(body, cut)?,
                    b"ETCO" => events(body, cut)?,
                    _ => synced_lyrics(body, cut).map(|_| 0)?,
                };
                FrameEdit::Raw(bytes)
            }
        };
        out.changes.push(Change {
            id,
            occurrence,
            edit,
        });
    }
    let kept: Vec<&Vec<u8>> = txxx
        .iter()
        .filter_map(|bytes| match replaygain(bytes) {
            Ok(true) => None,
            Ok(false) => Some(Ok(bytes)),
            Err(e) => Some(Err(e)),
        })
        .collect::<Result<_, _>>()?;
    out.loudness_removed = kept.len() < txxx.len();
    // TXXX frames are keyed by their place among the TXXX frames, so the ones kept move up into the
    // freed places and the last places go.
    for (i, stored) in txxx.iter().enumerate() {
        let edit = match kept.get(i) {
            Some(&bytes) if bytes == stored => continue,
            Some(&bytes) => FrameEdit::Raw(bytes.clone()),
            None => FrameEdit::Remove,
        };
        out.changes.push(Change {
            id: *b"TXXX",
            occurrence: i as u32,
            edit,
        });
    }
    Ok(out)
}

// Moves a CHAP body's start and end times: an element id, then start, end and two byte offsets.
fn chapter(body: &mut [u8], cut: &Cut) -> Result<u32, TrimError> {
    let id_end = body
        .iter()
        .position(|&b| b == 0)
        .ok_or_else(|| layout("a CHAP frame without an element id"))?;
    let times = id_end + 1;
    if body.len() < times + 16 {
        return Err(layout("a short CHAP frame"));
    }
    if be32(body, times + 8) != NO_OFFSET || be32(body, times + 12) != NO_OFFSET {
        return Err(layout("a CHAP frame with byte offsets"));
    }
    let (start, end) = (
        u64::from(be32(body, times)),
        u64::from(be32(body, times + 4)),
    );
    let (head, last) = (*cut.kept.start(), *cut.kept.end());
    // A chapter the cut falls in is shortened to the kept part; one wholly removed refuses.
    if (head > 0 && end <= head) || start > last {
        return Err(TrimError::PointInCut(format!("a chapter at {start} ms")));
    }
    let moved = [start.max(head) - head, end.min(last) - head];
    for (at, ms) in [times, times + 4].into_iter().zip(moved) {
        body[at..at + 4].copy_from_slice(&(ms as u32).to_be_bytes());
    }
    Ok(1)
}

// Moves the events of an ETCO body: a time stamp format, then a type byte and a time per event.
fn events(body: &mut [u8], cut: &Cut) -> Result<u32, TrimError> {
    if body.first() != Some(&MILLISECONDS) || !(body.len() - 1).is_multiple_of(5) {
        return Err(layout("an ETCO frame not in milliseconds"));
    }
    let mut n = 0;
    for at in (2..body.len()).step_by(5) {
        let moved = cut.point(be32(body, at), "a timing event")?;
        body[at..at + 4].copy_from_slice(&moved.to_be_bytes());
        n += 1;
    }
    Ok(n)
}

// Moves the lines of a SYLT body: encoding, language, time stamp format, content type and a
// descriptor, then a text and a time per line.
fn synced_lyrics(body: &mut [u8], cut: &Cut) -> Result<(), TrimError> {
    let short = || layout("a short SYLT frame");
    let &encoding = body.first().ok_or_else(short)?;
    if body.get(4) != Some(&MILLISECONDS) {
        return Err(layout("a SYLT frame not in milliseconds"));
    }
    let mut at = text_end(body, 6, encoding).ok_or_else(short)?;
    while at < body.len() {
        let time = text_end(body, at, encoding).ok_or_else(short)?;
        if body.len() < time + 4 {
            return Err(short());
        }
        let moved = cut.point(be32(body, time), "a synced lyric")?;
        body[time..time + 4].copy_from_slice(&moved.to_be_bytes());
        at = time + 4;
    }
    Ok(())
}

// The offset after the terminated text that starts at `at`: one zero byte, or two on a UTF-16
// boundary.
fn text_end(body: &[u8], at: usize, encoding: u8) -> Option<usize> {
    let rest = body.get(at..)?;
    match encoding {
        UTF16 | UTF16BE => rest
            .as_chunks::<2>()
            .0
            .iter()
            .position(|unit| unit == &[0, 0])
            .map(|i| at + i * 2 + 2),
        _ => rest.iter().position(|&b| b == 0).map(|i| at + i + 1),
    }
}

fn be32(bytes: &[u8], at: usize) -> u32 {
    u32::from_be_bytes([bytes[at], bytes[at + 1], bytes[at + 2], bytes[at + 3]])
}

fn layout(detail: impl Into<String>) -> TrimError {
    TrimError::Layout(detail.into())
}

fn read<R: Read + Seek>(reader: &mut R, range: std::ops::Range<u64>) -> std::io::Result<Vec<u8>> {
    let mut buf = vec![0u8; (range.end - range.start) as usize];
    reader.seek(SeekFrom::Start(range.start))?;
    reader.read_exact(&mut buf)?;
    Ok(buf)
}
