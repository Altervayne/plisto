/*
 * The MP3 trim writer: a plan that keeps a run of whole frames, copied as stored, and rewrites what
 * is tied to them. A stream whose LAME tag a decoder applies stays sample-exact and gapless: the cut
 * keeps the frames the first kept sample needs to decode right and moves the encoder delay and
 * padding so the decoder drops exactly the samples outside the asked range. Any other stream is cut
 * on the nearest frame boundaries. The info frame gets the new frame count, byte count and seek
 * table, and its LAME tag the new music length and CRCs, with its ReplayGain values cleared. ID3v2
 * frames tied to positions move with the head cut (see `time_frames`), and a signed content
 * credential is dropped. The bytes after the last frame, the APE tag and the ID3v1 tag are copied.
 * A VBRI header refuses the trim: its seek table is not rewritten.
 */

// -- Library Imports --
use std::io::{Read, Seek, SeekFrom};
use std::ops::Range;

// -- Local Imports --
use super::frames::{estimated_frames, frame_table, FrameTable, ESTIMATE_FRAMES};
use super::lame::{music_crc, music_length, rewritten, toc, Fields, Gapless, Stream};
use super::reported::reported_duration;
use super::reservoir::{head, DECODER_DELAY, MAX_DELAY};
use super::time_frames::{frame_changes, Cut, FrameChanges};
use super::{walk_mp3, InfoKind, Mp3File};
use crate::file_writes::container::flac::trim::snap;
use crate::file_writes::container::id3v2::credential::removals;
use crate::file_writes::container::id3v2::rebuild::{push, rebuild};
use crate::file_writes::container::pace::Pace;
use crate::file_writes::container::riff::trim::TrimError;
use crate::file_writes::container::{Edit, EditOp, Expect, Layout, Piece, WritePlan};
use crate::file_writes::verify::WalkError;

/// What an MP3 trim keeps and changes.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct Preview {
    /// The decoded samples kept: the asked range on a gapless stream, snapped to frame boundaries
    /// otherwise.
    pub kept: Range<u64>,
    pub sample_rate: u32,
    /// The chapters and timing events the file holds; a head cut moves them all.
    pub markers: u32,
    /// Whether ReplayGain frames or LAME ReplayGain values are removed.
    pub loudness_removed: bool,
}

/// A planned MP3 trim and the source walk it was planned against.
#[derive(Debug, Clone, PartialEq)]
pub struct TrimMp3 {
    pub layout: Layout,
    pub plan: WritePlan,
    pub preview: Preview,
    /// The duration the scan reads from the output.
    pub duration_secs: Option<f64>,
}

/// Reads what keeping `samples` of the MP3 file `reader` holds would do. The frames are walked, so
/// the confirm and the trim refuse the same files.
pub fn preview_trim<R: Read + Seek>(
    reader: &mut R,
    samples: Range<u64>,
    pace: &mut Pace,
) -> Result<Preview, TrimError> {
    prepare(reader, samples, pace).map(|prepared| prepared.preview)
}

/// Walks the MP3 file `reader` holds and plans keeping `samples` of it. Nothing is written; a file
/// the writer does not trim is refused here, before any temp exists.
pub fn plan_trim<R: Read + Seek>(
    reader: &mut R,
    samples: Range<u64>,
    pace: &mut Pace,
) -> Result<TrimMp3, TrimError> {
    let p = prepare(reader, samples, pace)?;
    let (mp3, table, frames) = (&p.mp3, &p.table, p.frames.clone());
    let kept_audio = table.frames[frames.start].at..table.frames[frames.end - 1].end();

    let mut pieces = Vec::new();
    let mut edits = Vec::new();
    let mut derived = Vec::new();
    match (&mp3.tag, p.tag_changes.changes.is_empty()) {
        (Some(tag), false) => {
            let rebuilt = rebuild(tag, &p.tag_changes.changes, 0)?;
            for piece in rebuilt.pieces {
                push(&mut pieces, piece);
            }
            edits.extend(rebuilt.edits);
            derived.extend(rebuilt.derived);
        }
        _ => push(&mut pieces, Piece::Copy(0..mp3.gap.start)),
    }
    push(&mut pieces, Piece::Copy(mp3.gap.clone()));

    if let (Some(info), Some(bytes)) = (&mp3.info, &p.info_bytes) {
        let fields = p.fields.as_ref().expect("an info frame has fields");
        let removed = table.bytes(0..frames.start) + table.bytes(frames.end..table.frames.len());
        let kept_frames = (frames.end - frames.start) as u32;
        let dropped = table.frames.len() as u32 - kept_frames;
        let lens: Vec<u32> = table.frames[frames.clone()].iter().map(|f| f.len).collect();
        let info_len = info.unit.range.end - info.unit.range.start;
        let byte_count = match fields.byte_count(bytes) {
            Some(n) => shrunk(n, removed, "byte count")?,
            None => (info_len + table.bytes(frames.clone())) as u32,
        };
        let stream = Stream {
            frames: fields
                .frame_count(bytes)
                .map_or(kept_frames, |n| n - dropped),
            bytes: byte_count,
            toc: toc(info_len, &lens, byte_count),
        };
        let gapless = match p.lame {
            Some(lame) => Some(Gapless {
                delay: lame.delay,
                padding: lame.padding,
                music_length: match music_length(bytes, fields) {
                    Some(n) => shrunk(n, removed, "music length")?,
                    None => 0,
                },
                music_crc: music_crc::<_, WalkError>(reader, kept_audio.clone(), pace)?,
            }),
            None => None,
        };
        let frame = rewritten(bytes, fields, &stream, gapless.as_ref());
        edits.push(Edit {
            key: info.unit.key.clone(),
            op: EditOp::Replace(blake3::hash(&frame)),
        });
        push(&mut pieces, Piece::Bytes(frame));
    }
    push(&mut pieces, Piece::Copy(kept_audio));
    push(&mut pieces, Piece::Copy(table.trailing.clone()));
    push(&mut pieces, Piece::Copy(mp3.audio.end..mp3.len));

    let duration_secs = reported_duration(reader, &pieces);
    Ok(TrimMp3 {
        layout: mp3.layout(),
        plan: WritePlan {
            pieces,
            edits,
            derived,
            expect: Expect::Trim {
                samples: p.decoded,
                md5: None,
            },
        },
        preview: p.preview,
        duration_secs,
    })
}

/// The delay and padding a gapless trim writes.
#[derive(Debug, Clone, Copy)]
struct Lame {
    delay: u64,
    padding: u64,
}

/// A trim read from the walk and the frame table: the frames kept, the info frame, the new LAME
/// delay and padding on a gapless stream, the samples the output decodes to, and the tag changes.
struct Prepared {
    mp3: Mp3File,
    table: FrameTable,
    frames: Range<usize>,
    info_bytes: Option<Vec<u8>>,
    fields: Option<Fields>,
    lame: Option<Lame>,
    decoded: u64,
    tag_changes: FrameChanges,
    preview: Preview,
}

fn prepare<R: Read + Seek>(
    reader: &mut R,
    samples: Range<u64>,
    pace: &mut Pace,
) -> Result<Prepared, TrimError> {
    let len = reader.seek(SeekFrom::End(0))?;
    let mp3 = walk_mp3(reader, len, pace)?;
    let (info_bytes, fields) = match &mp3.info {
        Some(info) if info.kind == InfoKind::Vbri => return Err(layout("a VBRI header")),
        Some(info) if info.header.protected => return Err(layout("a protected info frame")),
        Some(info) => {
            let bytes = read(reader, info.unit.range.clone())?;
            let start = info.unit.range.start;
            let tag_at = (info.tag_at - start) as usize;
            let encoder_at = info.encoder_at.map(|at| (at - start) as usize);
            let fields = Fields::read(&bytes, tag_at, encoder_at)
                .ok_or_else(|| layout("a short info frame"))?;
            (Some(bytes), Some(fields))
        }
        None => (None, None),
    };
    let table = frame_table(reader, mp3.audio.clone(), &mp3.first, pace)?;
    let count = table.frames.len() as u64;
    if count == 0 {
        return Err(layout("no audio frames"));
    }
    let spf = mp3.first.samples;
    let rate = mp3.first.sample_rate;
    let stated = match (&fields, &info_bytes) {
        (Some(fields), Some(bytes)) => fields.frame_count(bytes).map(u64::from),
        _ => None,
    };
    if let Some(n) = stated {
        // The count may or may not include the info frame itself.
        if n != count && n != count + 1 {
            return Err(layout(format!(
                "the info frame counts {n} frames, the stream holds {count}"
            )));
        }
    }
    let gapless = match (&fields, &info_bytes) {
        (Some(fields), Some(bytes)) => fields.gapless(bytes),
        _ => None,
    };

    let shape = Shape {
        spf,
        count,
        stated,
        len,
    };
    let CutFrames {
        frames,
        kept,
        decoded,
        lame,
    } = match gapless {
        Some((delay, padding)) => gapless_cut(&table, &shape, samples, delay, padding)?,
        None => snapped_cut(&mp3, &table, &shape, samples)?,
    };

    let cut = Cut {
        kept: kept.start * 1000 / u64::from(rate)..=(kept.end * 1000).div_ceil(u64::from(rate)),
        length: (kept.end - kept.start) * 1000 / u64::from(rate),
    };
    let mut tag_changes = match &mp3.tag {
        Some(tag) => frame_changes(reader, tag, &cut)?,
        None => FrameChanges::default(),
    };
    if let Some(tag) = &mp3.tag {
        tag_changes.changes.extend(removals(reader, tag)?);
    }
    let lame_loudness = match (&fields, &info_bytes) {
        (Some(fields), Some(bytes)) => fields.has_replaygain(bytes),
        _ => false,
    };
    let preview = Preview {
        kept,
        sample_rate: rate,
        markers: tag_changes.markers,
        loudness_removed: tag_changes.loudness_removed || lame_loudness,
    };
    Ok(Prepared {
        mp3,
        table,
        frames,
        info_bytes,
        fields,
        lame,
        decoded,
        tag_changes,
        preview,
    })
}

/// The frames of the stream a cut is planned on.
struct Shape {
    spf: u64,
    count: u64,
    /// The frame count the info frame states.
    stated: Option<u64>,
    /// The file length.
    len: u64,
}

/// The frames a cut keeps, the decoded samples they stand for, the samples the output decodes to,
/// and the LAME fields of a gapless cut.
struct CutFrames {
    frames: Range<usize>,
    kept: Range<u64>,
    decoded: u64,
    lame: Option<Lame>,
}

// A sample-exact cut of a stream decoded with `delay` and `padding`.
fn gapless_cut(
    table: &FrameTable,
    shape: &Shape,
    samples: Range<u64>,
    delay: u64,
    padding: u64,
) -> Result<CutFrames, TrimError> {
    let (spf, count) = (shape.spf, shape.count);
    let stated = shape
        .stated
        .ok_or_else(|| layout("a LAME tag without a frame count"))?;
    let total = (stated * spf)
        .saturating_sub(delay + padding)
        .min((count * spf).saturating_sub(delay + DECODER_DELAY));
    let start = samples.start;
    let end = samples.end.min(total);
    if start >= end {
        return Err(layout("the cut keeps no audio"));
    }
    let head = head(&table.frames, start, delay, spf)
        .map_err(|d| layout(format!("the cut needs an encoder delay of {d}")))?;
    let last = ((end + delay + DECODER_DELAY).div_ceil(spf) - 1).min(count - 1);
    let kept_frames = last + 1 - head.first as u64;
    let decodable = (kept_frames * spf).saturating_sub(head.delay + DECODER_DELAY);
    let end = end.min(start + decodable);
    // The padding is what the stated frames hold past the kept samples, whichever way the count
    // treats the info frame.
    let written = kept_frames + (stated - count);
    let padding = written * spf - head.delay - (end - start);
    if padding > MAX_DELAY {
        return Err(layout(format!(
            "the cut needs an encoder padding of {padding}"
        )));
    }
    Ok(CutFrames {
        frames: head.first..last as usize + 1,
        kept: start..end,
        decoded: end - start,
        lame: Some(Lame {
            delay: head.delay,
            padding,
        }),
    })
}

// A cut of a stream a decoder plays whole, snapped to the nearest frame boundaries. Without an info
// frame the decoder estimates the frame count, and the output decodes to that estimate.
fn snapped_cut(
    mp3: &Mp3File,
    table: &FrameTable,
    shape: &Shape,
    samples: Range<u64>,
) -> Result<CutFrames, TrimError> {
    let (spf, count) = (shape.spf, shape.count);
    let first_lens = |frames: Range<usize>| -> Vec<u32> {
        table.frames[frames]
            .iter()
            .take(ESTIMATE_FRAMES)
            .map(|f| f.len)
            .collect()
    };
    let total = match (&mp3.info, shape.stated) {
        (Some(_), Some(n)) => n.min(count) * spf,
        (Some(_), None) => count * spf,
        (None, _) => {
            let bytes = shape.len - table.frames[0].at;
            estimated_frames(&first_lens(0..count as usize), bytes).min(count) * spf
        }
    };
    let kept = snap(samples.start..samples.end.min(total), spf, total);
    let frames = (kept.start / spf) as usize..kept.end.div_ceil(spf) as usize;
    if frames.is_empty() {
        return Err(layout("the cut keeps no audio"));
    }
    let decoded = match mp3.info {
        Some(_) => kept.end - kept.start,
        None => {
            let bytes = table.bytes(frames.clone())
                + (table.trailing.end - table.trailing.start)
                + (shape.len - mp3.audio.end);
            let n = (frames.end - frames.start) as u64;
            estimated_frames(&first_lens(frames.clone()), bytes).min(n) * spf
        }
    };
    Ok(CutFrames {
        frames,
        kept,
        decoded,
        lame: None,
    })
}

// A stored count of bytes less the bytes the cut removes.
fn shrunk(stored: u32, removed: u64, what: &str) -> Result<u32, TrimError> {
    u64::from(stored)
        .checked_sub(removed)
        .map(|n| n as u32)
        .ok_or_else(|| layout(format!("the info frame's {what} is shorter than the cut")))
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
