/*
 * The gapless timing of a track: which part of its decoded samples a player presents. Two stores
 * hold it, and a trim rewrites both. An edit list (an `edts` box holding one `elst` edit) skips the
 * encoder's priming at the start and ends before its padding; an iTunes `iTunSMPB` tag states the
 * priming, the padding and the presented length as hex fields of a text. The edit list wins when a
 * file holds both. An edit list of more than one edit, an empty edit, a rate other than 1, or an
 * iTunSMPB tag that does not read as hex fields refuses the trim.
 */

// -- Library Imports --
use std::io::{Read, Seek};
use std::ops::Range;

// -- Local Imports --
use super::super::{read_at, Node};
use super::durations::rescaled;
use super::stbl::{be32, layout};
use crate::file_writes::container::riff::trim::TrimError;

/// The longest `edts` or `iTunSMPB` box read: far beyond one edit or one tag text.
const MAX_BOX: u64 = 1024;

/// An edit at the normal rate, as a 16.16 fixed-point number.
const RATE_ONE: u32 = 0x0001_0000;

/// The text type of an `ilst` data box.
const UTF8: u32 = 1;

/// An edit list of one edit, read whole.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct Edits {
    /// Where the `edts` box starts in the source.
    pub at: u64,
    bytes: Vec<u8>,
    version: u8,
    /// Where the edit starts in `bytes`.
    entry: usize,
    /// The first media sample presented, in the track's timescale.
    pub media_time: u64,
    /// The presented length, in the movie's timescale.
    pub duration: u64,
}

/// Reads the `edts` box `edts`, which must hold one `elst` box of one edit.
pub fn read_edits<R: Read + Seek>(reader: &mut R, edts: &Node) -> Result<Edits, TrimError> {
    if edts.len() > MAX_BOX {
        return Err(layout("an edit list of more than one edit"));
    }
    let mut bytes = vec![0u8; edts.len() as usize];
    read_at(reader, edts.range.start, &mut bytes)?;
    let h = edts.header as usize;
    let body = &bytes[h..];
    if body.len() < 16 || &body[4..8] != b"elst" || be32(body, 0) as usize != body.len() {
        return Err(layout("an edit list box other than one elst"));
    }
    if be32(body, 12) != 1 {
        return Err(layout("an edit list of more than one edit"));
    }
    let version = body[8];
    let entry = h + 16;
    let width = match version {
        0 => 12,
        1 => 20,
        _ => return Err(layout("an elst version the writer does not read")),
    };
    if bytes.len() != entry + width {
        return Err(layout("elst size"));
    }
    let e = &bytes[entry..];
    let (duration, media_time, rate) = match version {
        0 => (
            u64::from(be32(e, 0)),
            i64::from(be32(e, 4) as i32),
            be32(e, 8),
        ),
        _ => (be64(e, 0), be64(e, 8) as i64, be32(e, 16)),
    };
    if media_time < 0 {
        return Err(layout("an empty edit"));
    }
    if rate != RATE_ONE {
        return Err(layout("an edit at a rate other than 1"));
    }
    if duration == 0 {
        return Err(layout("an edit of no duration"));
    }
    Ok(Edits {
        at: edts.range.start,
        version,
        entry,
        media_time: media_time as u64,
        duration,
        bytes,
    })
}

impl Edits {
    /// The `edts` box presenting `duration` movie units from the media sample `media_time`.
    pub fn with(&self, media_time: u64, duration: u64) -> Result<Vec<u8>, TrimError> {
        let mut out = self.bytes.clone();
        let e = self.entry;
        match self.version {
            0 => {
                let duration =
                    u32::try_from(duration).map_err(|_| layout("an edit duration past 32 bits"))?;
                let time = i32::try_from(media_time)
                    .map_err(|_| layout("an edit media time past 32 bits"))?;
                out[e..e + 4].copy_from_slice(&duration.to_be_bytes());
                out[e + 4..e + 8].copy_from_slice(&time.to_be_bytes());
            }
            _ => {
                let time = i64::try_from(media_time)
                    .map_err(|_| layout("an edit media time past 63 bits"))?;
                out[e..e + 8].copy_from_slice(&duration.to_be_bytes());
                out[e + 8..e + 16].copy_from_slice(&time.to_be_bytes());
            }
        }
        Ok(out)
    }
}

/// An iTunSMPB tag, read whole: its hex fields, of which the second to fourth are the priming,
/// the padding and the presented length, in samples.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct Smpb {
    /// Where the `----` atom starts in the source.
    pub at: u64,
    bytes: Vec<u8>,
    /// Where each field lies in `bytes`.
    fields: Vec<Range<usize>>,
    lower: bool,
    pub priming: u64,
    pub length: u64,
}

/// Reads the freeform iTunSMPB atom `node`: a `mean`, a `name` and one text `data` box.
pub fn read_smpb<R: Read + Seek>(reader: &mut R, node: &Node) -> Result<Smpb, TrimError> {
    let bad = || layout("an iTunSMPB tag that does not read");
    if node.len() > MAX_BOX {
        return Err(bad());
    }
    let mut bytes = vec![0u8; node.len() as usize];
    read_at(reader, node.range.start, &mut bytes)?;
    let mut at = node.header as usize;
    let mut text = None;
    while at < bytes.len() {
        if bytes.len() - at < 8 {
            return Err(bad());
        }
        let size = be32(&bytes, at) as usize;
        if size < 8 || size > bytes.len() - at {
            return Err(bad());
        }
        match &bytes[at + 4..at + 8] {
            b"mean" | b"name" => {}
            b"data" if text.is_none() && size >= 16 && be32(&bytes, at + 8) == UTF8 => {
                text = Some(at + 16..at + size);
            }
            _ => return Err(bad()),
        }
        at += size;
    }
    let text = text.ok_or_else(bad)?;
    let mut fields = Vec::new();
    let mut i = text.start;
    while i < text.end {
        if bytes[i] == b' ' {
            i += 1;
            continue;
        }
        let start = i;
        while i < text.end && bytes[i] != b' ' {
            if !bytes[i].is_ascii_hexdigit() {
                return Err(bad());
            }
            i += 1;
        }
        fields.push(start..i);
    }
    if fields.len() < 4 {
        return Err(bad());
    }
    let value = |i: usize| {
        let field = std::str::from_utf8(&bytes[fields[i].clone()]).expect("hex digits");
        u64::from_str_radix(field, 16).map_err(|_| bad())
    };
    let (priming, length) = (value(1)?, value(3)?);
    value(2)?;
    let lower = bytes[text].iter().any(|b| b.is_ascii_lowercase());
    Ok(Smpb {
        at: node.range.start,
        priming,
        length,
        lower,
        fields,
        bytes,
    })
}

impl Smpb {
    /// The atom stating `priming`, `padding` and `length`, each field at its stored width.
    pub fn with(&self, priming: u64, padding: u64, length: u64) -> Result<Vec<u8>, TrimError> {
        let mut out = self.bytes.clone();
        for (i, value) in [(1, priming), (2, padding), (3, length)] {
            let field = self.fields[i].clone();
            let width = field.end - field.start;
            let text = match self.lower {
                true => format!("{value:0width$x}"),
                false => format!("{value:0width$X}"),
            };
            if text.len() > width {
                return Err(layout("an iTunSMPB field too narrow for the cut"));
            }
            out[field].copy_from_slice(text.as_bytes());
        }
        Ok(out)
    }
}

/// The gapless timing a track stores.
#[derive(Debug, Clone, Default, PartialEq, Eq)]
pub struct Timing {
    pub edits: Option<Edits>,
    pub smpb: Option<Smpb>,
}

impl Timing {
    pub fn is_stored(&self) -> bool {
        self.edits.is_some() || self.smpb.is_some()
    }

    /// The media samples a player presents of a track of `total` samples at `rate`, in a movie of
    /// timescale `movie`: all of them when no timing is stored.
    pub fn presented(&self, total: u64, rate: u32, movie: u32) -> Result<Range<u64>, TrimError> {
        let (start, length) = match (&self.edits, &self.smpb) {
            (Some(edits), _) => (edits.media_time, rescaled(edits.duration, movie, rate)),
            (None, Some(smpb)) => (smpb.priming, smpb.length),
            (None, None) => (0, total),
        };
        let end = start.saturating_add(length).min(total);
        match start < end {
            true => Ok(start..end),
            false => Err(layout("a gapless timing past the end of the track")),
        }
    }
}

fn be64(bytes: &[u8], at: usize) -> u64 {
    u64::from_be_bytes(bytes[at..at + 8].try_into().expect("eight bytes"))
}
