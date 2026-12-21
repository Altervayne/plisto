use super::super::Mp4;
use super::*;
use crate::audio::stream::test_containers::{atom, m4a, M4a};
use crate::dto::{MovedKind, Segment, TrimMoved};
use crate::file_writes::container::emit::emit;
use crate::file_writes::container::mp4::CREDENTIAL_UUID;
use crate::file_writes::corpus::scenarios::{Ctx, Outcome};
use crate::file_writes::corpus::TempDir;
use crate::file_writes::fuzz::{mutate, Rng, MUTATIONS, SEED};
use crate::file_writes::trim_plan;
use crate::file_writes::verify::read_back::{Field, ReadBack};
use crate::file_writes::verify::{check_plan, verify, Source, Walk};
use crate::scan::{file_stats_checked, read_tags_detailed};
use crate::splice::Format;
use std::fs::{self, File};
use std::path::Path;
use std::sync::atomic::AtomicBool;

const NEVER: &dyn Fn() -> bool = &|| false;
const FRAMES: usize = 20;
/// The samples of each chunk: two runs in `stsc`.
const CHUNKS: [u32; 6] = [4, 4, 3, 3, 3, 3];
/// Junk the media holds before the first chunk and between chunks, which no sample references.
const GAP: usize = 3;
/// A silent AAC-LC frame of 1024 samples.
const AAC_SILENCE: [u8; 4] = [0x00, 0xC8, 0x00, 0x07];
/// The samples of an ALAC frame in the test files.
const ALAC_FRAME: u32 = 16;

// ---- Building files ----

#[derive(Clone, Copy, PartialEq, Eq)]
enum Codec {
    Aac,
    Alac,
}

impl Codec {
    fn delta(self) -> u32 {
        match self {
            Codec::Aac => 1024,
            Codec::Alac => ALAC_FRAME,
        }
    }
}

// A silent uncompressed ALAC frame of 16 mono 16-bit samples: a single channel element with the
// escape flag, the samples, then the end tag.
fn alac_silence() -> Vec<u8> {
    let mut frame = vec![0u8; 36];
    frame[2] = 0x02;
    frame[34] = 0x01;
    frame[35] = 0xC0;
    frame
}

#[derive(Clone)]
struct Spec {
    codec: Codec,
    moov_last: bool,
    wide: bool,
    /// One `stsz` size for every sample.
    fixed: bool,
    /// Samples of distinct bytes and sizes, which no decoder reads.
    distinct: bool,
    /// Boxes added to `stbl`, to `trak` and to `moov`.
    stbl: Vec<Vec<u8>>,
    trak: Vec<Vec<u8>>,
    moov: Vec<Vec<u8>>,
    /// The tag's items; None leaves out its `meta`.
    items: Option<Vec<Vec<u8>>>,
    /// Boxes added to `udta` before the tag.
    udta: Vec<Vec<u8>>,
    credential: bool,
}

impl Spec {
    fn new(codec: Codec) -> Self {
        Spec {
            codec,
            moov_last: false,
            wide: false,
            fixed: false,
            distinct: false,
            stbl: Vec::new(),
            trak: Vec::new(),
            moov: Vec::new(),
            items: None,
            udta: Vec::new(),
            credential: false,
        }
    }

    fn samples(&self) -> Vec<Vec<u8>> {
        (0..FRAMES)
            .map(|i| match (self.distinct, self.codec) {
                (true, _) => vec![i as u8 + 1; 4 + if self.fixed { 0 } else { i % 3 }],
                (false, Codec::Aac) => AAC_SILENCE.to_vec(),
                (false, Codec::Alac) => alac_silence(),
            })
            .collect()
    }

    fn total(&self) -> u64 {
        FRAMES as u64 * u64::from(self.codec.delta())
    }

    // The ftyp, mvhd and trak of the shared builder with the test's sample table.
    fn parts(&self) -> (Vec<u8>, Vec<u8>, Vec<u8>) {
        let samples = self.samples();
        let total = self.total() as u32;
        let delta = self.codec.delta();
        let wide = self.wide;
        let fixed = self.fixed;
        let patch = move |kind: &[u8; 4], payload: Vec<u8>| -> Vec<u8> {
            let mut payload = payload;
            match kind {
                b"stts" => full(&words(&[2, 10, delta, 10, delta])),
                b"stsc" => full(&words(&[2, 1, CHUNKS[0], 1, 3, CHUNKS[2], 1])),
                b"stsz" => match fixed {
                    true => full(&words(&[samples[0].len() as u32, FRAMES as u32])),
                    false => {
                        let mut v = vec![0, FRAMES as u32];
                        v.extend(samples.iter().map(|s| s.len() as u32));
                        full(&words(&v))
                    }
                },
                b"stco" | b"co64" => table(wide, &[0; CHUNKS.len()]),
                b"mvhd" | b"mdhd" => {
                    payload[16..20].copy_from_slice(&total.to_be_bytes());
                    payload
                }
                b"tkhd" => {
                    payload[20..24].copy_from_slice(&total.to_be_bytes());
                    payload
                }
                _ => payload,
            }
        };
        let spec = M4a {
            frames: FRAMES,
            moov_last: true,
            co64: self.wide,
            alac_frame: (self.codec == Codec::Alac).then_some(ALAC_FRAME),
            ..M4a::default()
        };
        let built = m4a(&spec, &patch);
        let top = children(&built);
        let pick = |boxes: &[Vec<u8>], kind: &[u8; 4]| {
            boxes.iter().find(|b| &b[4..8] == kind).unwrap().clone()
        };
        let moov = pick(&top, b"moov");
        let inner = children(&moov[8..]);
        (
            pick(&top, b"ftyp"),
            pick(&inner, b"mvhd"),
            pick(&inner, b"trak"),
        )
    }

    // The media body and the offset of each chunk in it.
    fn media(&self) -> (Vec<u8>, Vec<u64>) {
        let samples = self.samples();
        let mut body = vec![0xEE; GAP];
        let mut offsets = Vec::new();
        let mut at = 0;
        for &n in &CHUNKS {
            offsets.push(body.len() as u64);
            for sample in &samples[at..at + n as usize] {
                body.extend_from_slice(sample);
            }
            body.extend_from_slice(&[0xEE; GAP]);
            at += n as usize;
        }
        (body, offsets)
    }

    fn bytes(&self) -> Vec<u8> {
        let (ftyp, mvhd, trak) = self.parts();
        let extra_stbl = self.stbl.clone();
        let mut trak = edit_box(&trak, &[b"mdia", b"minf", b"stbl"], &|mut boxes| {
            boxes.extend(extra_stbl.clone());
            boxes
        });
        trak = edit_box(&trak, &[], &|mut boxes| {
            boxes.extend(self.trak.clone());
            boxes
        });
        let (body, offsets) = self.media();
        let mdat = atom(b"mdat", &body);
        let mut head = ftyp;
        if self.credential {
            let mut uuid = CREDENTIAL_UUID.to_vec();
            uuid.extend_from_slice(b"jumbc2pa manifest store");
            head.extend(atom(b"uuid", &uuid));
        }
        let moov = |offsets: &[u64]| {
            let table = table(self.wide, offsets);
            let fourcc = if self.wide { b"co64" } else { b"stco" };
            let trak = edit_box(&trak, &[b"mdia", b"minf", b"stbl"], &|boxes| {
                boxes
                    .into_iter()
                    .map(|b| match &b[4..8] == fourcc {
                        true => atom(fourcc, &table),
                        false => b,
                    })
                    .collect()
            });
            let mut inner = [mvhd.clone(), trak].concat();
            inner.extend(self.moov.concat());
            let mut udta = self.udta.concat();
            if let Some(items) = &self.items {
                let hdlr = atom(
                    b"hdlr",
                    b"\x00\x00\x00\x00\x00\x00\x00\x00mdirappl\x00\x00\x00\x00\x00\x00\x00\x00\x00",
                );
                let meta = [full(&[]), hdlr, atom(b"ilst", &items.concat())].concat();
                udta.extend(atom(b"meta", &meta));
            }
            if !udta.is_empty() {
                inner.extend(atom(b"udta", &udta));
            }
            atom(b"moov", &inner)
        };
        let moov_len = moov(&offsets).len() as u64;
        let body_at = head.len() as u64 + 8 + if self.moov_last { 0 } else { moov_len };
        let at: Vec<u64> = offsets.iter().map(|x| body_at + x).collect();
        let mut out = head;
        match self.moov_last {
            true => {
                out.extend(mdat);
                out.extend(moov(&at));
            }
            false => {
                out.extend(moov(&at));
                out.extend(mdat);
            }
        }
        out
    }
}

fn words(values: &[u32]) -> Vec<u8> {
    values.iter().flat_map(|v| v.to_be_bytes()).collect()
}

fn full(rest: &[u8]) -> Vec<u8> {
    [&[0u8; 4][..], rest].concat()
}

fn table(wide: bool, offsets: &[u64]) -> Vec<u8> {
    let mut body = full(&(offsets.len() as u32).to_be_bytes());
    for &x in offsets {
        match wide {
            true => body.extend_from_slice(&x.to_be_bytes()),
            false => body.extend_from_slice(&(x as u32).to_be_bytes()),
        }
    }
    body
}

// The boxes that tile `bytes`.
fn children(bytes: &[u8]) -> Vec<Vec<u8>> {
    let mut out = Vec::new();
    let mut at = 0;
    while at + 8 <= bytes.len() {
        let size = u32::from_be_bytes(bytes[at..at + 4].try_into().unwrap()) as usize;
        out.push(bytes[at..at + size].to_vec());
        at += size;
    }
    out
}

// The box `bytes` with `edit` applied to the children of the box `path` leads to below it.
fn edit_box(
    bytes: &[u8],
    path: &[&[u8; 4]],
    edit: &dyn Fn(Vec<Vec<u8>>) -> Vec<Vec<u8>>,
) -> Vec<u8> {
    let kind: [u8; 4] = bytes[4..8].try_into().unwrap();
    let boxes = children(&bytes[8..]);
    let boxes = match path.split_first() {
        None => edit(boxes),
        Some((next, rest)) => boxes
            .into_iter()
            .map(|b| match b[4..8] == next[..] {
                true => edit_box(&b, rest, edit),
                false => b,
            })
            .collect(),
    };
    atom(&kind, &boxes.concat())
}

// A second track of handler `handler`: a copy of the audio track with its handler replaced and no
// chunks.
fn track_of(codec: Codec, handler: &[u8; 4]) -> Vec<u8> {
    let (_, _, trak) = Spec::new(codec).parts();
    let trak = edit_box(&trak, &[b"mdia", b"minf", b"stbl"], &|boxes| {
        boxes
            .into_iter()
            .map(|b| match &b[4..8] == b"stco" {
                true => atom(b"stco", &table(false, &[])),
                false => b,
            })
            .collect()
    });
    edit_box(&trak, &[b"mdia"], &|boxes| {
        boxes
            .into_iter()
            .map(|b| match &b[4..8] == b"hdlr" {
                true => {
                    let mut b = b;
                    b[16..20].copy_from_slice(handler);
                    b
                }
                false => b,
            })
            .collect()
    })
}

fn freeform(name: &str) -> Vec<u8> {
    let body = [
        atom(b"mean", &full(b"com.apple.iTunes")),
        atom(b"name", &full(name.as_bytes())),
        atom(b"data", &[0, 0, 0, 1, 0, 0, 0, 0, b'x']),
    ]
    .concat();
    atom(b"----", &body)
}

fn sample_group(kind: &[u8; 4], runs: &[(u32, u32)]) -> Vec<u8> {
    let mut body = full(kind);
    body.extend_from_slice(&(runs.len() as u32).to_be_bytes());
    for &(count, index) in runs {
        body.extend(words(&[count, index]));
    }
    atom(b"sbgp", &body)
}

fn group_description(kind: &[u8; 4]) -> Vec<u8> {
    let mut body = vec![1, 0, 0, 0];
    body.extend_from_slice(kind);
    body.extend(words(&[2, 1]));
    body.extend_from_slice(&[0xFF, 0xFF]);
    atom(b"sgpd", &body)
}

// ---- Reading a written file back, without the writer's code ----

/// The sample table of the first track of `bytes`.
struct Read {
    durations: Vec<(u32, u32)>,
    sizes: Vec<u32>,
    chunk_samples: Vec<u32>,
    offsets: Vec<u64>,
    sync: Option<Vec<u32>>,
    groups: Option<Vec<(u32, u32)>>,
}

fn find(bytes: &[u8], path: &[&[u8; 4]]) -> Option<Vec<u8>> {
    let (first, rest) = path.split_first()?;
    let found = children(bytes).into_iter().find(|b| b[4..8] == first[..])?;
    match rest.is_empty() {
        true => Some(found),
        false => find(&found[8..], rest),
    }
}

fn be(bytes: &[u8], at: usize) -> u32 {
    u32::from_be_bytes(bytes[at..at + 4].try_into().unwrap())
}

fn pairs(body: &[u8], at: usize) -> Vec<(u32, u32)> {
    let n = be(body, at) as usize;
    (0..n)
        .map(|i| (be(body, at + 4 + i * 8), be(body, at + 8 + i * 8)))
        .collect()
}

fn read_table(bytes: &[u8]) -> Read {
    let stbl = [b"moov", b"trak", b"mdia", b"minf", b"stbl"];
    let leaf = |kind: &[u8; 4]| {
        let mut path = stbl.to_vec();
        path.push(kind);
        find(bytes, &path).map(|b| b[8..].to_vec())
    };
    let stsz = leaf(b"stsz").unwrap();
    let count = be(&stsz, 8) as usize;
    let sizes = match be(&stsz, 4) {
        0 => (0..count).map(|i| be(&stsz, 12 + i * 4)).collect(),
        n => vec![n; count],
    };
    let stsc = leaf(b"stsc").unwrap();
    let (offsets, wide) = match leaf(b"stco") {
        Some(t) => (t, false),
        None => (leaf(b"co64").unwrap(), true),
    };
    let chunks = be(&offsets, 4) as usize;
    let offsets = (0..chunks)
        .map(|i| match wide {
            true => u64::from_be_bytes(offsets[8 + i * 8..16 + i * 8].try_into().unwrap()),
            false => u64::from(be(&offsets, 8 + i * 4)),
        })
        .collect();
    let entries = be(&stsc, 4) as usize;
    let firsts: Vec<(u32, u32)> = (0..entries)
        .map(|i| (be(&stsc, 8 + i * 12), be(&stsc, 12 + i * 12)))
        .collect();
    let chunk_samples = (1..=chunks as u32)
        .map(|c| firsts.iter().rev().find(|(f, _)| *f <= c).unwrap().1)
        .collect();
    let sync = leaf(b"stss").map(|b| {
        let n = be(&b, 4) as usize;
        (0..n).map(|i| be(&b, 8 + i * 4)).collect()
    });
    let groups = leaf(b"sbgp").map(|b| pairs(&b, 8));
    Read {
        durations: pairs(&leaf(b"stts").unwrap(), 4),
        sizes,
        chunk_samples,
        offsets,
        sync,
        groups,
    }
}

// The bytes of every sample of `bytes`, through its own tables.
fn samples_of(bytes: &[u8]) -> Vec<Vec<u8>> {
    let read = read_table(bytes);
    let mut out = Vec::new();
    let mut sample = 0;
    for (&n, &offset) in read.chunk_samples.iter().zip(&read.offsets) {
        let mut at = offset as usize;
        for _ in 0..n {
            let len = read.sizes[sample] as usize;
            out.push(bytes[at..at + len].to_vec());
            at += len;
            sample += 1;
        }
    }
    assert_eq!(sample, read.sizes.len(), "the chunks hold every sample");
    out
}

// The duration field of the header box at `path`.
fn duration_of(bytes: &[u8], path: &[&[u8; 4]]) -> u32 {
    let b = find(bytes, path).unwrap();
    match &b[4..8] {
        b"tkhd" => be(&b, 28),
        _ => be(&b, 24),
    }
}

// ---- Running a trim ----

fn paced<T>(work: impl FnOnce(&mut Pace) -> T) -> T {
    let flag = AtomicBool::new(false);
    let mut pace = Pace::new(&flag, NEVER);
    work(&mut pace)
}

fn plan_bytes(bytes: &[u8], samples: Range<u64>) -> Result<TrimM4a, TrimError> {
    let mut cursor = std::io::Cursor::new(bytes);
    paced(|pace| plan_trim(&mut cursor, samples, pace))
}

fn layout_detail(result: Result<TrimM4a, TrimError>) -> String {
    match result {
        Err(TrimError::Layout(d)) => d,
        other => panic!("expected a layout refusal, got {other:?}"),
    }
}

struct Rig {
    dir: TempDir,
    source: std::path::PathBuf,
    bytes: Vec<u8>,
}

impl Rig {
    fn new(spec: &Spec) -> Self {
        let dir = TempDir::new("m4a_trim");
        let source = dir.path.join("song.m4a");
        let bytes = spec.bytes();
        fs::write(&source, &bytes).unwrap();
        Rig { dir, source, bytes }
    }

    // Plans and writes the trim, checks the plan, and walks the temp.
    fn write(&self, samples: Range<u64>) -> (TrimM4a, Vec<u8>) {
        let planned = plan_bytes(&self.bytes, samples).unwrap();
        check_plan(&planned.layout, &planned.plan).unwrap();
        let temp = self.dir.path.join("temp.m4a");
        let _ = fs::remove_file(&temp);
        paced(|pace| emit(&self.source, &planned.layout, &planned.plan, &temp, pace)).unwrap();
        let mut file = File::open(&temp).unwrap();
        paced(|pace| Mp4.walk(&mut file, pace)).unwrap();
        (planned, fs::read(&temp).unwrap())
    }

    // Plans, writes and runs the whole verifier on the trim, the decode included.
    fn trim(&self, samples: Range<u64>) -> (TrimM4a, Vec<u8>) {
        let temp = self.dir.path.join("verified.m4a");
        let planned = trim_verified(&self.source, samples, &temp).unwrap();
        (planned, fs::read(&temp).unwrap())
    }
}

/// Plans keeping `samples` of the M4A at `source`, writes the temp at `temp` and runs the whole
/// verifier, with the duration read back as the trim leaves it.
fn trim_verified(source: &Path, samples: Range<u64>, temp: &Path) -> Result<TrimM4a, String> {
    let mut file = File::open(source).map_err(|e| e.to_string())?;
    let planned =
        paced(|pace| plan_trim(&mut file, samples, pace)).map_err(|e| format!("plan: {e}"))?;
    let _ = fs::remove_file(temp);
    let flag = AtomicBool::new(false);
    let mut pace = Pace::new(&flag, NEVER);
    let emitted = emit(source, &planned.layout, &planned.plan, temp, &mut pace)
        .map_err(|e| format!("emit: {e}"))?;
    let (pre_size, pre_mtime) = file_stats_checked(source).map_err(|e| e.to_string())?;
    let from = Source {
        path: source,
        layout: &planned.layout,
        pre_size,
        pre_mtime,
    };
    let before = read_tags_detailed(source).0;
    let mut intended = before.clone();
    intended.duration_secs = Some(planned.duration_secs);
    let mut named = vec![Field::Duration];
    if planned.preview.loudness_removed {
        named.push(Field::ReplayGain);
        intended.rg_track_gain = None;
        intended.rg_track_peak = None;
        intended.rg_album_gain = None;
        intended.rg_album_peak = None;
    }
    let expect = ReadBack {
        before,
        named,
        intended,
    };
    verify(
        &from,
        &planned.plan,
        &emitted,
        temp,
        &expect,
        &Mp4,
        &mut pace,
    )
    .map_err(|e| format!("verify: {e}"))?;
    Ok(planned)
}

// ---- Cuts that decode ----

#[test]
fn an_aac_head_and_tail_cut_decodes_to_the_kept_samples_in_both_layouts() {
    for (moov_last, wide) in [(false, false), (true, false), (false, true), (true, true)] {
        let spec = Spec {
            moov_last,
            wide,
            ..Spec::new(Codec::Aac)
        };
        let rig = Rig::new(&spec);
        // 3000 snaps up to the start of sample 3, 15000 up to the end of sample 14.
        let (planned, bytes) = rig.trim(3000..15000);
        assert_eq!(planned.preview.kept, 3072..15360);
        assert_eq!(planned.preview.sample_rate, 44_100);
        assert_eq!(
            planned.plan.expect,
            Expect::Trim {
                samples: 12 * 1024,
                md5: None
            }
        );
        let read = read_table(&bytes);
        assert_eq!(read.durations, vec![(7, 1024), (5, 1024)]);
        assert_eq!(read.sizes.len(), 12);
        assert_eq!(read.chunk_samples, vec![1, 4, 3, 3, 1]);
        let mdhd = [b"moov", b"trak", b"mdia", b"mdhd"];
        assert_eq!(duration_of(&bytes, &mdhd), 12 * 1024);
        assert_eq!(duration_of(&bytes, &[b"moov", b"trak", b"tkhd"]), 12 * 1024);
        assert_eq!(duration_of(&bytes, &[b"moov", b"mvhd"]), 12 * 1024);
    }
}

#[test]
fn an_alac_head_and_tail_cut_decodes_to_the_kept_samples_in_both_layouts() {
    for moov_last in [false, true] {
        let spec = Spec {
            moov_last,
            ..Spec::new(Codec::Alac)
        };
        let rig = Rig::new(&spec);
        // 40 is halfway into sample 2 and snaps down to its start; 250 snaps up to 256.
        let (planned, bytes) = rig.trim(40..250);
        assert_eq!(planned.preview.kept, 32..256);
        assert_eq!(
            planned.plan.expect,
            Expect::Trim {
                samples: 224,
                md5: None
            }
        );
        assert_eq!(samples_of(&bytes).len(), 14);
    }
}

#[test]
fn a_head_cut_and_a_tail_cut_each_keep_the_other_end() {
    let rig = Rig::new(&Spec::new(Codec::Aac));
    let (head, bytes) = rig.trim(5 * 1024..20 * 1024);
    assert_eq!(head.preview.kept, 5 * 1024..20 * 1024);
    assert_eq!(read_table(&bytes).chunk_samples, vec![3, 3, 3, 3, 3]);
    let (tail, bytes) = rig.trim(0..9 * 1024);
    assert_eq!(tail.preview.kept, 0..9 * 1024);
    assert_eq!(read_table(&bytes).chunk_samples, vec![4, 4, 1]);
}

#[test]
fn a_fixed_sample_size_stays_fixed() {
    let spec = Spec {
        fixed: true,
        ..Spec::new(Codec::Aac)
    };
    let rig = Rig::new(&spec);
    let (_, bytes) = rig.trim(2048..10240);
    let stsz = find(
        &bytes,
        &[b"moov", b"trak", b"mdia", b"minf", b"stbl", b"stsz"],
    )
    .unwrap();
    assert_eq!(stsz.len(), 20);
    assert_eq!((be(&stsz, 12), be(&stsz, 16)), (4, 8));
}

#[test]
fn a_content_credential_is_removed() {
    let spec = Spec {
        credential: true,
        ..Spec::new(Codec::Aac)
    };
    let rig = Rig::new(&spec);
    let (planned, bytes) = rig.trim(1024..8192);
    assert!(planned
        .plan
        .edits
        .iter()
        .any(|e| e.op == EditOp::Remove && e.key.id.starts_with(b"uuid")));
    assert!(find(&bytes, &[b"uuid"]).is_none());
}

// ---- Offsets ----

#[test]
fn every_chunk_offset_points_at_the_moved_samples_in_both_layouts() {
    for (moov_last, wide, fixed) in [
        (false, false, false),
        (true, false, false),
        (false, true, true),
        (true, true, false),
    ] {
        let spec = Spec {
            moov_last,
            wide,
            fixed,
            distinct: true,
            ..Spec::new(Codec::Aac)
        };
        let rig = Rig::new(&spec);
        let source = spec.samples();
        for (cut, kept) in [
            (2048..18432, 2..18),
            (0..10240, 0..10),
            (9216..20480, 9..20),
            (0..20480, 0..20),
        ] {
            let (planned, bytes) = rig.write(cut);
            assert_eq!(planned.preview.kept, kept.start * 1024..kept.end * 1024);
            assert_eq!(
                samples_of(&bytes),
                source[kept.start as usize..kept.end as usize]
            );
            let read = read_table(&bytes);
            let mdat = children(&bytes)
                .iter()
                .scan(0usize, |at, b| {
                    let start = *at;
                    *at += b.len();
                    Some((start, b.clone()))
                })
                .find(|(_, b)| &b[4..8] == b"mdat")
                .unwrap();
            // The kept chunks sit back to back from the start of the new media body.
            assert_eq!(read.offsets[0], mdat.0 as u64 + 8);
            assert_eq!(mdat.1.len() - 8, samples_of(&bytes).concat().len());
        }
    }
}

// ---- Sync samples and sample groups ----

#[test]
fn sync_samples_are_renumbered_and_a_cut_must_start_on_one() {
    let every: Vec<u32> = (1..=FRAMES as u32).collect();
    let spec = Spec {
        stbl: vec![atom(
            b"stss",
            &full(
                &[&[FRAMES as u32][..], &every]
                    .concat()
                    .iter()
                    .flat_map(|v| v.to_be_bytes())
                    .collect::<Vec<_>>(),
            ),
        )],
        ..Spec::new(Codec::Aac)
    };
    let rig = Rig::new(&spec);
    let (_, bytes) = rig.trim(4096..8192);
    assert_eq!(read_table(&bytes).sync, Some(vec![1, 2, 3, 4]));

    let spec = Spec {
        stbl: vec![atom(b"stss", &full(&words(&[2, 1, 11])))],
        ..Spec::new(Codec::Aac)
    };
    let source = spec.bytes();
    let (planned, _) = Rig::new(&spec).write(10240..20480);
    assert_eq!(planned.preview.kept, 10240..20480);
    let detail = layout_detail(plan_bytes(&source, 4096..20480));
    assert!(detail.contains("not a sync sample"), "{detail}");
}

#[test]
fn the_aac_roll_group_is_kept_and_its_runs_are_cut() {
    let spec = Spec {
        stbl: vec![
            group_description(b"roll"),
            sample_group(b"roll", &[(5, 1), (15, 0)]),
        ],
        ..Spec::new(Codec::Aac)
    };
    let rig = Rig::new(&spec);
    let (_, bytes) = rig.trim(3072..15360);
    assert_eq!(read_table(&bytes).groups, Some(vec![(2, 1), (10, 0)]));
    let sgpd = find(
        &bytes,
        &[b"moov", b"trak", b"mdia", b"minf", b"stbl", b"sgpd"],
    );
    assert_eq!(sgpd, Some(group_description(b"roll")));
}

// ---- Gapless timing, chapters and loudness tags ----

fn freeform_text(name: &str, text: &str) -> Vec<u8> {
    let mut data = vec![0, 0, 0, 1, 0, 0, 0, 0];
    data.extend_from_slice(text.as_bytes());
    let body = [
        atom(b"mean", &full(b"com.apple.iTunes")),
        atom(b"name", &full(name.as_bytes())),
        atom(b"data", &data),
    ]
    .concat();
    atom(b"----", &body)
}

// An iTunSMPB tag stating `priming`, `padding` and `length`, as iTunes writes it.
fn smpb(priming: u64, padding: u64, length: u64) -> Vec<u8> {
    let rest = " 00000000".repeat(8);
    let text = format!(" 00000000 {priming:08X} {padding:08X} {length:016X}{rest}");
    freeform_text("iTunSMPB", &text)
}

// An `edts` box of one edit at rate 1, of `version`.
fn edits(version: u8, media_time: i64, duration: u64) -> Vec<u8> {
    let mut body = vec![version, 0, 0, 0];
    body.extend(words(&[1]));
    match version {
        0 => body.extend(words(&[duration as u32, media_time as i32 as u32])),
        _ => {
            body.extend_from_slice(&duration.to_be_bytes());
            body.extend_from_slice(&media_time.to_be_bytes());
        }
    }
    body.extend_from_slice(&[0, 1, 0, 0]);
    atom(b"edts", &atom(b"elst", &body))
}

// The media time and duration of the one edit of `bytes`.
fn edit_of(bytes: &[u8]) -> (u64, u64) {
    let elst = find(bytes, &[b"moov", b"trak", b"edts", b"elst"]).unwrap();
    match elst[8] {
        0 => (u64::from(be(&elst, 20)), u64::from(be(&elst, 16))),
        _ => {
            let wide = |at: usize| u64::from_be_bytes(elst[at..at + 8].try_into().unwrap());
            (wide(24), wide(16))
        }
    }
}

// The priming, padding and length the iTunSMPB text of `bytes` states.
fn smpb_of(bytes: &[u8]) -> (u64, u64, u64) {
    let name = bytes.windows(8).position(|w| w == b"iTunSMPB").unwrap();
    let data = name + bytes[name..].windows(4).position(|w| w == b"data").unwrap();
    let end = data - 4 + be(bytes, data - 4) as usize;
    let text = std::str::from_utf8(&bytes[data + 12..end]).unwrap();
    let fields: Vec<u64> = text
        .split_whitespace()
        .map(|f| u64::from_str_radix(f, 16).unwrap())
        .collect();
    (fields[1], fields[2], fields[3])
}

// Nero chapters starting at each of `starts`, in units of 100 ns.
fn chpl(starts: &[u64]) -> Vec<u8> {
    let mut body = vec![1, 0, 0, 0, 0, 0, 0, 0, starts.len() as u8];
    for (i, &start) in starts.iter().enumerate() {
        let title = format!("Chapter {i}");
        body.extend_from_slice(&start.to_be_bytes());
        body.push(title.len() as u8);
        body.extend_from_slice(title.as_bytes());
    }
    atom(b"chpl", &body)
}

fn chapters_of(bytes: &[u8]) -> Vec<u64> {
    let chpl = find(bytes, &[b"moov", b"udta", b"chpl"]).unwrap();
    let mut at = 17;
    let mut out = Vec::new();
    for _ in 0..chpl[16] {
        out.push(u64::from_be_bytes(chpl[at..at + 8].try_into().unwrap()));
        at += 9 + chpl[at + 8] as usize;
    }
    out
}

const MDHD: [&[u8; 4]; 4] = [b"moov", b"trak", b"mdia", b"mdhd"];
const TKHD: [&[u8; 4]; 3] = [b"moov", b"trak", b"tkhd"];

// An AAC file of 20 frames that presents 18956 samples after a priming of 1024.
fn gapless(spec: Spec) -> Spec {
    Spec {
        trak: vec![edits(0, 1024, 18956)],
        items: Some(vec![smpb(1024, 500, 18956)]),
        ..spec
    }
}

#[test]
fn an_aac_cut_with_an_edit_list_and_itunsmpb_presents_the_asked_samples_exactly() {
    for moov_last in [false, true] {
        let spec = gapless(Spec {
            moov_last,
            distinct: true,
            ..Spec::new(Codec::Aac)
        });
        let rig = Rig::new(&spec);
        let (planned, bytes) = rig.write(5000..15000);
        assert_eq!(planned.preview.kept, 5000..15000);
        assert_eq!(
            planned.plan.expect,
            Expect::Trim {
                samples: 12 * 1024,
                md5: None
            }
        );
        // Sample 4 holds the first presented one; sample 3 before it is kept for the decoder.
        assert_eq!(samples_of(&bytes), spec.samples()[3..15]);
        assert_eq!(edit_of(&bytes), (5000 - 3 * 1024, 10_000));
        assert_eq!(smpb_of(&bytes), (1928, 12 * 1024 - 1928 - 10_000, 10_000));
        assert_eq!(duration_of(&bytes, &MDHD), 12 * 1024);
        assert_eq!(duration_of(&bytes, &TKHD), 10_000);
        assert_eq!(duration_of(&bytes, &[b"moov", b"mvhd"]), 10_000);
    }
}

#[test]
fn a_tail_cut_keeps_the_stored_head_and_a_head_cut_the_stored_tail() {
    let spec = Spec {
        trak: vec![edits(1, 1024, 18956)],
        items: Some(vec![smpb(1024, 500, 18956)]),
        ..Spec::new(Codec::Aac)
    };
    let rig = Rig::new(&spec);
    let (planned, bytes) = rig.trim(0..15000);
    assert_eq!(planned.preview.kept, 0..15000);
    assert_eq!(read_table(&bytes).sizes.len(), 15);
    assert_eq!(edit_of(&bytes), (1024, 13_976));
    assert_eq!(smpb_of(&bytes), (1024, 360, 13_976));

    let (planned, bytes) = rig.trim(4096..20480);
    assert_eq!(planned.preview.kept, 4096..20480);
    assert_eq!(
        planned.plan.expect,
        Expect::Trim {
            samples: 17 * 1024,
            md5: None
        }
    );
    assert_eq!(edit_of(&bytes), (1024, 15_884));
    assert_eq!(smpb_of(&bytes), (1024, 500, 15_884));
}

#[test]
fn an_itunsmpb_tag_alone_times_the_cut() {
    let spec = Spec {
        items: Some(vec![smpb(2112, 600, 20480 - 2112 - 600)]),
        ..Spec::new(Codec::Aac)
    };
    let (planned, bytes) = Rig::new(&spec).trim(3000..20480);
    assert_eq!(planned.preview.kept, 3000..20480);
    assert_eq!(read_table(&bytes).sizes.len(), 19);
    assert_eq!(smpb_of(&bytes), (3000 - 1024, 600, 19880 - 3000));
    assert_eq!(duration_of(&bytes, &TKHD), 19 * 1024);
}

#[test]
fn an_alac_edit_list_follows_the_snapped_cut() {
    let spec = Spec {
        trak: vec![edits(0, 0, 320)],
        ..Spec::new(Codec::Alac)
    };
    let (planned, bytes) = Rig::new(&spec).trim(40..250);
    assert_eq!(planned.preview.kept, 32..256);
    assert_eq!(edit_of(&bytes), (0, 224));
    assert_eq!(duration_of(&bytes, &TKHD), 224);
}

#[test]
fn nero_chapters_move_with_the_head_cut_and_the_confirm_counts_them() {
    let spec = Spec {
        udta: vec![chpl(&[500_000, 2_000_000])],
        ..Spec::new(Codec::Aac)
    };
    let rig = Rig::new(&spec);
    // 2048 samples at 44.1 kHz are 464399 units of 100 ns.
    let (planned, bytes) = rig.trim(2048..20480);
    assert_eq!(planned.preview.chapters, 2);
    assert_eq!(chapters_of(&bytes), vec![35_601, 1_535_601]);
    let (planned, bytes) = rig.trim(0..10240);
    assert_eq!(planned.preview.chapters, 0);
    assert_eq!(chapters_of(&bytes), vec![500_000, 2_000_000]);

    let segment = Segment {
        start_frame: 2048,
        end_frame: 20480,
        title: None,
        artist: None,
        track_no: None,
    };
    let plan = trim_plan::plan_trim(&rig.source, &segment).unwrap();
    assert_eq!(
        plan.moved,
        Some(TrimMoved {
            kind: MovedKind::Chapters,
            n: 2
        })
    );
    assert!(!plan.snapped && !plan.loudness_removed);
}

#[test]
fn the_chapter_the_head_cut_falls_in_starts_at_zero() {
    let spec = Spec {
        udta: vec![chpl(&[200_000, 2_000_000])],
        ..Spec::new(Codec::Aac)
    };
    let (planned, bytes) = Rig::new(&spec).trim(2048..20480);
    // 2048 samples are 464399 units: the chapter at 200000 holds the cut and starts the kept audio.
    assert_eq!(chapters_of(&bytes), vec![0, 1_535_601]);
    assert_eq!(planned.preview.chapters, 2);
}

#[test]
fn a_chapter_wholly_inside_the_cut_refuses_it() {
    let point = |starts: &[u64], cut: Range<u64>| {
        let spec = Spec {
            udta: vec![chpl(starts)],
            ..Spec::new(Codec::Aac)
        };
        match plan_bytes(&spec.bytes(), cut) {
            Err(TrimError::PointInCut(d)) => d,
            other => panic!("expected a point in the cut, got {other:?}"),
        }
    };
    // Two chapters before the head cut: the first is wholly removed. One at the cut does the same.
    assert_eq!(
        point(&[0, 100_000, 2_000_000], 2048..20480),
        "a chapter at 0 ms"
    );
    assert_eq!(point(&[0, 464_399], 2048..20480), "a chapter at 0 ms");
    assert_eq!(
        point(&[500_000, 4_000_000], 0..10240),
        "a chapter at 400 ms"
    );

    let spec = Spec {
        udta: vec![chpl(&[0, 100_000])],
        ..Spec::new(Codec::Aac)
    };
    let rig = Rig::new(&spec);
    let segment = Segment {
        start_frame: 2048,
        end_frame: 20480,
        title: None,
        artist: None,
        track_no: None,
    };
    let plan = trim_plan::plan_trim(&rig.source, &segment).unwrap();
    assert_eq!(plan.refusal, Some(crate::dto::TrimRefusal::PointInCut));
}

#[test]
fn a_quicktime_chapter_track_refuses_the_trim() {
    let spec = Spec {
        trak: vec![atom(b"tref", &atom(b"chap", &words(&[2])))],
        moov: vec![track_of(Codec::Aac, b"text")],
        ..Spec::new(Codec::Aac)
    };
    assert_eq!(refused(&spec), "a QuickTime chapter track");
    let rig = Rig::new(&spec);
    assert_eq!(
        trim_refusal(&rig.source).as_deref(),
        Some("a QuickTime chapter track")
    );
    assert_eq!(trim_refusal(&Rig::new(&Spec::new(Codec::Aac)).source), None);
}

#[test]
fn loudness_tags_are_removed_and_other_freeform_tags_kept() {
    let spec = Spec {
        items: Some(vec![
            freeform("iTunNORM"),
            freeform("NOTE"),
            freeform("replaygain_track_gain"),
        ]),
        ..Spec::new(Codec::Aac)
    };
    let (planned, bytes) = Rig::new(&spec).trim(1024..8192);
    assert!(planned.preview.loudness_removed);
    let removed: Vec<String> = planned
        .plan
        .edits
        .iter()
        .filter(|e| e.op == EditOp::Remove)
        .map(|e| String::from_utf8_lossy(&e.key.id).into_owned())
        .collect();
    assert_eq!(
        removed,
        [
            "com.apple.iTunes:iTunNORM",
            "com.apple.iTunes:replaygain_track_gain"
        ]
    );
    let has = |name: &[u8]| bytes.windows(name.len()).any(|w| w == name);
    assert!(!has(b"iTunNORM") && !has(b"replaygain_track_gain") && has(b"NOTE"));

    let kept = Spec {
        items: Some(vec![freeform("NOTE")]),
        ..Spec::new(Codec::Aac)
    };
    let planned = plan_bytes(&kept.bytes(), 1024..8192).unwrap();
    assert!(!planned.preview.loudness_removed);
}

#[test]
fn edit_lists_and_itunsmpb_tags_the_writer_does_not_read_refuse_the_trim() {
    let with_trak = |edts: Vec<u8>| Spec {
        trak: vec![edts],
        ..Spec::new(Codec::Aac)
    };
    assert_eq!(refused(&with_trak(edits(0, -1, 18956))), "an empty edit");
    let mut doubled = edits(0, 1024, 18956);
    let n = doubled.len();
    doubled[n - 4..].copy_from_slice(&[0, 2, 0, 0]);
    assert_eq!(
        refused(&with_trak(doubled)),
        "an edit at a rate other than 1"
    );
    let mut two = full(&words(&[2, 100, u32::MAX, 0x0001_0000]));
    two.extend(words(&[18856, 1024, 0x0001_0000]));
    let two = atom(b"edts", &atom(b"elst", &two));
    assert_eq!(
        refused(&with_trak(two)),
        "an edit list of more than one edit"
    );

    let tagged = |text: &str| Spec {
        items: Some(vec![freeform_text("iTunSMPB", text)]),
        ..Spec::new(Codec::Aac)
    };
    assert_eq!(
        refused(&tagged(" 00000000 zz 0 0")),
        "an iTunSMPB tag that does not read"
    );
    let narrow = tagged(" 0 40 1F4 4A0C");
    let detail = layout_detail(plan_bytes(&narrow.bytes(), 5000..15000));
    assert_eq!(detail, "an iTunSMPB field too narrow for the cut");
}

// ---- Refusals ----

fn refused(spec: &Spec) -> String {
    layout_detail(plan_bytes(&spec.bytes(), 1024..8192))
}

#[test]
fn composition_offsets_and_other_sample_groups_refuse_the_trim() {
    let with = |stbl: Vec<Vec<u8>>| Spec {
        stbl,
        ..Spec::new(Codec::Aac)
    };
    let ctts = atom(b"ctts", &full(&words(&[1, 20, 0])));
    assert_eq!(refused(&with(vec![ctts])), "a composition offset table");
    let other = vec![group_description(b"prol")];
    assert_eq!(refused(&with(other)), "a sample group other than roll");
    let other = vec![
        group_description(b"roll"),
        sample_group(b"rap ", &[(20, 1)]),
    ];
    assert_eq!(refused(&with(other)), "a sample group other than roll");
    let stz2 = atom(b"stz2", &full(&words(&[8, 0])));
    assert!(refused(&with(vec![stz2])).contains("compact sample sizes"));
    let sdtp = atom(b"sdtp", &full(&[0; FRAMES]));
    assert_eq!(refused(&with(vec![sdtp])), "a sdtp box in the sample table");
}

#[test]
fn a_second_audio_track_a_video_track_or_any_other_track_refuses_the_trim() {
    let with = |trak: Vec<u8>| Spec {
        moov: vec![trak],
        ..Spec::new(Codec::Aac)
    };
    assert_eq!(
        refused(&with(track_of(Codec::Aac, b"soun"))),
        "more than one audio track"
    );
    assert_eq!(
        refused(&with(track_of(Codec::Aac, b"vide"))),
        "a video track"
    );
    assert_eq!(
        refused(&with(track_of(Codec::Aac, b"text"))),
        "a QuickTime chapter track"
    );
}

#[test]
fn a_cut_that_keeps_nothing_refuses() {
    let bytes = Spec::new(Codec::Aac).bytes();
    assert_eq!(
        layout_detail(plan_bytes(&bytes, 100..300)),
        "the cut keeps no audio"
    );
}

// ---- Short, inconsistent and garbage tables ----

// The test file with the leaf `kind` of its sample table given `body`, in place of its own or added,
// in a moov-at-end file, so no chunk offset moves.
fn with_leaf(kind: &[u8; 4], body: &[u8]) -> Vec<u8> {
    let spec = Spec {
        moov_last: true,
        ..Spec::new(Codec::Aac)
    };
    let bytes = spec.bytes();
    let at = bytes.windows(4).position(|w| w == b"moov").unwrap() - 4;
    let body = body.to_vec();
    let moov = edit_box(
        &bytes[at..],
        &[b"trak", b"mdia", b"minf", b"stbl"],
        &|boxes| {
            let mut boxes: Vec<Vec<u8>> = boxes.into_iter().filter(|b| &b[4..8] != kind).collect();
            boxes.push(atom(kind, &body));
            boxes
        },
    );
    [&bytes[..at], &moov[..]].concat()
}

#[test]
fn short_and_inconsistent_tables_refuse_the_trim() {
    let cases: Vec<(&[u8; 4], Vec<u8>, &str)> = vec![
        (b"stts", full(&words(&[3, 10, 1024])), "stts entry count"),
        (
            b"stts",
            full(&words(&[1, 19, 1024])),
            "stts times 19 samples, stsz sizes 20",
        ),
        (
            b"stts",
            full(&words(&[1, 20, 0])),
            "a sample of no duration",
        ),
        (b"stts", full(&words(&[u32::MAX])), "stts entry count"),
        (b"stsz", full(&words(&[0, 21])), "stsz entry count"),
        (b"stsz", full(&words(&[0])), "stsz size"),
        (
            b"stsz",
            full(&words(&[4, 20, 4])),
            "stsz entries after a fixed size",
        ),
        (
            b"stsc",
            full(&words(&[1, 2, 4, 1])),
            "stsc does not start at the first chunk",
        ),
        (
            b"stsc",
            full(&words(&[1, 1, 0, 1])),
            "an stsc entry out of order or range",
        ),
        (
            b"stsc",
            full(&words(&[2, 1, 4, 1, 9, 3, 1])),
            "an stsc entry out of order or range",
        ),
        (
            b"stsc",
            full(&words(&[1, 1, 4, 1])),
            "a chunk overlaps another or the end of the media",
        ),
        (
            b"stsc",
            full(&words(&[1, 1, 3, 1])),
            "stsc places 18 samples, stsz sizes 20",
        ),
        (
            b"stsc",
            full(&words(&[1, 1, 4, 2])),
            "stsc names a sample description stsd does not hold",
        ),
        (b"stsc", vec![0, 0, 0], "stsc size"),
        (
            b"stss",
            full(&words(&[2, 5, 3])),
            "a sync sample list out of order or range",
        ),
        (
            b"stss",
            full(&words(&[1, 21])),
            "a sync sample list out of order or range",
        ),
        (b"stsd", full(&words(&[1])), "stsd size"),
    ];
    for (kind, body, want) in cases {
        let bytes = with_leaf(kind, &body);
        assert_eq!(
            layout_detail(plan_bytes(&bytes, 1024..8192)),
            want,
            "{body:?}"
        );
    }
}

#[test]
fn overlapping_chunks_refuse_the_trim() {
    let spec = Spec {
        moov_last: true,
        ..Spec::new(Codec::Aac)
    };
    let mut bytes = spec.bytes();
    let stco = bytes.windows(4).position(|w| w == b"stco").unwrap() + 4;
    // The second chunk starts inside the first.
    let first = be(&bytes, stco + 8);
    bytes[stco + 12..stco + 16].copy_from_slice(&(first + 4).to_be_bytes());
    assert_eq!(
        layout_detail(plan_bytes(&bytes, 1024..8192)),
        "a chunk overlaps another or the end of the media"
    );
}

#[test]
fn the_planner_refuses_or_plans_every_mutated_file_without_a_panic() {
    let spec = Spec {
        stbl: vec![
            group_description(b"roll"),
            sample_group(b"roll", &[(5, 1), (15, 0)]),
        ],
        ..Spec::new(Codec::Aac)
    };
    let source = spec.bytes();
    let mut rng = Rng::new(SEED);
    for _ in 0..MUTATIONS {
        let bytes = mutate(&source, &mut rng);
        let _ = plan_bytes(&bytes, 2048..16384);
    }
    // Garbage in the timing, the chapters and the loudness tags, all of which the planner reads.
    let timed = gapless(Spec {
        udta: vec![chpl(&[0, 500_000])],
        ..Spec::new(Codec::Aac)
    })
    .bytes();
    for _ in 0..MUTATIONS {
        let bytes = mutate(&timed, &mut rng);
        let _ = plan_bytes(&bytes, 0..16384);
    }
    // Garbage confined to the sample table, where every count and size is read.
    let at = source.windows(4).position(|w| w == b"stbl").unwrap() - 4;
    let len = be(&source, at) as usize;
    for _ in 0..MUTATIONS {
        let mut bytes = source.clone();
        for _ in 0..=rng.below(6) {
            let i = at + 8 + rng.below(len - 8);
            bytes[i] = rng.next() as u8;
        }
        if let Ok(planned) = plan_bytes(&bytes, 2048..16384) {
            assert!(planned.plan.check_copies(bytes.len() as u64).is_ok());
        }
    }
}

// ---- Corpus scenarios ----

/// Why the trim refuses the M4A file at `path`, for a file in `refuse/` that walks.
pub(crate) fn trim_refusal(path: &Path) -> Option<String> {
    let mut file = File::open(path).ok()?;
    match paced(|pace| preview_trim(&mut file, 0..u64::MAX, pace)) {
        Err(TrimError::Layout(detail)) => Some(detail),
        _ => None,
    }
}

/// Head, tail and both cuts of a tenth each, through the verifier with its decode; the outputs are
/// kept for a player to open.
pub(crate) fn trims(ctx: &Ctx) -> Outcome {
    if Format::from_source(ctx.path) != Some(Format::M4a) {
        return Outcome::Skipped("not an m4a file".to_string());
    }
    let total = match File::open(ctx.path)
        .map_err(TrimError::from)
        .and_then(|mut f| paced(|pace| preview_trim(&mut f, 0..u64::MAX, pace)))
    {
        Ok(preview) => preview.kept.end,
        Err(TrimError::PointInCut(d)) => return Outcome::Skipped(d),
        Err(e) => return Outcome::Failed(format!("does not plan: {e}")),
    };
    let tenth = total / 10;
    let mut skipped = Vec::new();
    for (name, samples) in [
        ("head", tenth..total),
        ("tail", 0..total - tenth),
        ("both", tenth..total - tenth),
    ] {
        let temp = ctx.out_path(&format!("trim-{name}.m4a"));
        match trim_verified(ctx.path, samples, &temp) {
            Ok(_) => {}
            Err(e) if e.starts_with("plan: pointInCut") => skipped.push(name),
            Err(e) => return Outcome::Failed(format!("{name}: {e}")),
        }
    }
    match skipped.is_empty() {
        true => Outcome::Passed,
        false => Outcome::Skipped(format!("a chapter falls in the {} cut", skipped.join(", "))),
    }
}

#[test]
fn the_trim_scenario_passes_on_synthetic_m4as() {
    let root = TempDir::new("m4a_trim_corpus");
    let out = TempDir::new("m4a_trim_corpus_out");
    let golden = crate::file_writes::corpus::golden::Golden::none();
    for (name, spec) in [
        ("gapless.m4a", gapless(Spec::new(Codec::Aac))),
        ("alac.m4a", Spec::new(Codec::Alac)),
    ] {
        let path = root.path.join(name);
        fs::write(&path, spec.bytes()).unwrap();
        let ctx = Ctx {
            path: &path,
            folder: "m4a",
            walker: Some(&Mp4),
            refuses: None,
            out: &out.path,
            golden: &golden,
        };
        assert_eq!(trims(&ctx), Outcome::Passed, "{name}");
    }
}
