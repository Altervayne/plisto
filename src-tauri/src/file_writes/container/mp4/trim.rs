/*
 * The M4A trim writer: a plan that keeps a run of whole samples of the one audio track and rewrites
 * the boxes tied to them, so no sample is re-encoded. An AAC track with gapless timing (see
 * `gapless`) is cut sample-exact: the samples around the asked range are kept, the one before its
 * start too so the decoder rebuilds it, and the timing presents exactly the asked range. Any other
 * track is cut on the nearest sample boundaries. The sample table is rebuilt for the kept samples
 * (see `stbl`), their bytes are copied into the `mdat` back to back, and the chunk offsets point at
 * where they land, whether `moov` sits before or after the media. `mdhd`, `tkhd` and `mvhd` get the
 * new length, Nero chapters move with the head cut (see `chapters`), and loudness tags and a signed
 * content credential are dropped. Any file but one with a single AAC or ALAC track refuses the
 * trim: a second audio track, a video track, or a QuickTime chapter track, whose text samples are
 * not cut.
 */

// -- Module Declarations --
pub mod chapters;
pub mod durations;
pub mod gapless;
pub mod mdat;
pub mod stbl;

// -- Library Imports --
use std::collections::{BTreeMap, BTreeSet};
use std::io::{Read, Seek, SeekFrom};
use std::ops::Range;

// -- Local Imports --
use super::tags::header as box_header;
use super::{read_at, walk_mp4, Form, Kind, Mp4File, Node};
use super::{BOX_HEADER_FIELD, CHUNK_TABLE_FIELD};
use crate::file_writes::container::id3v2::rebuild::push;
use crate::file_writes::container::pace::Pace;
use crate::file_writes::container::riff::trim::TrimError;
use crate::file_writes::container::{Derived, Edit, EditOp, Expect, Layout, Piece, WritePlan};
use durations::{rescaled, Header};
use gapless::{read_edits, read_smpb, Timing};
use mdat::Media;
use stbl::{be32, layout, SampleTable};

/// The AAC codec, whose priming and padding gapless timing hides.
const AAC: &[u8; 4] = b"mp4a";

/// The codecs a trim cuts.
const CODECS: [&[u8; 4]; 2] = [AAC, b"alac"];

/// What an M4A trim keeps.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct Preview {
    /// The samples kept, in the track's timescale: the asked range on an AAC track with gapless
    /// timing, snapped to sample boundaries otherwise.
    pub kept: Range<u64>,
    /// The track's timescale, which the writer requires to be its sample rate.
    pub sample_rate: u32,
    /// The Nero chapters that move with the head cut.
    pub chapters: u32,
    /// Whether iTunNORM or ReplayGain tags are removed.
    pub loudness_removed: bool,
}

/// A planned M4A trim and the source walk it was planned against.
#[derive(Debug, Clone, PartialEq)]
pub struct TrimM4a {
    pub layout: Layout,
    pub plan: WritePlan,
    pub preview: Preview,
    /// The duration the scan reads from the output.
    pub duration_secs: f64,
}

/// Reads what keeping `samples` of the M4A file `reader` holds would do. The sample table is read
/// and checked, so the confirm and the trim refuse the same files.
pub fn preview_trim<R: Read + Seek>(
    reader: &mut R,
    samples: Range<u64>,
    pace: &mut Pace,
) -> Result<Preview, TrimError> {
    prepare(reader, samples, pace).map(|prepared| prepared.preview)
}

/// Walks the M4A file `reader` holds and plans keeping `samples` of it. Nothing is written; a file
/// the writer does not trim is refused here, before any temp exists.
pub fn plan_trim<R: Read + Seek>(
    reader: &mut R,
    samples: Range<u64>,
    pace: &mut Pace,
) -> Result<TrimM4a, TrimError> {
    let p = prepare(reader, samples, pace)?;
    let cut = p.table.cut(p.samples.clone())?;
    let media = mdat::media(&cut.chunks);

    let kept = p.kept;
    let movie = p
        .presented
        .unwrap_or_else(|| rescaled(kept, p.preview.sample_rate, p.movie_scale));
    let mut replaced = p.units;
    for (header, duration) in [(&p.mdhd, kept), (&p.tkhd, movie), (&p.mvhd, movie)] {
        replaced.insert(header.at, header.with_duration(duration)?);
    }
    for (fourcc, bytes) in cut.boxes {
        let (_, at) = p
            .table_boxes
            .iter()
            .find(|(f, _)| *f == fourcc)
            .expect("a rebuilt box is in the source table");
        replaced.insert(*at, bytes);
    }
    // The chunk table's length depends only on its entry count, so a placeholder of zeros places
    // the media before the real offsets are known.
    let table_at = p.table_at;
    replaced.insert(
        table_at,
        p.table.chunk_table(&vec![0; media.offsets.len()])?,
    );

    let mut rewrite = Rewrite {
        mp4: &p.mp4,
        removed: p
            .mp4
            .credentials()
            .map(|n| n.range.start)
            .chain(p.loudness)
            .collect(),
        replaced,
        media,
    };
    let body_at = rewrite.media_body_at();
    let offsets: Vec<u64> = rewrite.media.offsets.iter().map(|x| body_at + x).collect();
    rewrite
        .replaced
        .insert(table_at, p.table.chunk_table(&offsets)?);

    let mut out = Out {
        pieces: Vec::new(),
        edits: Vec::new(),
        derived: Vec::new(),
        at: 0,
    };
    for node in &p.mp4.boxes {
        rewrite.emit(node, &mut out)?;
    }
    Ok(TrimM4a {
        layout: p.mp4.layout(),
        plan: WritePlan {
            pieces: out.pieces,
            edits: out.edits,
            derived: out.derived,
            expect: Expect::Trim {
                samples: kept,
                md5: None,
            },
        },
        duration_secs: kept as f64 / f64::from(p.preview.sample_rate),
        preview: p.preview,
    })
}

/// A trim read from the walk and the sample table: the samples kept by index, and the boxes the
/// plan rewrites, by their source start.
struct Prepared {
    mp4: Mp4File,
    table: SampleTable,
    samples: Range<u64>,
    /// The media samples the kept ones span.
    kept: u64,
    mvhd: Header,
    tkhd: Header,
    mdhd: Header,
    movie_scale: u32,
    /// The boxes of the sample table by type.
    table_boxes: Vec<([u8; 4], u64)>,
    /// The `stco` or `co64` box.
    table_at: u64,
    /// The units rewritten in place, with their new bytes: the edit list, iTunSMPB and chapters.
    units: BTreeMap<u64, Vec<u8>>,
    /// The loudness tags removed.
    loudness: Vec<u64>,
    /// The new edit's duration, in the movie's timescale, when the track has an edit list.
    presented: Option<u64>,
    preview: Preview,
}

fn prepare<R: Read + Seek>(
    reader: &mut R,
    samples: Range<u64>,
    pace: &mut Pace,
) -> Result<Prepared, TrimError> {
    let len = reader.seek(SeekFrom::End(0))?;
    let mp4 = walk_mp4(reader, len, pace)?;
    let moov = mp4.moov();
    let track = audio_track(reader, moov)?;
    let mdia = child(track, b"mdia")?;
    let stbl = child(child(mdia, b"minf")?, b"stbl")?;
    let table_node = stbl
        .children()
        .iter()
        .find(|n| matches!(n.kind, Kind::Table { .. }))
        .ok_or_else(|| layout("no chunk offset table"))?;
    let mdhd = durations::read(reader, child(mdia, b"mdhd")?)?;
    let tkhd = durations::read(reader, child(track, b"tkhd")?)?;
    let mvhd = durations::read(reader, child(moov, b"mvhd")?)?;
    let rate = mdhd.timescale()?;
    let movie_scale = mvhd.timescale()?;
    let codec = check_description(reader, child(stbl, b"stsd")?, rate)?;
    let media = one_media(&mp4)?;
    let table = stbl::read(reader, stbl, &mp4.chunk_offsets, media, pace)?;

    let [udta, _, ilst] = mp4.tag_path();
    let items: Vec<&Node> = ilst.iter().flat_map(|n| n.children()).collect();
    let timing = Timing {
        edits: track
            .child(b"edts")
            .map(|n| read_edits(reader, n))
            .transpose()?,
        smpb: match items.iter().find(|n| named(n, b":itunsmpb")) {
            Some(n) => Some(read_smpb(reader, n)?),
            None => None,
        },
    };
    let chapters = match udta.and_then(|n| n.child(b"chpl")) {
        Some(n) => Some(chapters::read(reader, n)?),
        None => None,
    };
    let loudness = items
        .iter()
        .filter(|n| named(n, b":itunnorm") || unit_id(n).windows(11).any(|w| w == b"replaygain_"))
        .map(|n| n.range.start)
        .collect::<Vec<_>>();

    let shown = timing.presented(table.duration(), rate, movie_scale)?;
    let exact = timing.is_stored() && codec == *AAC;
    let cut = plan_cut(&table, samples, shown.clone(), exact)?;
    let base = table.time_of(cut.samples.start);
    let kept = table.time_of(cut.samples.end) - base;
    let (on, length) = (
        cut.presented.start - base,
        cut.presented.end - cut.presented.start,
    );

    let mut units = BTreeMap::new();
    let presented = match &timing.edits {
        Some(edits) => {
            let duration = rescaled(length, rate, movie_scale);
            units.insert(edits.at, edits.with(on, duration)?);
            Some(duration)
        }
        None => None,
    };
    if let Some(smpb) = &timing.smpb {
        units.insert(smpb.at, smpb.with(on, kept - on - length, length)?);
    }
    let moved = match &chapters {
        Some(chapters) => {
            let shift = cut.presented.start - shown.start;
            let (bytes, n) = chapters.moved(shift, length, rate)?;
            units.insert(chapters.at, bytes);
            n
        }
        None => 0,
    };

    let table_boxes = stbl
        .children()
        .iter()
        .map(|n| (n.fourcc, n.range.start))
        .collect();
    let table_at = table_node.range.start;
    Ok(Prepared {
        table,
        samples: cut.samples,
        kept,
        mvhd,
        tkhd,
        mdhd,
        movie_scale,
        table_boxes,
        table_at,
        units,
        preview: Preview {
            kept: cut.kept,
            sample_rate: rate,
            chapters: moved,
            loudness_removed: !loudness.is_empty(),
        },
        loudness,
        presented,
        mp4,
    })
}

/// The samples a cut keeps.
struct Cut {
    /// The kept samples, by index.
    samples: Range<u64>,
    /// The range the confirm shows, in media time.
    kept: Range<u64>,
    /// The media time a player presents of the kept samples.
    presented: Range<u64>,
}

// The samples that keep `asked` of a track that presents `shown`. An exact cut keeps the samples
// around the presented range and the one before its start, which the decoder needs to rebuild it;
// an end the cut leaves alone keeps its samples as stored. Otherwise the cut snaps to the nearest
// sample boundaries.
fn plan_cut(
    table: &SampleTable,
    asked: Range<u64>,
    shown: Range<u64>,
    exact: bool,
) -> Result<Cut, TrimError> {
    let nothing = || layout("the cut keeps no audio");
    let (samples, kept) = match exact {
        true => {
            let asked = asked.start..asked.end.min(table.duration());
            let on = asked.start.max(shown.start)..asked.end.min(shown.end);
            if on.start >= on.end {
                return Err(nothing());
            }
            let first = match on.start == shown.start {
                true => 0,
                false => table.index_at(on.start).saturating_sub(1),
            };
            let last = match on.end == shown.end {
                true => table.samples,
                false => table.index_at(on.end - 1) + 1,
            };
            (first..last, asked)
        }
        false => {
            let (first, start) = table.boundary(asked.start);
            let (last, end) = table.boundary(asked.end);
            if first >= last {
                return Err(nothing());
            }
            (first..last, start..end)
        }
    };
    let presented = kept.start.max(shown.start)..kept.end.min(shown.end);
    if presented.start >= presented.end {
        return Err(nothing());
    }
    Ok(Cut {
        samples,
        kept,
        presented,
    })
}

// The first child of `parent` of type `fourcc`, which the trim needs.
fn child<'a>(parent: &'a Node, fourcc: &[u8; 4]) -> Result<&'a Node, TrimError> {
    parent
        .child(fourcc)
        .ok_or_else(|| layout(format!("no {} box", stbl::name(fourcc))))
}

// The one track of the movie, which must be an audio track.
fn audio_track<'a, R: Read + Seek>(reader: &mut R, moov: &'a Node) -> Result<&'a Node, TrimError> {
    let mut audio = None;
    for trak in moov.children().iter().filter(|n| &n.fourcc == b"trak") {
        match &handler(reader, trak)? {
            b"soun" if audio.is_none() => audio = Some(trak),
            b"soun" => return Err(layout("more than one audio track")),
            b"vide" => return Err(layout("a video track")),
            b"text" => return Err(layout("a QuickTime chapter track")),
            other => {
                return Err(layout(format!(
                    "a {} track beside the audio",
                    stbl::name(other)
                )))
            }
        }
    }
    audio.ok_or_else(|| layout("no audio track"))
}

// The handler type of a track, from its `mdia/hdlr` box.
fn handler<R: Read + Seek>(reader: &mut R, trak: &Node) -> Result<[u8; 4], TrimError> {
    let hdlr = trak
        .child(b"mdia")
        .and_then(|mdia| mdia.child(b"hdlr"))
        .filter(|hdlr| hdlr.len() >= hdlr.header + 12)
        .ok_or_else(|| layout("a track with no handler"))?;
    let mut kind = [0u8; 4];
    read_at(reader, hdlr.range.start + hdlr.header + 8, &mut kind)?;
    Ok(kind)
}

// The lowercased id of an `ilst` item: its fourcc, or a freeform item's mean and name.
fn unit_id(node: &Node) -> Vec<u8> {
    node.unit()
        .map(|unit| unit.key.id.to_ascii_lowercase())
        .unwrap_or_default()
}

// Whether the freeform `ilst` item `node` is named with `suffix`, lowercase.
fn named(node: &Node, suffix: &[u8]) -> bool {
    unit_id(node).ends_with(suffix)
}

// Checks the sample description: one entry, AAC or ALAC, at a sample rate equal to the track's
// timescale, and returns its codec. A rate past 16 bits does not fit the entry, which then holds 0
// or a truncated value.
fn check_description<R: Read + Seek>(
    reader: &mut R,
    stsd: &Node,
    timescale: u32,
) -> Result<[u8; 4], TrimError> {
    let body = stsd.body();
    if body.end - body.start < 44 {
        return Err(layout("stsd size"));
    }
    let mut head = [0u8; 44];
    read_at(reader, body.start, &mut head)?;
    if be32(&head, 4) != 1 {
        return Err(layout("more than one sample description"));
    }
    if !CODECS.iter().any(|c| head[12..16] == c[..]) {
        return Err(layout("a codec other than AAC or ALAC"));
    }
    let rate = be32(&head, 40) >> 16;
    if timescale <= 0xFFFF && rate != timescale {
        return Err(layout("a media timescale other than the sample rate"));
    }
    Ok(head[12..16].try_into().expect("four bytes"))
}

// The body of the one `mdat` box.
fn one_media(mp4: &Mp4File) -> Result<Range<u64>, TrimError> {
    let mut media = mp4.boxes.iter().filter(|n| n.kind == Kind::Media);
    match (media.next(), media.next()) {
        (Some(node), None) => Ok(node.body()),
        _ => Err(layout("more than one mdat box")),
    }
}

/// What the trim changes, with boxes named by their source start.
struct Rewrite<'a> {
    mp4: &'a Mp4File,
    removed: BTreeSet<u64>,
    /// Units and the chunk offset table, by their new bytes.
    replaced: BTreeMap<u64, Vec<u8>>,
    media: Media,
}

impl Rewrite<'_> {
    // The length of `node` in the output.
    fn len_of(&self, node: &Node) -> u64 {
        let start = node.range.start;
        if self.removed.contains(&start) {
            return 0;
        }
        if let Some(bytes) = self.replaced.get(&start) {
            return bytes.len() as u64;
        }
        match &node.kind {
            Kind::Container(children) => {
                node.header + children.iter().map(|c| self.len_of(c)).sum::<u64>()
            }
            Kind::Media => node.header + self.media.len,
            _ => node.len(),
        }
    }

    // Where the `mdat` body starts in the output.
    fn media_body_at(&self) -> u64 {
        let mut at = 0;
        for node in &self.mp4.boxes {
            if node.kind == Kind::Media {
                return at + node.header;
            }
            at += self.len_of(node);
        }
        unreachable!("a walked file has an mdat box")
    }

    fn emit(&self, node: &Node, out: &mut Out) -> Result<(), TrimError> {
        let start = node.range.start;
        if self.removed.contains(&start) {
            let unit = node.unit().expect("a removed box is a unit");
            out.edits.push(Edit {
                key: unit.key.clone(),
                op: EditOp::Remove,
            });
            return Ok(());
        }
        if let Some(bytes) = self.replaced.get(&start) {
            match &node.kind {
                Kind::Unit(unit) if blake3::hash(bytes) == unit.blake3 => {
                    out.piece(Piece::Copy(node.range.clone()));
                }
                Kind::Unit(unit) => {
                    out.edits.push(Edit {
                        key: unit.key.clone(),
                        op: EditOp::Replace(blake3::hash(bytes)),
                    });
                    out.piece(Piece::Bytes(bytes.clone()));
                }
                _ => out.derived(CHUNK_TABLE_FIELD, bytes),
            }
            return Ok(());
        }
        match &node.kind {
            Kind::Container(children) => {
                let len = self.len_of(node);
                match len == node.len() || node.form == Form::ToEnd {
                    true => out.piece(Piece::Copy(start..start + node.header)),
                    false => out.derived(BOX_HEADER_FIELD, &box_header(node, len)?),
                }
                for child in children {
                    self.emit(child, out)?;
                }
            }
            Kind::Media => {
                match mdat::header(node, self.media.len)? {
                    Some(header) => out.derived(BOX_HEADER_FIELD, &header),
                    None => out.piece(Piece::Copy(start..start + node.header)),
                }
                for copy in &self.media.copies {
                    out.piece(Piece::Copy(copy.clone()));
                }
            }
            _ => out.piece(Piece::Copy(node.range.clone())),
        }
        Ok(())
    }
}

/// A plan as it is built, and the output offset its next piece lands at.
struct Out {
    pieces: Vec<Piece>,
    edits: Vec<Edit>,
    derived: Vec<Derived>,
    at: u64,
}

impl Out {
    fn piece(&mut self, piece: Piece) {
        self.at += piece.output_len();
        push(&mut self.pieces, piece);
    }

    // Writes `bytes` as the derived `field`.
    fn derived(&mut self, field: &'static str, bytes: &[u8]) {
        let len = bytes.len() as u64;
        self.derived.push(Derived {
            field,
            range: self.at..self.at + len,
        });
        self.piece(Piece::Bytes(bytes.to_vec()));
    }
}

#[cfg(test)]
pub(crate) mod tests;
