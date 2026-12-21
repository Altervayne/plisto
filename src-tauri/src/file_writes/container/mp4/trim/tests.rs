use super::super::Mp4;
use super::*;
use crate::audio::stream::test_containers::{atom, m4a, M4a};
use crate::file_writes::container::emit::emit;
use crate::file_writes::container::mp4::CREDENTIAL_UUID;
use crate::file_writes::corpus::TempDir;
use crate::file_writes::fuzz::{mutate, Rng, MUTATIONS, SEED};
use crate::file_writes::verify::read_back::{Field, ReadBack};
use crate::file_writes::verify::{check_plan, verify, Source, Walk};
use crate::scan::{file_stats_checked, read_tags_detailed};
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
    /// The tag's items; None leaves out `udta`.
    items: Option<Vec<Vec<u8>>>,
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
            if let Some(items) = &self.items {
                let hdlr = atom(
                    b"hdlr",
                    b"\x00\x00\x00\x00\x00\x00\x00\x00mdirappl\x00\x00\x00\x00\x00\x00\x00\x00\x00",
                );
                let meta = [full(&[]), hdlr, atom(b"ilst", &items.concat())].concat();
                inner.extend(atom(b"udta", &atom(b"meta", &meta)));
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
    let expect = ReadBack {
        before,
        named: vec![Field::Duration],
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
        "a text track beside the audio"
    );
}

#[test]
fn timing_data_and_loudness_tags_not_rewritten_refuse_the_trim() {
    let mut elst = full(&words(&[1, 20 * 1024, 2112]));
    elst.extend_from_slice(&[0, 1, 0, 0]);
    let edts = Spec {
        trak: vec![atom(b"edts", &atom(b"elst", &elst))],
        ..Spec::new(Codec::Aac)
    };
    assert_eq!(refused(&edts), "an edit list");
    let tagged = |name: &str| Spec {
        items: Some(vec![freeform(name)]),
        ..Spec::new(Codec::Aac)
    };
    assert_eq!(refused(&tagged("iTunSMPB")), "an iTunSMPB gapless tag");
    assert_eq!(refused(&tagged("iTunNORM")), "loudness tags");
    assert_eq!(refused(&tagged("replaygain_track_gain")), "loudness tags");
    let mut spec = Spec::new(Codec::Aac);
    spec.items = Some(vec![freeform("NOTE")]);
    let bytes = spec.bytes();
    plan_bytes(&bytes, 1024..8192).unwrap();
}

#[test]
fn nero_chapters_refuse_the_trim() {
    let spec = Spec::new(Codec::Aac);
    let bytes = spec.bytes();
    let chpl = atom(b"chpl", &[1, 0, 0, 0, 0, 0, 0, 0, 0]);
    let at = bytes.windows(4).position(|w| w == b"moov").unwrap() - 4;
    let moov_len = be(&bytes, at) as usize;
    let moov = edit_box(&bytes[at..at + moov_len], &[], &|mut boxes| {
        boxes.push(atom(b"udta", &chpl));
        boxes
    });
    // The moov grows before the media, so the one chunk table is shifted by hand.
    let grown = (moov.len() - moov_len) as u32;
    let mut out = [&bytes[..at], &moov[..], &bytes[at + moov_len..]].concat();
    let stco = out.windows(4).position(|w| w == b"stco").unwrap() + 4;
    for i in 0..CHUNKS.len() {
        let x = stco + 8 + i * 4;
        let v = be(&out, x) + grown;
        out[x..x + 4].copy_from_slice(&v.to_be_bytes());
    }
    assert_eq!(layout_detail(plan_bytes(&out, 1024..8192)), "Nero chapters");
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
