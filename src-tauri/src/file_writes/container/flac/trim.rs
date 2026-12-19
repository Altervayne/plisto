/*
 * The FLAC trim writer: a plan that keeps a run of whole frames and rewrites every block tied to
 * them. The cut snaps to the nearest frame boundary, so no frame is re-encoded. Kept frames are
 * copied as stored, except that a head cut renumbers them from 0: each header gets its new number
 * and CRC-8, and each frame its new CRC-16, while the subframes stay verbatim. STREAMINFO gets the
 * new sample count, frame sizes and the MD5 of the kept audio; the seek table points at the kept
 * frames; the cue sheet moves with the head cut, or the trim is refused when a track or index
 * falls in the removed part. A trim makes loudness values wrong, so ReplayGain comment entries are
 * removed. Bytes after the last frame, such as an ID3v1 tag, refuse the trim: a decoder cannot tell
 * where the last frame ends, so the cut could not be checked.
 */

// -- Library Imports --
use std::io::{Read, Seek, SeekFrom};
use std::ops::Range;

// -- Local Imports --
use super::cuesheet::shifted;
use super::frames::{crc16, parse_header, renumbered, walk_frames, MAX_HEADER_LEN};
use super::seektable::{rebuilt, OutFrame};
use super::streaminfo::{self, AudioMd5, StreamInfo};
use super::tags::{metadata, Out};
use super::{walk_flac, Body, FlacFile, STREAMINFO};
use crate::file_writes::container::pace::Pace;
use crate::file_writes::container::riff::trim::TrimError;
use crate::file_writes::container::vorbis::{Change, CommentEdit};
use crate::file_writes::container::{Expect, Layout, WritePlan};

/// The block types a trim rewrites besides STREAMINFO.
const SEEKTABLE: u8 = 3;
const CUESHEET: u8 = 5;

/// The length of an ID3v1 tag and its marker.
const ID3V1_LEN: u64 = 128;
const ID3V1: &[u8; 3] = b"TAG";

/// What a FLAC trim keeps and changes, read from the metadata and the first frame header.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct Preview {
    /// The samples kept, the asked range snapped to frame boundaries.
    pub kept: Range<u64>,
    pub sample_rate: u32,
    /// The cue sheet tracks the file holds; a head cut moves them all.
    pub markers: u32,
    /// Whether ReplayGain entries are removed.
    pub loudness_removed: bool,
}

/// A planned FLAC trim and the source walk it was planned against.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct TrimFlac {
    pub layout: Layout,
    pub plan: WritePlan,
    pub preview: Preview,
}

/// Reads what keeping `samples` of the FLAC file `reader` holds would do, without walking its
/// frames. A shape the metadata or the first frame shows is refused here; one deeper in the frames
/// is refused by the plan.
pub fn preview_trim<R: Read + Seek>(
    reader: &mut R,
    samples: Range<u64>,
    pace: &mut Pace,
) -> Result<Preview, TrimError> {
    prepare(reader, samples, pace).map(|prepared| prepared.preview)
}

/// Walks the FLAC file `reader` holds and plans keeping `samples` of it. Nothing is written; a file
/// the writer does not trim is refused here, before any temp exists.
pub fn plan_trim<R: Read + Seek>(
    reader: &mut R,
    samples: Range<u64>,
    pace: &mut Pace,
) -> Result<TrimFlac, TrimError> {
    let prepared = prepare(reader, samples, pace)?;
    let kept = prepared.preview.kept.clone();
    let block = u64::from(prepared.info.max_block);
    let frames = kept.start / block..kept.end.div_ceil(block);

    let mut md5 = AudioMd5::new(&prepared.streaminfo)?;
    let mut tail = Out::new();
    let mut out_frames = Vec::new();
    let mut walked = 0u64;
    let mut offset = 0u64;
    let (mut smallest, mut largest) = (u32::MAX, 0);
    walk_frames(
        reader,
        prepared.audio.clone(),
        prepared.info.max_block,
        pace,
        |frame, bytes| -> Result<(), TrimError> {
            walked += u64::from(frame.header.block_size);
            if !frames.contains(&frame.index) {
                return Ok(());
            }
            md5.feed(bytes)?;
            let number = frame.index - frames.start;
            let len = match number == frame.header.number {
                true => {
                    tail.copy(frame.range.clone());
                    bytes.len()
                }
                false => {
                    let header = renumbered(bytes, &frame.header, number);
                    let body = frame.header.len..bytes.len() - 2;
                    let crc = crc16(&header, &bytes[body.clone()]);
                    tail.payload(&header);
                    tail.copy(frame.range.start + body.start as u64..frame.range.end - 2);
                    tail.payload(&crc.to_be_bytes());
                    header.len() + body.len() + 2
                }
            };
            out_frames.push(OutFrame {
                sample: number * block,
                offset,
                samples: frame.header.block_size as u16,
            });
            offset += len as u64;
            let len = len as u32;
            (smallest, largest) = (smallest.min(len), largest.max(len));
            Ok(())
        },
    )?;
    if walked != prepared.info.total {
        let total = prepared.info.total;
        return Err(layout(format!(
            "the frames hold {walked} samples, streaminfo {total}"
        )));
    }

    let samples = kept.end - kept.start;
    let md5 = md5.finish();
    let mut bodies = vec![(
        0,
        streaminfo::rewritten(&prepared.streaminfo, samples, smallest..=largest, md5)?,
    )];
    for (i, block_at) in prepared.flac.blocks.iter().enumerate() {
        if block_at.kind == SEEKTABLE {
            if let Body::Unit(unit) = &block_at.body {
                let body = read(reader, unit.range.clone())?;
                bodies.push((i, rebuilt(&body, kept.start, block, &out_frames)?));
            }
        }
    }
    bodies.extend(prepared.cue);
    let (mut out, _) = metadata(&prepared.flac, &prepared.changes, &bodies)?;
    out.append(tail);
    Ok(TrimFlac {
        layout: prepared.flac.layout(),
        plan: out.finish(Expect::Trim {
            samples,
            md5: Some(md5),
        }),
        preview: prepared.preview,
    })
}

/// A trim read from the metadata: the walk, the stream's format, the frames, the rewritten cue
/// sheet by block index, and the comment changes.
struct Prepared {
    flac: FlacFile,
    streaminfo: Vec<u8>,
    info: StreamInfo,
    audio: Range<u64>,
    cue: Option<(usize, Vec<u8>)>,
    changes: Vec<Change>,
    preview: Preview,
}

fn prepare<R: Read + Seek>(
    reader: &mut R,
    samples: Range<u64>,
    pace: &mut Pace,
) -> Result<Prepared, TrimError> {
    let len = reader.seek(SeekFrom::End(0))?;
    let flac = walk_flac(reader, len, pace)?;
    let streaminfo = match flac.blocks.first() {
        Some(block) if block.kind == STREAMINFO => read(reader, block.body_range())?,
        _ => return Err(layout("no streaminfo")),
    };
    let info = streaminfo::parse(&streaminfo);
    if info.total == 0 || info.max_block == 0 {
        return Err(layout("streaminfo holds no sample count"));
    }

    let audio = flac.frames();
    if audio.end - audio.start > ID3V1_LEN
        && &read(reader, audio.end - ID3V1_LEN..audio.end - ID3V1_LEN + 3)?[..] == ID3V1
    {
        return Err(layout("an ID3v1 tag after the frames"));
    }
    let head = read(
        reader,
        audio.start..(audio.start + MAX_HEADER_LEN as u64).min(audio.end),
    )?;
    let header = parse_header(&head).ok_or_else(|| layout("no first frame header"))?;
    if header.variable {
        return Err(layout("a variable-blocksize stream"));
    }

    let kept = snap(samples, u64::from(info.max_block), info.total);
    if kept.start >= kept.end {
        return Err(layout("the cut keeps no audio"));
    }
    let mut cue = None;
    let mut markers = 0;
    for (i, block) in flac.blocks.iter().enumerate() {
        if let (CUESHEET, Body::Unit(unit)) = (block.kind, &block.body) {
            let sheet = shifted(&read(reader, unit.range.clone())?, kept.start, kept.end)?;
            markers += sheet.tracks;
            cue = Some((i, sheet.body));
        }
    }
    let changes = replaygain(&flac);
    Ok(Prepared {
        preview: Preview {
            kept,
            sample_rate: info.sample_rate,
            markers,
            loudness_removed: !changes.is_empty(),
        },
        flac,
        streaminfo,
        info,
        audio,
        cue,
        changes,
    })
}

/// The samples kept when `asked` is snapped to the nearest frame boundary at each end: a multiple
/// of `block`, or the stream's end at `total`.
pub fn snap(asked: Range<u64>, block: u64, total: u64) -> Range<u64> {
    let edge = |at: u64| {
        if at >= total {
            return total;
        }
        let down = at / block * block;
        let up = (down + block).min(total);
        match at - down <= up - at {
            true => down,
            false => up,
        }
    };
    edge(asked.start)..edge(asked.end)
}

// Removes every ReplayGain entry, whatever the case of its key. Each key's entries all go, so none
// that stays is renumbered.
fn replaygain(flac: &FlacFile) -> Vec<Change> {
    let Some(comment) = flac.comment() else {
        return Vec::new();
    };
    comment
        .entries
        .iter()
        .filter(|e| e.key.id.to_ascii_uppercase().starts_with(b"REPLAYGAIN_"))
        .map(|e| Change {
            key: e.key.id.clone(),
            occurrence: e.key.occurrence,
            edit: CommentEdit::Remove,
        })
        .collect()
}

fn layout(detail: impl Into<String>) -> TrimError {
    TrimError::Layout(detail.into())
}

fn read<R: Read + Seek>(reader: &mut R, range: Range<u64>) -> std::io::Result<Vec<u8>> {
    let mut buf = vec![0u8; (range.end - range.start) as usize];
    reader.seek(SeekFrom::Start(range.start))?;
    reader.read_exact(&mut buf)?;
    Ok(buf)
}

#[cfg(test)]
pub(crate) mod tests;
