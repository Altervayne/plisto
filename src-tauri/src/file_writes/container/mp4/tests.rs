use super::ilst::{ItemChange, ItemEdit};
use super::tags::{plan_tags, TagPlan};
use super::*;
use crate::audio::stream::test_containers::{atom, m4a, M4a};
use crate::file_writes::container::emit::emit;
use crate::file_writes::container::riff::tags::TagsError;
use crate::file_writes::container::{EditOp, Piece};
use crate::file_writes::corpus::scenarios::Scenario;
use crate::file_writes::corpus::scenarios::{Ctx, Kind as ScenarioKind, Outcome, Registry};
use crate::file_writes::corpus::TempDir;
use crate::file_writes::fuzz::{fuzz_walker, MUTATIONS, SEED};
use crate::file_writes::verify::read_back::{Field, ReadBack};
use crate::file_writes::verify::{verify, Class, Refusal, Source, Verified};
use crate::model::RawTags;
use crate::scan::{file_stats_checked, read_tags_detailed};
use crate::splice::Format;
use std::fs;
use std::path::{Path, PathBuf};
use std::sync::atomic::AtomicBool;

const NEVER: &dyn Fn() -> bool = &|| false;

// ---- Building files ----

const NAM: [u8; 4] = *b"\xA9nam";
const ART: [u8; 4] = *b"\xA9ART";
const FRAMES: usize = 20;
const PER_CHUNK: usize = 4;
const CHUNKS: usize = FRAMES / PER_CHUNK;
// Each sample of the builder's tables is 4 bytes.
const CHUNK_BYTES: u64 = (PER_CHUNK * 4) as u64;

fn full(rest: &[u8]) -> Vec<u8> {
    [&[0u8; 4][..], rest].concat()
}

fn data(kind: u32, value: &[u8]) -> Vec<u8> {
    let mut body = kind.to_be_bytes().to_vec();
    body.extend_from_slice(&[0; 4]);
    body.extend_from_slice(value);
    atom(b"data", &body)
}

fn text(fourcc: &[u8; 4], value: &str) -> Vec<u8> {
    atom(fourcc, &data(1, value.as_bytes()))
}

fn freeform(name: &str, value: &str) -> Vec<u8> {
    let body = [
        atom(b"mean", &full(b"com.apple.iTunes")),
        atom(b"name", &full(name.as_bytes())),
        data(1, value.as_bytes()),
    ]
    .concat();
    atom(b"----", &body)
}

fn free(len: usize) -> Vec<u8> {
    match len {
        0 => Vec::new(),
        n => atom(b"free", &vec![0; n - 8]),
    }
}

// Untouched atoms of every kind the writer must keep: iTunSMPB, a freeform note, two artists, an
// integer, a number pair and an atom of an unknown type.
fn items() -> Vec<Vec<u8>> {
    vec![
        text(&NAM, "Song"),
        text(&ART, "First"),
        text(&ART, "Second"),
        atom(b"tmpo", &data(21, &[0, 120])),
        atom(b"trkn", &data(0, &[0, 0, 0, 3, 0, 12, 0, 0])),
        freeform(
            "iTunSMPB",
            " 00000000 00000840 000001C0 0000000000013E00 00000000",
        ),
        freeform("NOTE", "kept"),
        atom(b"xyzw", &data(99, &[1, 2, 3])),
    ]
}

fn credential() -> Vec<u8> {
    let mut body = CREDENTIAL_UUID.to_vec();
    body.extend(full(b"manifest\x00"));
    body.extend_from_slice(&[0; 8]);
    body.extend_from_slice(b"jumbc2pa manifest store");
    atom(b"uuid", &body)
}

fn media() -> Vec<u8> {
    (0..FRAMES * 4).map(|i| (i * 7 + 3) as u8).collect()
}

#[derive(Clone)]
struct Spec {
    moov_last: bool,
    alac: bool,
    wide: bool,
    /// The tag's items; None leaves out `udta`.
    items: Option<Vec<Vec<u8>>>,
    /// The `free` box after `ilst` in `meta`, and the one after `moov`, by whole length.
    meta_free: usize,
    top_free: usize,
    credential: bool,
}

impl Spec {
    fn faststart() -> Self {
        Spec {
            moov_last: false,
            alac: false,
            wide: false,
            items: Some(items()),
            meta_free: 64,
            top_free: 0,
            credential: false,
        }
    }

    // The ftyp, mvhd and trak of the shared builder with its one chunk split into several.
    fn parts(&self) -> (Vec<u8>, Vec<u8>, Vec<u8>) {
        let patch = |kind: &[u8; 4], payload: Vec<u8>| -> Vec<u8> {
            let count = (CHUNKS as u32).to_be_bytes();
            match kind {
                b"stsc" => full(
                    &[1u32, 1, PER_CHUNK as u32, 1]
                        .map(u32::to_be_bytes)
                        .concat(),
                ),
                b"stco" => [full(&count), vec![0; CHUNKS * 4]].concat(),
                b"co64" => [full(&count), vec![0; CHUNKS * 8]].concat(),
                _ => payload,
            }
        };
        let spec = M4a {
            frames: FRAMES,
            moov_last: true,
            co64: self.wide,
            alac_frame: self.alac.then_some(4096),
            ..M4a::default()
        };
        let built = m4a(&spec, &patch);
        let top = top_boxes(&built);
        let moov = top.iter().find(|(k, _)| k == b"moov").unwrap().1.clone();
        let inner = top_boxes(&moov[8..]);
        let pick = |kind: &[u8; 4]| inner.iter().find(|(k, _)| k == kind).unwrap().1.clone();
        let ftyp = top.iter().find(|(k, _)| k == b"ftyp").unwrap().1.clone();
        (ftyp, pick(b"mvhd"), pick(b"trak"))
    }

    fn bytes(&self) -> Vec<u8> {
        let (ftyp, mvhd, trak) = self.parts();
        let mut moov = [mvhd, trak].concat();
        if let Some(items) = &self.items {
            let hdlr = atom(
                b"hdlr",
                b"\x00\x00\x00\x00\x00\x00\x00\x00mdirappl\x00\x00\x00\x00\x00\x00\x00\x00\x00",
            );
            let meta = [
                full(&[]),
                hdlr,
                atom(b"ilst", &items.concat()),
                free(self.meta_free),
            ];
            moov.extend(atom(b"udta", &atom(b"meta", &meta.concat())));
        }
        let moov = [atom(b"moov", &moov), free(self.top_free)].concat();
        let mdat = atom(b"mdat", &media());
        let mut out = ftyp;
        if self.credential {
            out.extend(credential());
        }
        let (first, second) = match self.moov_last {
            true => (&mdat, &moov),
            false => (&moov, &mdat),
        };
        let moov_at = out.len() + if self.moov_last { mdat.len() } else { 0 };
        let mdat_body = out.len() + if self.moov_last { 0 } else { moov.len() } + 8;
        out.extend(first);
        out.extend(second);
        point_tables(&mut out, moov_at, mdat_body as u64, self.wide);
        out
    }
}

// The top-level boxes of `bytes` with their types.
fn top_boxes(bytes: &[u8]) -> Vec<([u8; 4], Vec<u8>)> {
    let mut out = Vec::new();
    let mut at = 0;
    while at + 8 <= bytes.len() {
        let size = u32::from_be_bytes(bytes[at..at + 4].try_into().unwrap()) as usize;
        out.push((
            bytes[at + 4..at + 8].try_into().unwrap(),
            bytes[at..at + size].to_vec(),
        ));
        at += size;
    }
    out
}

// Points the chunk table in the moov at `moov_at` at the chunks of the media starting at `body`.
fn point_tables(file: &mut [u8], moov_at: usize, body: u64, wide: bool) {
    let magic: &[u8] = if wide { b"co64" } else { b"stco" };
    let at = moov_at + file[moov_at..].windows(4).position(|w| w == magic).unwrap();
    for i in 0..CHUNKS {
        let x = body + i as u64 * CHUNK_BYTES;
        match wide {
            true => file[at + 12 + i * 8..at + 20 + i * 8].copy_from_slice(&x.to_be_bytes()),
            false => {
                file[at + 12 + i * 4..at + 16 + i * 4].copy_from_slice(&(x as u32).to_be_bytes())
            }
        }
    }
}

fn change(id: [u8; 4], occurrence: u32, edit: ItemEdit) -> ItemChange {
    ItemChange {
        id,
        occurrence,
        edit,
    }
}

fn title(value: &str) -> Vec<ItemChange> {
    vec![change(NAM, 0, ItemEdit::Text(vec![value.to_string()]))]
}

fn titled(value: &str) -> RawTags {
    RawTags {
        title: Some(value.to_string()),
        ..RawTags::default()
    }
}

fn paced<T>(work: impl FnOnce(&mut Pace) -> T) -> T {
    let flag = AtomicBool::new(false);
    let mut pace = Pace::new(&flag, NEVER);
    work(&mut pace)
}

fn walk_path(path: &Path) -> Result<Mp4File, WalkError> {
    let mut file = File::open(path)?;
    let len = file.metadata()?.len();
    paced(|pace| walk_mp4(&mut file, len, pace))
}

fn walk_bytes(bytes: &[u8]) -> Result<Mp4File, WalkError> {
    let dir = TempDir::new("mp4_walk");
    let path = dir.path.join("w.m4a");
    fs::write(&path, bytes).unwrap();
    walk_path(&path)
}

fn unparsed_detail(result: Result<Mp4File, WalkError>) -> String {
    match result {
        Err(WalkError::Unparsed(detail)) => detail,
        other => panic!("expected unparsed, got {other:?}"),
    }
}

fn plan_path(path: &Path, changes: &[ItemChange]) -> Result<TagPlan, TagsError> {
    let mut file = File::open(path)?;
    paced(|pace| plan_tags(&mut file, changes, pace))
}

/// Writes `planned` from `source` into `temp` and runs the whole verifier, with the scan's
/// read-back of `named` as `intended`.
fn verify_plan(
    source: &Path,
    planned: &TagPlan,
    temp: &Path,
    named: Vec<Field>,
    intended: RawTags,
) -> Result<Verified, Refusal> {
    let _ = fs::remove_file(temp);
    let flag = AtomicBool::new(false);
    let mut pace = Pace::new(&flag, NEVER);
    let emitted = emit(source, &planned.layout, &planned.plan, temp, &mut pace).unwrap();
    let (pre_size, pre_mtime) = file_stats_checked(source).unwrap();
    let from = Source {
        path: source,
        layout: &planned.layout,
        pre_size,
        pre_mtime,
    };
    let expect = ReadBack {
        before: read_tags_detailed(source).0,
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
}

/// Plans `changes` on the M4A at `source`, writes the temp at `temp` and verifies it.
fn write_verified(
    source: &Path,
    changes: &[ItemChange],
    temp: &Path,
    named: Vec<Field>,
    intended: RawTags,
) -> Result<(TagPlan, Verified), String> {
    let planned = plan_path(source, changes).map_err(|e| format!("plan: {e}"))?;
    let verified = verify_plan(source, &planned, temp, named, intended)
        .map_err(|e| format!("refused: {e}"))?;
    Ok((planned, verified))
}

struct Rig {
    dir: TempDir,
    source: PathBuf,
    bytes: Vec<u8>,
    walked: Mp4File,
}

impl Rig {
    fn new(spec: &Spec) -> Self {
        let bytes = spec.bytes();
        let dir = TempDir::new("mp4");
        let source = dir.path.join("song.m4a");
        fs::write(&source, &bytes).unwrap();
        let walked = walk_path(&source).unwrap();
        Rig {
            dir,
            source,
            bytes,
            walked,
        }
    }

    fn temp(&self) -> PathBuf {
        self.dir.path.join("temp.m4a")
    }

    // Writes `changes` through the verifier with the title read back as `title`; returns the plan,
    // the temp's bytes and its walk.
    fn write(&self, changes: &[ItemChange], title: &str) -> (TagPlan, Vec<u8>, Mp4File) {
        let (planned, _) = write_verified(
            &self.source,
            changes,
            &self.temp(),
            vec![Field::Title],
            titled(title),
        )
        .unwrap();
        let walked = walk_path(&self.temp()).unwrap();
        (planned, fs::read(self.temp()).unwrap(), walked)
    }
}

fn media_start(walked: &Mp4File) -> u64 {
    walked
        .boxes
        .iter()
        .find(|n| n.kind == Kind::Media)
        .unwrap()
        .body()
        .start
}

fn item_bytes(bytes: &[u8], walked: &Mp4File) -> Vec<(Vec<u8>, Vec<u8>)> {
    let ilst = walked.tag_path()[2].unwrap();
    ilst.children()
        .iter()
        .map(|n| {
            let id = n.unit().unwrap().key.id.clone();
            (
                id,
                bytes[n.range.start as usize..n.range.end as usize].to_vec(),
            )
        })
        .collect()
}

// Every chunk of `after` holds the bytes the same chunk of `before` held.
fn chunks_follow(before: (&[u8], &Mp4File), after: (&[u8], &Mp4File)) {
    let ((a, wa), (b, wb)) = (before, after);
    assert_eq!(wa.chunk_offsets.len(), wb.chunk_offsets.len());
    for (&x, &y) in wa.chunk_offsets.iter().zip(&wb.chunk_offsets) {
        let (x, y) = (x as usize, y as usize);
        let n = CHUNK_BYTES as usize;
        assert_eq!(a[x..x + n], b[y..y + n]);
    }
}

// ---- The walk ----

#[test]
fn a_faststart_file_walks_into_units_tables_payload_and_slack() {
    let rig = Rig::new(&Spec::faststart());
    let layout = rig.walked.layout();
    let body = media_start(&rig.walked);
    let want: Vec<u64> = (0..CHUNKS as u64).map(|i| body + i * CHUNK_BYTES).collect();
    assert_eq!(rig.walked.chunk_offsets, want);
    assert_eq!(layout.chunk_offsets, want);
    assert_eq!(layout.payload, vec![body..body + (FRAMES * 4) as u64]);
    assert_eq!(layout.slack.len(), 1, "the free box in meta");
    assert!(layout.derived.iter().any(|d| d.field == CHUNK_TABLE_FIELD));
    let ids: Vec<(String, Vec<u8>, u32)> = layout
        .units
        .iter()
        .map(|u| (u.key.path.clone(), u.key.id.clone(), u.key.occurrence))
        .collect();
    let has = |path: &str, id: &[u8], n: u32| ids.contains(&(path.to_string(), id.to_vec(), n));
    assert!(has(TOP, b"ftyp", 0));
    assert!(has("moov", b"mvhd", 0));
    assert!(has("moov/trak", b"tkhd", 0));
    assert!(has(STBL_PATH, b"stsd", 0));
    assert!(has("moov/udta/meta", b"hdlr", 0));
    assert!(has(ILST_PATH, &ART, 1));
    assert!(has(ILST_PATH, b"com.apple.iTunes:iTunSMPB", 0));
    assert!(has(ILST_PATH, b"com.apple.iTunes:NOTE", 0));
    assert!(has(ILST_PATH, b"xyzw", 0));
}

#[test]
fn a_moov_at_end_file_and_alac_and_co64_walk() {
    for spec in [
        Spec {
            moov_last: true,
            ..Spec::faststart()
        },
        Spec {
            alac: true,
            wide: true,
            ..Spec::faststart()
        },
    ] {
        let rig = Rig::new(&spec);
        let body = media_start(&rig.walked);
        assert_eq!(rig.walked.chunk_offsets[0], body);
        assert_eq!(rig.walked.chunk_offsets.len(), CHUNKS);
    }
}

#[test]
fn a_64_bit_size_and_a_size_0_last_box_walk() {
    let bytes = Spec {
        moov_last: false,
        ..Spec::faststart()
    }
    .bytes();
    // The mdat is last: give it a 64-bit size, then a size of 0.
    let at = bytes.len() - (FRAMES * 4 + 8);
    let mut large = bytes[..at].to_vec();
    large.extend_from_slice(&1u32.to_be_bytes());
    large.extend_from_slice(b"mdat");
    large.extend_from_slice(&((FRAMES * 4 + 16) as u64).to_be_bytes());
    large.extend(media());
    let moov_at = top_boxes(&bytes)[0].1.len();
    point_tables(&mut large, moov_at, (at + 16) as u64, false);
    let walked = walk_bytes(&large).unwrap();
    assert_eq!(media_start(&walked), (at + 16) as u64);
    assert_eq!(walked.boxes.last().unwrap().form, Form::Large);

    let mut to_end = bytes.clone();
    to_end[at..at + 4].copy_from_slice(&0u32.to_be_bytes());
    let walked = walk_bytes(&to_end).unwrap();
    assert_eq!(walked.boxes.last().unwrap().form, Form::ToEnd);
}

#[test]
fn broken_and_fragmented_shapes_do_not_walk() {
    let good = Spec::faststart().bytes();
    let mut moof = good.clone();
    moof.extend(atom(b"moof", &[0; 8]));
    assert_eq!(unparsed_detail(walk_bytes(&moof)), "a fragmented file");

    let (ftyp, mvhd, trak) = Spec::faststart().parts();
    let mvex = [
        ftyp,
        atom(b"moov", &[mvhd, trak, atom(b"mvex", &[])].concat()),
    ]
    .concat();
    assert_eq!(unparsed_detail(walk_bytes(&mvex)), "a fragmented file");

    let moov_at = top_boxes(&good)[0].1.len();
    let mut stray = good.clone();
    stray[moov_at + 4..moov_at + 8].copy_from_slice(b"moox");
    assert_eq!(unparsed_detail(walk_bytes(&stray)), "no moov box");

    let mut past = good.clone();
    past.truncate(past.len() - 1);
    assert!(unparsed_detail(walk_bytes(&past)).contains("size"));

    let mut offset = good.clone();
    let body = media_start(&walk_bytes(&good).unwrap());
    point_tables(&mut offset, moov_at, body + 1000, false);
    assert_eq!(
        unparsed_detail(walk_bytes(&offset)),
        "a chunk offset outside the media data"
    );

    let mut two = Spec::faststart();
    two.items = None;
    let (ftyp, mvhd, trak) = two.parts();
    let udta = atom(b"udta", &[]);
    let doubled = [
        ftyp,
        atom(b"moov", &[mvhd, trak, udta.clone(), udta].concat()),
    ]
    .concat();
    assert_eq!(unparsed_detail(walk_bytes(&doubled)), "two udta boxes");
}

#[test]
fn the_walker_survives_the_fuzz_pass() {
    let dir = TempDir::new("mp4_fuzz");
    let scratch = dir.path.join("mutant.m4a");
    let bytes = Spec {
        credential: true,
        ..Spec::faststart()
    }
    .bytes();
    let stats = fuzz_walker(&Mp4, &bytes, SEED, MUTATIONS, &scratch).unwrap();
    assert!(stats.parsed > 0 && stats.refused > 0, "{stats:?}");
}

// ---- Tag writes ----

#[test]
fn no_change_writes_the_file_as_it_is() {
    let rig = Rig::new(&Spec::faststart());
    let (planned, written, _) = rig.write(&[], "Song");
    assert!(planned.plan.edits.is_empty());
    assert!(!planned.moved);
    assert_eq!(written, rig.bytes);
}

#[test]
fn a_title_edit_fits_in_the_meta_free_box_on_aac_and_alac() {
    for alac in [false, true] {
        let rig = Rig::new(&Spec {
            alac,
            ..Spec::faststart()
        });
        let (planned, written, walked) = rig.write(&title("A longer title"), "A longer title");
        assert!(!planned.moved);
        assert_eq!(written.len(), rig.bytes.len());
        assert_eq!(walked.chunk_offsets, rig.walked.chunk_offsets);
        let before = item_bytes(&rig.bytes, &rig.walked);
        let after = item_bytes(&written, &walked);
        assert_eq!(before.len(), after.len());
        for ((id, a), (_, b)) in before.iter().zip(&after) {
            match id[..] == NAM[..] {
                true => assert_ne!(a, b),
                false => assert_eq!(a, b, "{}", String::from_utf8_lossy(id)),
            }
        }
    }
}

#[test]
fn growth_past_the_free_box_shifts_every_chunk_offset() {
    for wide in [false, true] {
        let rig = Rig::new(&Spec {
            wide,
            meta_free: 16,
            ..Spec::faststart()
        });
        let long = "A title long enough to outgrow the free box";
        let (planned, written, walked) = rig.write(&title(long), long);
        assert!(planned.moved);
        let grown = written.len() as u64 - rig.bytes.len() as u64;
        assert!(grown > 0);
        for (&x, &y) in rig.walked.chunk_offsets.iter().zip(&walked.chunk_offsets) {
            assert_eq!(y, x + grown);
        }
        chunks_follow((&rig.bytes, &rig.walked), (&written, &walked));
    }
}

#[test]
fn a_shrink_grows_the_free_box_or_moves_the_media_back() {
    for (meta_free, moved) in [(64, false), (0, true)] {
        let rig = Rig::new(&Spec {
            meta_free,
            ..Spec::faststart()
        });
        let (planned, written, walked) = rig.write(&title("S"), "S");
        assert_eq!(planned.moved, moved);
        assert_eq!(written.len() == rig.bytes.len(), !moved);
        chunks_follow((&rig.bytes, &rig.walked), (&written, &walked));
    }
}

#[test]
fn growth_is_absorbed_by_a_free_box_after_moov() {
    let rig = Rig::new(&Spec {
        meta_free: 0,
        top_free: 256,
        ..Spec::faststart()
    });
    let (planned, written, walked) = rig.write(&title("A longer title"), "A longer title");
    assert!(!planned.moved);
    assert_eq!(written.len(), rig.bytes.len());
    assert_eq!(walked.chunk_offsets, rig.walked.chunk_offsets);
}

#[test]
fn a_moov_at_the_end_grows_without_moving_the_media() {
    let rig = Rig::new(&Spec {
        moov_last: true,
        meta_free: 0,
        ..Spec::faststart()
    });
    let (planned, written, walked) = rig.write(&title("A longer title"), "A longer title");
    assert!(!planned.moved);
    assert!(written.len() > rig.bytes.len());
    assert_eq!(walked.chunk_offsets, rig.walked.chunk_offsets);
}

#[test]
fn a_wrong_shift_is_refused_as_a_payload_change() {
    let rig = Rig::new(&Spec {
        meta_free: 0,
        ..Spec::faststart()
    });
    let long = "A title long enough to move the media";
    let mut planned = plan_path(&rig.source, &title(long)).unwrap();
    assert!(planned.moved);
    let table = planned
        .plan
        .derived
        .iter()
        .find(|d| d.field == CHUNK_TABLE_FIELD)
        .unwrap()
        .range
        .clone();
    // Moves the first entry of the rewritten table one byte off.
    let mut at = 0;
    for piece in &mut planned.plan.pieces {
        let len = piece.output_len();
        if let Piece::Bytes(bytes) = piece {
            if at <= table.start && table.end <= at + len {
                let entry = (table.start - at) as usize + 16;
                let x = u32::from_be_bytes(bytes[entry..entry + 4].try_into().unwrap());
                bytes[entry..entry + 4].copy_from_slice(&(x + 1).to_be_bytes());
            }
        }
        at += len;
    }
    let refused = verify_plan(
        &rig.source,
        &planned,
        &rig.temp(),
        vec![Field::Title],
        titled(long),
    )
    .unwrap_err();
    match refused {
        Refusal::Mismatch(m) => assert_eq!(m.class, Class::PayloadChange, "{}", m.detail),
        other => panic!("expected a payload change, got {other}"),
    }
}

#[test]
fn a_file_without_a_tag_gets_udta_meta_and_ilst() {
    for moov_last in [false, true] {
        let rig = Rig::new(&Spec {
            moov_last,
            items: None,
            ..Spec::faststart()
        });
        let (planned, written, walked) = rig.write(&title("New"), "New");
        assert_eq!(planned.moved, !moov_last);
        let inserted = planned
            .plan
            .edits
            .iter()
            .filter(|e| matches!(e.op, EditOp::Insert(_)))
            .count();
        assert_eq!(inserted, 2, "the handler and the title");
        assert_eq!(item_bytes(&written, &walked).len(), 1);
        chunks_follow((&rig.bytes, &rig.walked), (&written, &walked));
    }
}

#[test]
fn a_meta_box_directly_in_moov_refuses_a_new_tag() {
    let mut spec = Spec::faststart();
    spec.items = None;
    let (ftyp, mvhd, trak) = spec.parts();
    let meta = atom(b"meta", &full(&atom(b"hdlr", &[0; 25])));
    let moov = atom(b"moov", &[mvhd, trak, meta].concat());
    let mut bytes = [ftyp.clone(), moov.clone(), atom(b"mdat", &media())].concat();
    point_tables(
        &mut bytes,
        ftyp.len(),
        (ftyp.len() + moov.len() + 8) as u64,
        false,
    );
    let dir = TempDir::new("mp4_meta");
    let path = dir.path.join("m.m4a");
    fs::write(&path, &bytes).unwrap();
    match plan_path(&path, &title("New")) {
        Err(TagsError::Layout(detail)) => assert_eq!(detail, "a meta box directly in moov"),
        other => panic!("expected a layout refusal, got {other:?}"),
    }
}

#[test]
fn edits_keep_text_encoding_integer_width_and_pair_bytes() {
    let mut spec = Spec::faststart();
    let utf16: Vec<u8> = "Song".encode_utf16().flat_map(u16::to_be_bytes).collect();
    spec.items = Some(vec![
        atom(&NAM, &data(2, &utf16)),
        atom(b"tmpo", &data(21, &[0, 120])),
        atom(b"trkn", &data(0, &[0, 0, 0, 3, 0, 12, 0, 9])),
    ]);
    let rig = Rig::new(&spec);
    let changes = vec![
        change(NAM, 0, ItemEdit::Text(vec!["Ete".to_string()])),
        change(
            *b"tmpo",
            0,
            ItemEdit::Integer {
                value: 300,
                width: 1,
            },
        ),
        change(
            *b"trkn",
            0,
            ItemEdit::Pair {
                number: 4,
                total: 12,
            },
        ),
    ];
    let intended = RawTags {
        track_no: Some("4".to_string()),
        ..titled("Ete")
    };
    let named = vec![Field::Title, Field::TrackNo];
    write_verified(&rig.source, &changes, &rig.temp(), named, intended).unwrap();
    let (written, walked) = (
        fs::read(rig.temp()).unwrap(),
        walk_path(&rig.temp()).unwrap(),
    );
    let after = item_bytes(&written, &walked);
    let utf16: Vec<u8> = "Ete".encode_utf16().flat_map(u16::to_be_bytes).collect();
    assert_eq!(after[0].1, atom(&NAM, &data(2, &utf16)));
    assert_eq!(after[1].1, atom(b"tmpo", &data(21, &300i16.to_be_bytes())));
    assert_eq!(
        after[2].1,
        atom(b"trkn", &data(0, &[0, 0, 0, 4, 0, 12, 0, 9]))
    );

    let wide = vec![change(
        *b"tmpo",
        0,
        ItemEdit::Integer {
            value: 1 << 20,
            width: 1,
        },
    )];
    assert!(matches!(
        plan_path(&rig.source, &wide),
        Err(TagsError::Change(_))
    ));
}

#[test]
fn only_the_last_atom_of_an_id_is_removed() {
    let rig = Rig::new(&Spec::faststart());
    let early = vec![change(ART, 0, ItemEdit::Remove)];
    assert!(matches!(
        plan_path(&rig.source, &early),
        Err(TagsError::Change(_))
    ));
    let planned = plan_path(&rig.source, &[change(ART, 1, ItemEdit::Remove)]).unwrap();
    assert!(planned
        .plan
        .edits
        .iter()
        .any(|e| e.op == EditOp::Remove && e.key.id == ART));
    let temp = rig.temp();
    let first = RawTags {
        artist: Some("First".to_string()),
        ..RawTags::default()
    };
    verify_plan(&rig.source, &planned, &temp, vec![Field::Artist], first).unwrap();
}

#[test]
fn a_content_credential_is_dropped_on_every_write() {
    let rig = Rig::new(&Spec {
        credential: true,
        ..Spec::faststart()
    });
    assert_eq!(rig.walked.credentials().count(), 1);
    let (planned, written, walked) = rig.write(&[], "Song");
    assert!(planned.moved);
    assert_eq!(
        planned.plan.edits.iter().map(|e| e.op).collect::<Vec<_>>(),
        vec![EditOp::Remove]
    );
    assert_eq!(walked.credentials().count(), 0);
    assert_eq!(written.len(), rig.bytes.len() - credential().len());
    chunks_follow((&rig.bytes, &rig.walked), (&written, &walked));
}

// ---- Corpus scenarios ----

const CORPUS_TITLE: &str = "Plisto corpus title";

/// Adds the M4A walker and the M4A scenarios to `registry`.
pub(crate) fn with_m4a(registry: Registry) -> Registry {
    registry
        .with_walker(Format::M4a, Box::new(Mp4))
        .with_scenario(Scenario {
            name: "m4a title edit",
            kind: ScenarioKind::Format,
            dry_run: true,
            run: title_edit,
        })
        .with_scenario(Scenario {
            name: "m4a trims",
            kind: ScenarioKind::Format,
            dry_run: true,
            run: super::trim::tests::trims,
        })
        .with_refusal(Format::M4a, super::trim::tests::trim_refusal)
}

// A title edit in the first title atom, or a new one: verifier pass, and the output is kept for a
// GUI tagger to open.
fn title_edit(ctx: &Ctx) -> Outcome {
    if Format::from_source(ctx.path) != Some(Format::M4a) {
        return Outcome::Skipped("not an m4a file".to_string());
    }
    let temp = ctx.out_path("title.m4a");
    match write_verified(
        ctx.path,
        &title(CORPUS_TITLE),
        &temp,
        vec![Field::Title],
        titled(CORPUS_TITLE),
    ) {
        Ok(_) => Outcome::Passed,
        Err(e) => Outcome::Failed(e),
    }
}

#[test]
fn the_title_scenario_passes_on_a_synthetic_m4a() {
    let root = TempDir::new("m4a_corpus");
    let out = TempDir::new("m4a_corpus_out");
    let path = root.path.join("a.m4a");
    fs::write(&path, Spec::faststart().bytes()).unwrap();
    let golden = crate::file_writes::corpus::golden::Golden::none();
    let ctx = Ctx {
        path: &path,
        folder: "m4a",
        walker: Some(&Mp4),
        refuses: None,
        out: &out.path,
        golden: &golden,
    };
    assert_eq!(title_edit(&ctx), Outcome::Passed);
    assert!(ctx.out_path("title.m4a").exists());
}
