/*
 * The sample table of the one audio track, read for a trim and rebuilt for the samples it keeps.
 * Every count and size is the file's, so each box is read only up to a fixed bound and checked
 * against the others: the sample counts of `stts`, `stsz` and `stsc` must agree, `stsc` must cover
 * exactly the chunks of the offset table, and every chunk must lie inside the media data, after
 * the one before it. A box that is short, overlong or disagrees refuses the trim. So do composition
 * offsets (`ctts`), compact sizes (`stz2`), sample groups other than AAC's `roll` group, and any
 * other box in the table: its per-sample data would go stale.
 */

// -- Library Imports --
use std::io::{Read, Seek};
use std::ops::Range;

// -- Local Imports --
use super::super::{read_at, Kind, Node, MAX_TABLE};
use crate::file_writes::container::pace::Pace;
use crate::file_writes::container::riff::trim::TrimError;

/// The sample group a trim keeps: AAC's pre-roll.
const ROLL: &[u8; 4] = b"roll";

/// A run of samples sharing one value: a duration in `stts`, a group index in `sbgp`.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub struct Run {
    pub count: u32,
    pub value: u32,
}

/// The sample sizes of `stsz`: one size for every sample, or one each.
#[derive(Debug, Clone, PartialEq, Eq)]
pub enum Sizes {
    Fixed(u32),
    Each(Vec<u32>),
}

impl Sizes {
    /// The bytes of the samples in `samples`.
    fn bytes(&self, samples: Range<u64>) -> u64 {
        match self {
            Sizes::Fixed(size) => (samples.end - samples.start) * u64::from(*size),
            Sizes::Each(sizes) => sizes[samples.start as usize..samples.end as usize]
                .iter()
                .map(|&n| u64::from(n))
                .sum(),
        }
    }
}

/// The `sbgp` runs of the `roll` group, with the fields before its entries as stored.
#[derive(Debug, Clone, PartialEq, Eq)]
struct Groups {
    head: Vec<u8>,
    runs: Vec<Run>,
}

/// The version and flags of each rebuilt box, as stored.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Default)]
struct Heads {
    stts: [u8; 4],
    stsc: [u8; 4],
    stsz: [u8; 4],
    stss: [u8; 4],
    chunks: [u8; 4],
}

/// A read and checked sample table.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct SampleTable {
    pub samples: u64,
    durations: Vec<Run>,
    sizes: Sizes,
    /// The samples of each chunk, in chunk order.
    chunk_samples: Vec<u32>,
    offsets: Vec<u64>,
    wide: bool,
    description: u32,
    /// The 1-based sync sample numbers, when the table lists them.
    sync: Option<Vec<u32>>,
    groups: Option<Groups>,
    heads: Heads,
}

/// What a cut keeps of the table.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct Cut {
    /// The rebuilt boxes, whole, by type: `stts`, `stsc`, `stsz`, and `stss` and `sbgp` when the
    /// source has them.
    pub boxes: Vec<([u8; 4], Vec<u8>)>,
    /// The source bytes of the kept samples of each kept chunk, in chunk order.
    pub chunks: Vec<Range<u64>>,
}

/// Reads the sample table `stbl` of a file whose chunk offsets are `offsets` and whose media data
/// is `media`.
pub fn read<R: Read + Seek>(
    reader: &mut R,
    stbl: &Node,
    offsets: &[u64],
    media: Range<u64>,
    pace: &mut Pace,
) -> Result<SampleTable, TrimError> {
    let mut found: Vec<[u8; 4]> = Vec::new();
    let mut table = Partial::default();
    for node in stbl.children() {
        let fourcc = node.fourcc;
        if found.contains(&fourcc) {
            return Err(layout(format!("two {} boxes", name(&fourcc))));
        }
        found.push(fourcc);
        match &fourcc {
            b"stsd" => {}
            b"stco" | b"co64" => {
                if found.contains(b"stco") && found.contains(b"co64") {
                    return Err(layout("both stco and co64"));
                }
                let Kind::Table { wide, first, count } = node.kind else {
                    return Err(layout("an unread chunk offset table"));
                };
                let mut head = [0u8; 4];
                read_at(reader, node.body().start, &mut head)?;
                if head[0] != 0 {
                    return Err(layout(
                        "a chunk offset table version the writer does not read",
                    ));
                }
                table.heads.chunks = head;
                table.chunks = Some((wide, offsets[first..first + count].to_vec()));
            }
            b"stts" => {
                let body = body(reader, node, 8, pace)?;
                table.heads.stts = head(&body);
                table.durations = Some(runs(&body[4..], "stts")?);
            }
            b"stsc" => {
                let body = body(reader, node, 8, pace)?;
                table.heads.stsc = head(&body);
                let list = entries(&body[4..], 12, "stsc")?;
                table.stsc = Some(list.map(|e| [0, 4, 8].map(|at| be32(e, at))).collect());
            }
            b"stsz" => {
                let body = body(reader, node, 12, pace)?;
                table.heads.stsz = head(&body);
                table.sizes = Some(sizes(&body)?);
            }
            b"stss" => {
                let body = body(reader, node, 8, pace)?;
                table.heads.stss = head(&body);
                let list = entries(&body[4..], 4, "stss")?;
                table.sync = Some(list.map(|e| be32(e, 0)).collect());
            }
            b"sgpd" => {
                let body = body(reader, node, 8, pace)?;
                if &body[4..8] != ROLL {
                    return Err(layout("a sample group other than roll"));
                }
            }
            b"sbgp" => {
                let body = body(reader, node, 8, pace)?;
                table.groups = Some(groups(&body)?);
            }
            b"ctts" => return Err(layout("a composition offset table")),
            b"stz2" => return Err(layout("compact sample sizes")),
            other => return Err(layout(format!("a {} box in the sample table", name(other)))),
        }
    }
    table.check(media)
}

/// The boxes of a sample table as they are read, before they are checked against each other.
#[derive(Default)]
struct Partial {
    durations: Option<Vec<Run>>,
    sizes: Option<(Sizes, u64)>,
    stsc: Option<Vec<[u32; 3]>>,
    chunks: Option<(bool, Vec<u64>)>,
    sync: Option<Vec<u32>>,
    groups: Option<Groups>,
    heads: Heads,
}

impl Partial {
    fn check(self, media: Range<u64>) -> Result<SampleTable, TrimError> {
        let missing = |what: &str| layout(format!("no {what} box"));
        let durations = self.durations.ok_or_else(|| missing("stts"))?;
        let (sizes, samples) = self.sizes.ok_or_else(|| missing("stsz"))?;
        let stsc = self.stsc.ok_or_else(|| missing("stsc"))?;
        let (wide, offsets) = self.chunks.ok_or_else(|| missing("stco"))?;
        if samples == 0 {
            return Err(layout("no samples"));
        }

        let mut timed = 0u64;
        for run in &durations {
            if run.value == 0 && run.count > 0 {
                return Err(layout("a sample of no duration"));
            }
            timed += u64::from(run.count);
        }
        if timed != samples {
            return Err(layout(format!(
                "stts times {timed} samples, stsz sizes {samples}"
            )));
        }
        durations
            .iter()
            .try_fold(0u64, |sum, r| {
                sum.checked_add(u64::from(r.count) * u64::from(r.value))
            })
            .ok_or_else(|| layout("the track's duration overflows"))?;

        let (chunk_samples, description) = chunk_samples(&stsc, offsets.len())?;
        let mut at = 0u64;
        let mut end = media.start;
        for (&n, &offset) in chunk_samples.iter().zip(&offsets) {
            let next = at + u64::from(n);
            if next > samples {
                return Err(layout("stsc places more samples than stsz sizes"));
            }
            let len = sizes.bytes(at..next);
            if offset < end || offset.saturating_add(len) > media.end {
                return Err(layout("a chunk overlaps another or the end of the media"));
            }
            end = offset + len;
            at = next;
        }
        if at != samples {
            return Err(layout(format!(
                "stsc places {at} samples, stsz sizes {samples}"
            )));
        }
        if let Some(sync) = &self.sync {
            let ordered = sync.windows(2).all(|w| w[0] < w[1]);
            if !ordered
                || sync.first() == Some(&0)
                || sync.last().is_some_and(|&n| u64::from(n) > samples)
            {
                return Err(layout("a sync sample list out of order or range"));
            }
        }
        if let Some(groups) = &self.groups {
            let grouped: u64 = groups.runs.iter().map(|r| u64::from(r.count)).sum();
            if grouped > samples {
                return Err(layout("sbgp groups more samples than the track holds"));
            }
        }
        Ok(SampleTable {
            samples,
            durations,
            sizes,
            chunk_samples,
            offsets,
            wide,
            description,
            sync: self.sync,
            groups: self.groups,
            heads: self.heads,
        })
    }
}

impl SampleTable {
    /// The track's length in media time.
    pub fn duration(&self) -> u64 {
        self.durations
            .iter()
            .map(|r| u64::from(r.count) * u64::from(r.value))
            .sum()
    }

    /// The sample boundary nearest the media time `at`, ties down, as its sample index and time;
    /// the end of the track for a time past it.
    pub fn boundary(&self, at: u64) -> (u64, u64) {
        let (mut index, mut time) = (0u64, 0u64);
        for run in &self.durations {
            let delta = u64::from(run.value);
            let span = u64::from(run.count) * delta;
            if at < time + span {
                let j = (at - time) / delta;
                let start = time + j * delta;
                return match at - start <= start + delta - at {
                    true => (index + j, start),
                    false => (index + j + 1, start + delta),
                };
            }
            index += u64::from(run.count);
            time += span;
        }
        (index, time)
    }

    /// The index of the sample that holds the media time `at`; the sample count for a time past
    /// the end of the track.
    pub fn index_at(&self, at: u64) -> u64 {
        let (mut index, mut time) = (0u64, 0u64);
        for run in &self.durations {
            let span = u64::from(run.count) * u64::from(run.value);
            if at < time + span {
                return index + (at - time) / u64::from(run.value);
            }
            index += u64::from(run.count);
            time += span;
        }
        index
    }

    /// The media time the sample `index` starts at; the end of the track past its last sample.
    pub fn time_of(&self, index: u64) -> u64 {
        let (mut left, mut time) = (index, 0u64);
        for run in &self.durations {
            let n = left.min(u64::from(run.count));
            time += n * u64::from(run.value);
            left -= n;
        }
        time
    }

    /// The table of the samples in `kept`, by index, and the source bytes they occupy.
    pub fn cut(&self, kept: Range<u64>) -> Result<Cut, TrimError> {
        if let Some(sync) = &self.sync {
            if sync.binary_search(&((kept.start + 1) as u32)).is_err() {
                return Err(layout(
                    "the cut starts on a sample that is not a sync sample",
                ));
            }
        }
        let mut counts: Vec<u32> = Vec::new();
        let mut chunks = Vec::new();
        let mut at = 0u64;
        for (&n, &offset) in self.chunk_samples.iter().zip(&self.offsets) {
            let next = at + u64::from(n);
            let (a, b) = (at.max(kept.start), next.min(kept.end));
            if a < b {
                let start = offset + self.sizes.bytes(at..a);
                chunks.push(start..start + self.sizes.bytes(a..b));
                counts.push((b - a) as u32);
            }
            at = next;
        }

        let n = kept.end - kept.start;
        let mut stts = (trimmed(&self.durations, &kept).len() as u32)
            .to_be_bytes()
            .to_vec();
        for run in trimmed(&self.durations, &kept) {
            stts.extend_from_slice(&run.count.to_be_bytes());
            stts.extend_from_slice(&run.value.to_be_bytes());
        }

        let mut stsc = Vec::new();
        let mut entries = 0u32;
        for (i, &count) in counts.iter().enumerate() {
            if i == 0 || counts[i - 1] != count {
                for v in [i as u32 + 1, count, self.description] {
                    stsc.extend_from_slice(&v.to_be_bytes());
                }
                entries += 1;
            }
        }
        let stsc = [&entries.to_be_bytes()[..], &stsc].concat();

        let mut stsz = Vec::new();
        match &self.sizes {
            Sizes::Fixed(size) => {
                stsz.extend_from_slice(&size.to_be_bytes());
                stsz.extend_from_slice(&(n as u32).to_be_bytes());
            }
            Sizes::Each(sizes) => {
                stsz.extend_from_slice(&0u32.to_be_bytes());
                stsz.extend_from_slice(&(n as u32).to_be_bytes());
                for size in &sizes[kept.start as usize..kept.end as usize] {
                    stsz.extend_from_slice(&size.to_be_bytes());
                }
            }
        }

        let mut boxes = vec![
            (*b"stts", full_box(b"stts", &self.heads.stts, &stts)?),
            (*b"stsc", full_box(b"stsc", &self.heads.stsc, &stsc)?),
            (*b"stsz", full_box(b"stsz", &self.heads.stsz, &stsz)?),
        ];
        if let Some(sync) = &self.sync {
            let kept_sync: Vec<u32> = sync
                .iter()
                .map(|&s| u64::from(s))
                .filter(|&s| s > kept.start && s <= kept.end)
                .map(|s| (s - kept.start) as u32)
                .collect();
            let mut body = (kept_sync.len() as u32).to_be_bytes().to_vec();
            for s in kept_sync {
                body.extend_from_slice(&s.to_be_bytes());
            }
            boxes.push((*b"stss", full_box(b"stss", &self.heads.stss, &body)?));
        }
        if let Some(groups) = &self.groups {
            let runs = trimmed(&groups.runs, &kept);
            let mut body = groups.head[4..].to_vec();
            body.extend_from_slice(&(runs.len() as u32).to_be_bytes());
            for run in runs {
                body.extend_from_slice(&run.count.to_be_bytes());
                body.extend_from_slice(&run.value.to_be_bytes());
            }
            let head: [u8; 4] = groups.head[..4].try_into().expect("four bytes");
            boxes.push((*b"sbgp", full_box(b"sbgp", &head, &body)?));
        }
        Ok(Cut { boxes, chunks })
    }

    /// The chunk offset table holding `offsets`, in the width the source used.
    pub fn chunk_table(&self, offsets: &[u64]) -> Result<Vec<u8>, TrimError> {
        let mut body = (offsets.len() as u32).to_be_bytes().to_vec();
        for &x in offsets {
            match self.wide {
                true => body.extend_from_slice(&x.to_be_bytes()),
                false => {
                    let short = u32::try_from(x)
                        .map_err(|_| layout("a chunk offset past the reach of stco"))?;
                    body.extend_from_slice(&short.to_be_bytes());
                }
            }
        }
        let fourcc = if self.wide { b"co64" } else { b"stco" };
        full_box(fourcc, &self.heads.chunks, &body)
    }
}

// The runs that cover the samples in `kept`, clipped to it.
fn trimmed(runs: &[Run], kept: &Range<u64>) -> Vec<Run> {
    let mut out = Vec::new();
    let mut at = 0u64;
    for run in runs {
        let next = at + u64::from(run.count);
        let (a, b) = (at.max(kept.start), next.min(kept.end));
        if a < b {
            out.push(Run {
                count: (b - a) as u32,
                value: run.value,
            });
        }
        at = next;
    }
    out
}

// The samples of each of `chunks` chunks from the `stsc` entries, and the one sample description
// they all name.
fn chunk_samples(stsc: &[[u32; 3]], chunks: usize) -> Result<(Vec<u32>, u32), TrimError> {
    if chunks == 0 {
        return Err(layout("no chunks"));
    }
    let Some(first) = stsc.first() else {
        return Err(layout("an empty stsc"));
    };
    if first[0] != 1 {
        return Err(layout("stsc does not start at the first chunk"));
    }
    let description = first[2];
    // The sample description table holds one entry, which the trim checked.
    if description != 1 {
        return Err(layout("stsc names a sample description stsd does not hold"));
    }
    let mut out = Vec::with_capacity(chunks);
    for (i, entry) in stsc.iter().enumerate() {
        let [from, per, index] = *entry;
        let from = from as usize;
        let to = match stsc.get(i + 1) {
            Some(next) => next[0] as usize,
            None => chunks + 1,
        };
        if per == 0 || index != description || from < 1 || to <= from || to > chunks + 1 {
            return Err(layout("an stsc entry out of order or range"));
        }
        if from != out.len() + 1 {
            return Err(layout("stsc skips a chunk"));
        }
        out.resize(to - 1, per);
    }
    Ok((out, description))
}

// The runs of an `stts` body after its version and flags.
fn runs(rest: &[u8], what: &str) -> Result<Vec<Run>, TrimError> {
    Ok(entries(rest, 8, what)?
        .map(|e| Run {
            count: be32(e, 0),
            value: be32(e, 4),
        })
        .collect())
}

// The sizes of an `stsz` body and its sample count.
fn sizes(body: &[u8]) -> Result<(Sizes, u64), TrimError> {
    let (size, count) = (be32(body, 4), be32(body, 8));
    let table = &body[12..];
    match size {
        0 => {
            if table.len() as u64 != u64::from(count) * 4 {
                return Err(layout("stsz entry count"));
            }
            let each = table
                .as_chunks::<4>()
                .0
                .iter()
                .map(|e| u32::from_be_bytes(*e))
                .collect();
            Ok((Sizes::Each(each), u64::from(count)))
        }
        n => match table.is_empty() {
            true => Ok((Sizes::Fixed(n), u64::from(count))),
            false => Err(layout("stsz entries after a fixed size")),
        },
    }
}

// The `sbgp` box of the `roll` group.
fn groups(body: &[u8]) -> Result<Groups, TrimError> {
    if &body[4..8] != ROLL {
        return Err(layout("a sample group other than roll"));
    }
    let start = match body[0] {
        0 => 8,
        1 => 12,
        _ => return Err(layout("an sbgp version the writer does not read")),
    };
    if body.len() < start + 4 {
        return Err(layout("sbgp size"));
    }
    let runs = runs(&body[start..], "sbgp")?;
    Ok(Groups {
        head: body[..start].to_vec(),
        runs,
    })
}

// The fixed-length entries after a 32-bit entry count, which must fill `rest` exactly.
fn entries<'a>(
    rest: &'a [u8],
    width: usize,
    what: &str,
) -> Result<std::slice::ChunksExact<'a, u8>, TrimError> {
    let count = u64::from(be32(rest, 0));
    if (rest.len() - 4) as u64 != count * width as u64 {
        return Err(layout(format!("{what} entry count")));
    }
    Ok(rest[4..].chunks_exact(width))
}

// The body of `node`, of version 0 unless it is an `sbgp`, at least `min` bytes and at most the
// table bound.
fn body<R: Read + Seek>(
    reader: &mut R,
    node: &Node,
    min: u64,
    pace: &mut Pace,
) -> Result<Vec<u8>, TrimError> {
    let range = node.body();
    let len = range.end - range.start;
    let what = name(&node.fourcc);
    if len < min {
        return Err(layout(format!("{what} size")));
    }
    if len > MAX_TABLE {
        return Err(layout(format!("{what} too large")));
    }
    let mut buf = vec![0u8; len as usize];
    read_at(reader, range.start, &mut buf)?;
    pace.advance(len).map_err(TrimError::Paused)?;
    if buf[0] != 0 && &node.fourcc != b"sbgp" && &node.fourcc != b"sgpd" {
        return Err(layout(format!("a {what} version the writer does not read")));
    }
    Ok(buf)
}

fn head(body: &[u8]) -> [u8; 4] {
    body[..4].try_into().expect("four bytes")
}

/// A full box of type `fourcc` with the version and flags `head` and `body`.
pub fn full_box(fourcc: &[u8; 4], head: &[u8; 4], body: &[u8]) -> Result<Vec<u8>, TrimError> {
    let size = u32::try_from(12 + body.len()).map_err(|_| layout("a table too large"))?;
    let mut out = size.to_be_bytes().to_vec();
    out.extend_from_slice(fourcc);
    out.extend_from_slice(head);
    out.extend_from_slice(body);
    Ok(out)
}

pub(super) fn be32(bytes: &[u8], at: usize) -> u32 {
    u32::from_be_bytes(bytes[at..at + 4].try_into().expect("four bytes"))
}

pub(super) fn name(fourcc: &[u8; 4]) -> String {
    String::from_utf8_lossy(fourcc).into_owned()
}

pub(super) fn layout(detail: impl Into<String>) -> TrimError {
    TrimError::Layout(detail.into())
}
