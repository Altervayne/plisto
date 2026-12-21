use super::id3v1::{rebuild_v1, V1Change, V1Field};
use super::tags::{plan_tags, TagChanges, TagPlan};
use super::*;
use crate::audio::stream::test_media::mp3_silence;
use crate::file_writes::container::emit::emit;
use crate::file_writes::container::id3v2::credential::CREDENTIAL_MIME;
use crate::file_writes::container::id3v2::rebuild::{Change, FrameEdit};
use crate::file_writes::container::riff::tags::TagsError;
use crate::file_writes::container::{id3v2, EditOp};
use crate::file_writes::corpus::scenarios::{Ctx, Kind, Outcome, Registry, Scenario};
use crate::file_writes::corpus::TempDir;
use crate::file_writes::fuzz::{fuzz_walker, MUTATIONS, SEED};
use crate::file_writes::verify::read_back::{Field, ReadBack};
use crate::file_writes::verify::{verify, Source, Verified};
use crate::model::RawTags;
use crate::scan::{file_stats_checked, read_tags_detailed};
use crate::splice::Format;
use std::fs;
use std::path::{Path, PathBuf};
use std::sync::atomic::AtomicBool;

const NEVER: &dyn Fn() -> bool = &|| false;

// ---- Building files ----

// The frame header of mp3_silence: MPEG-1 Layer III, 128 kbps, 44.1 kHz, mono, 417 bytes.
const HEAD: [u8; 4] = [0xFF, 0xFB, 0x90, 0xC0];
const FRAME_LEN: usize = 417;
const AUDIO_FRAMES: usize = 20;

fn size_field(major: u8, n: usize) -> [u8; 4] {
    match major {
        3 => (n as u32).to_be_bytes(),
        _ => id3v2::synchsafe(n as u64).unwrap(),
    }
}

pub(super) fn frame(major: u8, id: &[u8; 4], body: &[u8]) -> Vec<u8> {
    let mut out = id.to_vec();
    out.extend_from_slice(&size_field(major, body.len()));
    out.extend_from_slice(&[0, 0]);
    out.extend_from_slice(body);
    out
}

pub(super) fn text(major: u8, id: &[u8; 4], value: &str) -> Vec<u8> {
    frame(major, id, &[&[0u8][..], value.as_bytes()].concat())
}

fn geob(major: u8, mime: &[u8]) -> Vec<u8> {
    let body = [
        &[0u8][..],
        mime,
        b"\x00c2pa\x00c2pa manifest store\x00\x01\x02\x03",
    ]
    .concat();
    frame(major, b"GEOB", &body)
}

pub(super) fn tag(major: u8, frames: &[Vec<u8>], padding: usize) -> Vec<u8> {
    let inner = frames.concat();
    let mut out = vec![b'I', b'D', b'3', major, 0, 0];
    out.extend_from_slice(&id3v2::synchsafe((inner.len() + padding) as u64).unwrap());
    out.extend_from_slice(&inner);
    out.resize(out.len() + padding, 0);
    out
}

fn frames_of(major: u8) -> Vec<Vec<u8>> {
    vec![
        text(major, b"TIT2", "Song"),
        text(major, b"TPE1", "Artist"),
        frame(major, b"PRIV", b"owner\x00\x01\x02\x03"),
        geob(major, b"application/octet-stream"),
    ]
}

// An Info frame with every Xing field and a LAME tag, its bytes made distinct so a changed byte
// shows in the hash.
fn info_frame(magic: &[u8; 4]) -> Vec<u8> {
    let mut out = HEAD.to_vec();
    out.resize(4 + 17, 0);
    out.extend_from_slice(magic);
    out.extend_from_slice(&0x0Fu32.to_be_bytes());
    out.extend_from_slice(&(AUDIO_FRAMES as u32).to_be_bytes());
    out.extend_from_slice(&((AUDIO_FRAMES * FRAME_LEN) as u32).to_be_bytes());
    out.extend((0..100u8).map(|i| i * 2));
    out.extend_from_slice(&50u32.to_be_bytes());
    out.extend_from_slice(b"LAME3.100");
    out.extend((0..27u8).map(|i| i + 1));
    out.resize(FRAME_LEN, 0);
    out
}

fn vbri_frame() -> Vec<u8> {
    let mut out = HEAD.to_vec();
    out.resize(36, 0);
    out.extend_from_slice(b"VBRI\x00\x01");
    out.resize(FRAME_LEN, 0);
    out
}

fn ape() -> Vec<u8> {
    let mut item = 4u32.to_le_bytes().to_vec();
    item.extend_from_slice(&0u32.to_le_bytes());
    item.extend_from_slice(b"Title\x00Apes");
    let size = (item.len() + 32) as u32;
    let edge = |flags: u32| {
        let mut out = b"APETAGEX".to_vec();
        for n in [2000, size, 1, flags] {
            out.extend_from_slice(&n.to_le_bytes());
        }
        out.extend_from_slice(&[0; 8]);
        out
    };
    [edge(0xA000_0000), item, edge(0x8000_0000)].concat()
}

// An ID3v1 tag holding only a title, so the scan reads the same fields from it as from a new
// ID3v2 tag of one title frame.
fn bare_v1(title: &str) -> Vec<u8> {
    let mut out = vec![0u8; 128];
    out[..3].copy_from_slice(b"TAG");
    out[3..3 + title.len()].copy_from_slice(title.as_bytes());
    out[127] = 255;
    out
}

fn v1(title: &str, track: Option<u8>) -> Vec<u8> {
    let mut out = vec![0u8; 128];
    out[..3].copy_from_slice(b"TAG");
    out[3..3 + title.len()].copy_from_slice(title.as_bytes());
    out[93..97].copy_from_slice(b"2001");
    out[97..104].copy_from_slice(b"comment");
    if let Some(n) = track {
        out[126] = n;
    }
    out[127] = 17;
    out
}

struct Parts {
    tag: Option<Vec<u8>>,
    gap: usize,
    first: Option<Vec<u8>>,
    ape: bool,
    v1: Option<Vec<u8>>,
}

impl Parts {
    fn full(major: u8) -> Self {
        Parts {
            tag: Some(tag(major, &frames_of(major), 64)),
            gap: 0,
            first: Some(info_frame(b"Info")),
            ape: true,
            v1: Some(v1("Song", Some(3))),
        }
    }

    fn bytes(&self) -> Vec<u8> {
        let mut out = self.tag.clone().unwrap_or_default();
        out.resize(out.len() + self.gap, 0);
        out.extend(self.first.iter().flatten());
        out.extend(mp3_silence(AUDIO_FRAMES));
        if self.ape {
            out.extend(ape());
        }
        out.extend(self.v1.iter().flatten());
        out
    }
}

fn title(value: &str) -> Change {
    Change {
        id: *b"TIT2",
        occurrence: 0,
        edit: FrameEdit::Text(vec![value.to_string()]),
    }
}

fn mirror(field: V1Field, value: &str) -> V1Change {
    V1Change {
        field,
        value: value.to_string(),
    }
}

fn changes(id3: Vec<Change>, v1: Vec<V1Change>) -> TagChanges {
    TagChanges {
        id3,
        v1,
        v1_raw: None,
    }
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

fn walk_path(path: &Path) -> Result<Mp3File, WalkError> {
    let mut file = File::open(path)?;
    let len = file.metadata()?.len();
    paced(|pace| walk_mp3(&mut file, len, pace))
}

fn walk_bytes(bytes: &[u8]) -> Result<Mp3File, WalkError> {
    let dir = TempDir::new("mp3_walk");
    let path = dir.path.join("w.mp3");
    fs::write(&path, bytes).unwrap();
    walk_path(&path)
}

fn unparsed_detail(result: Result<Mp3File, WalkError>) -> String {
    match result {
        Err(WalkError::Unparsed(detail)) => detail,
        other => panic!("expected unparsed, got {other:?}"),
    }
}

fn plan_path(path: &Path, changes: &TagChanges) -> Result<TagPlan, TagsError> {
    let mut file = File::open(path)?;
    paced(|pace| plan_tags(&mut file, changes, pace))
}

/// Plans `changes` on the MP3 at `source`, writes the temp at `temp` and runs the whole verifier,
/// with the scan's read-back of `named` as `intended`.
fn write_verified(
    source: &Path,
    changes: &TagChanges,
    temp: &Path,
    named: Vec<Field>,
    intended: RawTags,
) -> Result<(TagPlan, Verified), String> {
    let planned = plan_path(source, changes).map_err(|e| format!("plan: {e}"))?;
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
    let expect = ReadBack {
        before: read_tags_detailed(source).0,
        named,
        intended,
    };
    let verified = verify(
        &from,
        &planned.plan,
        &emitted,
        temp,
        &expect,
        &Mp3,
        &mut pace,
    )
    .map_err(|e| format!("refused: {e}"))?;
    Ok((planned, verified))
}

struct Rig {
    dir: TempDir,
    source: PathBuf,
    bytes: Vec<u8>,
    walked: Mp3File,
}

impl Rig {
    fn new(bytes: Vec<u8>) -> Self {
        let dir = TempDir::new("mp3");
        let source = dir.path.join("song.mp3");
        fs::write(&source, &bytes).unwrap();
        let walked = walk_path(&source).unwrap();
        Rig {
            dir,
            source,
            bytes,
            walked,
        }
    }

    // Writes `changes` through the verifier with the title read back as `title`; returns the plan,
    // the temp's bytes and its walk.
    fn write(&self, changes: &TagChanges, title: &str) -> (TagPlan, Vec<u8>, Mp3File) {
        let temp = self.dir.path.join("temp.mp3");
        let (planned, _) = write_verified(
            &self.source,
            changes,
            &temp,
            vec![Field::Title],
            titled(title),
        )
        .unwrap();
        let walked = walk_path(&temp).unwrap();
        (planned, fs::read(&temp).unwrap(), walked)
    }
}

fn bytes_of<'a>(bytes: &'a [u8], range: &Range<u64>) -> &'a [u8] {
    &bytes[range.start as usize..range.end as usize]
}

// The info frame, the audio, the APE tag and the ID3v1 tag of `after` hold the bytes of `before`.
fn body_kept(before: (&[u8], &Mp3File), after: (&[u8], &Mp3File)) {
    let ((a, wa), (b, wb)) = (before, after);
    let info = |w: &Mp3File| w.info.as_ref().map(|i| i.unit.range.clone());
    match (info(wa), info(wb)) {
        (Some(x), Some(y)) => assert_eq!(bytes_of(a, &x), bytes_of(b, &y), "info frame"),
        (x, y) => assert_eq!(x.is_some(), y.is_some()),
    }
    assert_eq!(bytes_of(a, &wa.audio), bytes_of(b, &wb.audio), "audio");
    let ape = |w: &Mp3File| w.ape.as_ref().map(|u| u.range.clone());
    if let (Some(x), Some(y)) = (ape(wa), ape(wb)) {
        assert_eq!(bytes_of(a, &x), bytes_of(b, &y), "ape");
    }
    assert_eq!(wa.ape.is_some(), wb.ape.is_some());
}

// ---- The walk ----

#[test]
fn a_full_file_walks_into_tag_frames_info_frame_audio_ape_and_v1() {
    let parts = Parts::full(3);
    let bytes = parts.bytes();
    let mp3 = walk_bytes(&bytes).unwrap();
    let tag = mp3.tag.as_ref().unwrap();
    assert_eq!(tag.major, 3);
    assert_eq!(tag.frames.len(), 4);
    let info = mp3.info.as_ref().unwrap();
    assert_eq!(info.kind, InfoKind::Info);
    assert_eq!(info.unit.range.start, tag.range.end);
    assert_eq!(info.tag_at, tag.range.end + 21);
    let encoder = info.encoder_at.unwrap() as usize;
    assert_eq!(&bytes[encoder..encoder + 4], b"LAME");
    assert_eq!(mp3.audio.start, info.unit.range.end);
    assert_eq!(
        mp3.audio.end - mp3.audio.start,
        (AUDIO_FRAMES * FRAME_LEN) as u64
    );
    let ape = mp3.ape.as_ref().unwrap();
    assert_eq!(ape.range.start, mp3.audio.end);
    assert_eq!(&bytes[ape.range.start as usize..][..8], b"APETAGEX");
    assert_eq!(
        mp3.v1.as_ref().unwrap().range,
        bytes.len() as u64 - 128..bytes.len() as u64
    );

    let layout = mp3.layout();
    let ids: Vec<String> = layout
        .units
        .iter()
        .map(|u| format!("{}/{}", u.key.path, String::from_utf8_lossy(&u.key.id)))
        .collect();
    assert_eq!(
        ids,
        [
            "id3v2/TIT2",
            "id3v2/TPE1",
            "id3v2/PRIV",
            "id3v2/GEOB",
            "mp3/Info",
            "mp3/APE",
            "mp3/TAG"
        ]
    );
    assert_eq!(layout.payload, vec![mp3.audio.clone()]);
    assert_eq!(layout.slack, vec![tag.padding.clone()]);
}

#[test]
fn bare_frames_are_all_payload_and_a_zero_gap_is_slack() {
    let parts = Parts {
        tag: Some(tag(4, &[text(4, b"TIT2", "a")], 0)),
        gap: 300,
        first: None,
        ape: false,
        v1: None,
    };
    let bytes = parts.bytes();
    let mp3 = walk_bytes(&bytes).unwrap();
    assert!(mp3.info.is_none());
    assert_eq!(mp3.gap.end - mp3.gap.start, 300);
    assert_eq!(mp3.audio, mp3.gap.end..bytes.len() as u64);
    assert_eq!(mp3.first.len, FRAME_LEN as u64);
    assert_eq!(mp3.first.sample_rate, 44_100);
    assert_eq!(mp3.layout().slack, vec![mp3.gap.clone()]);
}

#[test]
fn xing_and_vbri_first_frames_are_units() {
    for (first, kind) in [
        (info_frame(b"Xing"), InfoKind::Xing),
        (vbri_frame(), InfoKind::Vbri),
    ] {
        let parts = Parts {
            tag: None,
            gap: 0,
            first: Some(first),
            ape: false,
            v1: None,
        };
        let mp3 = walk_bytes(&parts.bytes()).unwrap();
        let info = mp3.info.unwrap();
        assert_eq!(info.kind, kind);
        assert_eq!(info.unit.range, 0..FRAME_LEN as u64);
        assert_eq!(info.encoder_at.is_some(), kind == InfoKind::Xing);
    }
}

#[test]
fn frame_headers_read_every_version() {
    let mpeg1 = frame_header(HEAD).unwrap();
    assert_eq!(
        (mpeg1.version, mpeg1.samples, mpeg1.data_at()),
        (Version::Mpeg1, 1152, 21)
    );
    // MPEG-2, 64 kbps, 22.05 kHz, padded, stereo, with a CRC.
    let mpeg2 = frame_header([0xFF, 0xF2, 0x82, 0x00]).unwrap();
    assert_eq!(mpeg2.version, Version::Mpeg2);
    assert_eq!(mpeg2.sample_rate, 22_050);
    assert_eq!(mpeg2.len, 72 * 64_000 / 22_050 + 1);
    assert_eq!(mpeg2.data_at(), 4 + 2 + 17);
    assert!(
        frame_header([0xFF, 0xFB, 0x00, 0xC0]).is_none(),
        "free format"
    );
    assert!(frame_header([0xFF, 0xFD, 0x90, 0xC0]).is_none(), "layer II");
    assert!(
        frame_header([0xFF, 0xEB, 0x90, 0xC0]).is_none(),
        "reserved version"
    );
}

#[test]
fn broken_shapes_do_not_walk() {
    let full = Parts::full(4).bytes();

    let two = [tag(3, &[text(3, b"TIT2", "a")], 0), full.clone()].concat();
    assert_eq!(unparsed_detail(walk_bytes(&two)), "two id3v2 tags");

    let mut appended = mp3_silence(4);
    let mut tail = tag(4, &[text(4, b"TIT2", "a")], 0);
    tail[5] = 0x10;
    let footer = [&b"3DI"[..], &tail[3..10]].concat();
    appended.extend(tail);
    appended.extend(footer);
    assert_eq!(unparsed_detail(walk_bytes(&appended)), "appended id3v2 tag");

    let junk = [&b"junk"[..], &mp3_silence(4)].concat();
    assert_eq!(unparsed_detail(walk_bytes(&junk)), "no frame after the tag");

    let lone = [tag(3, &[text(3, b"TIT2", "a")], 0), vec![0; 64]].concat();
    assert_eq!(unparsed_detail(walk_bytes(&lone)), "no frame after the tag");

    let mut bad_ape = full.clone();
    let footer_at = full.len() - 128 - 32;
    bad_ape[footer_at + 12..footer_at + 16].copy_from_slice(&u32::MAX.to_le_bytes());
    assert_eq!(unparsed_detail(walk_bytes(&bad_ape)), "ape tag size");

    let mut lone_frame = mp3_silence(1);
    lone_frame.extend_from_slice(&[1, 2, 3, 4, 5]);
    assert_eq!(
        unparsed_detail(walk_bytes(&lone_frame)),
        "the first frame is not followed by a frame"
    );
}

#[test]
fn the_walker_survives_the_fuzz_pass() {
    let dir = TempDir::new("mp3_fuzz");
    let scratch = dir.path.join("mutant.mp3");
    let stats = fuzz_walker(&Mp3, &Parts::full(4).bytes(), SEED, MUTATIONS, &scratch).unwrap();
    assert!(stats.parsed > 0 && stats.refused > 0, "{stats:?}");
}

// ---- Tag writes ----

#[test]
fn no_change_writes_the_file_as_it_is() {
    let rig = Rig::new(Parts::full(3).bytes());
    let (planned, written, _) = rig.write(&TagChanges::default(), "Song");
    assert!(planned.plan.edits.is_empty());
    assert!(!planned.moved);
    assert_eq!(written, rig.bytes);
}

#[test]
fn each_version_keeps_its_version_and_the_body_keeps_its_bytes() {
    for major in [3, 4] {
        let rig = Rig::new(Parts::full(major).bytes());
        let (planned, written, walked) =
            rig.write(&changes(vec![title("Retitled")], vec![]), "Retitled");
        assert_eq!(written[3], major);
        assert_eq!(walked.tag.as_ref().unwrap().major, major);
        assert!(!planned.moved, "the padding absorbs a short edit");
        assert_eq!(written.len(), rig.bytes.len());
        body_kept((&rig.bytes, &rig.walked), (&written, &walked));
        let info = |w: &Mp3File| w.info.as_ref().unwrap().unit.blake3;
        assert_eq!(
            info(&rig.walked),
            info(&walked),
            "the LAME frame is unchanged"
        );
        assert_eq!(
            walked.v1.as_ref().unwrap().blake3,
            rig.walked.v1.as_ref().unwrap().blake3,
            "no mirror change, no v1 change"
        );
    }
}

#[test]
fn a_long_edit_grows_the_tag_and_moves_the_audio() {
    let rig = Rig::new(Parts::full(4).bytes());
    let long = "x".repeat(200);
    let (planned, written, walked) = rig.write(&changes(vec![title(&long)], vec![]), &long);
    assert!(planned.moved);
    assert!(walked.audio.start > rig.walked.audio.start);
    body_kept((&rig.bytes, &rig.walked), (&written, &walked));
}

#[test]
fn the_v1_mirror_follows_when_it_can_hold_the_value() {
    let rig = Rig::new(Parts::full(3).bytes());
    let edit = changes(
        vec![title("Short")],
        vec![
            mirror(V1Field::Title, "Short"),
            mirror(V1Field::Track, "7/12"),
        ],
    );
    let (planned, written, walked) = rig.write(&edit, "Short");
    assert!(planned.left_alone.is_empty());
    let v1 = bytes_of(&written, &walked.v1.as_ref().unwrap().range);
    assert_eq!(&v1[3..8], b"Short");
    assert!(v1[8..33].iter().all(|&b| b == 0));
    assert_eq!(v1[126], 7);
    assert_eq!(&v1[93..104], b"2001comment", "the other fields stay");
    let named = planned.plan.edits.iter().filter(|e| e.key == key(V1_ID));
    assert_eq!(named.count(), 1);
}

#[test]
fn a_value_v1_cannot_hold_leaves_v1_alone() {
    let rig = Rig::new(Parts::full(3).bytes());
    let long = "y".repeat(31);
    for value in [long.as_str(), "Caf\u{e9} \u{263a}"] {
        let edit = changes(vec![title(value)], vec![mirror(V1Field::Title, value)]);
        let (planned, written, walked) = rig.write(&edit, value);
        assert_eq!(planned.left_alone, vec![mirror(V1Field::Title, value)]);
        let v1 = |b: &[u8], w: &Mp3File| bytes_of(b, &w.v1.as_ref().unwrap().range).to_vec();
        assert_eq!(v1(&written, &walked), v1(&rig.bytes, &rig.walked));
        assert!(planned.plan.edits.iter().all(|e| e.key.path == id3v2::PATH));
    }
}

#[test]
fn the_v1_rebuild_writes_latin1_to_width_and_guards_the_track_byte() {
    let mut stored = [0u8; 128];
    stored.copy_from_slice(&v1("Old", None));
    let (out, left) = rebuild_v1(
        &stored,
        &[
            mirror(V1Field::Artist, "Caf\u{e9}"),
            mirror(V1Field::Year, "2001-05-12"),
            mirror(V1Field::Track, "x"),
        ],
    );
    let out = out.unwrap();
    assert_eq!(&out[33..38], b"Caf\xE9\x00");
    assert_eq!(left.len(), 2, "a cut year and a non-number track");
    assert_eq!(&out[93..97], b"2001");

    let mut full_comment = stored;
    full_comment[97..127].copy_from_slice(&[b'c'; 30]);
    let (out, left) = rebuild_v1(&full_comment, &[mirror(V1Field::Track, "3")]);
    assert!(out.is_none(), "a 30-byte comment has no track byte");
    assert_eq!(left.len(), 1);

    let (out, left) = rebuild_v1(&stored, &[mirror(V1Field::Title, "Old")]);
    assert!(
        out.is_none() && left.is_empty(),
        "the same value changes nothing"
    );
}

#[test]
fn a_file_without_id3v2_gets_a_version_2_3_tag() {
    let parts = Parts {
        tag: None,
        gap: 0,
        first: Some(info_frame(b"Info")),
        ape: false,
        v1: Some(bare_v1("Old")),
    };
    let rig = Rig::new(parts.bytes());
    let edit = changes(vec![title("Fresh")], vec![mirror(V1Field::Title, "Fresh")]);
    let (planned, written, walked) = rig.write(&edit, "Fresh");
    assert_eq!(&written[..4], b"ID3\x03");
    assert!(planned.moved);
    assert!(planned
        .plan
        .edits
        .iter()
        .any(|e| e.key.path == id3v2::PATH && matches!(e.op, EditOp::Insert(_))));
    body_kept((&rig.bytes, &rig.walked), (&written, &walked));
    assert_eq!(
        &bytes_of(&written, &walked.v1.as_ref().unwrap().range)[3..8],
        b"Fresh"
    );
}

#[test]
fn an_ape_tag_with_no_id3v2_is_refused_before_any_temp_exists() {
    let parts = Parts {
        tag: None,
        gap: 0,
        first: None,
        ape: true,
        v1: None,
    };
    let rig = Rig::new(parts.bytes());
    let result = plan_path(&rig.source, &changes(vec![title("x")], vec![]));
    assert!(matches!(result, Err(TagsError::Layout(_))));
}

#[test]
fn a_content_credential_is_dropped_on_every_write() {
    let mut frames = frames_of(3);
    frames.push(geob(3, CREDENTIAL_MIME));
    let parts = Parts {
        tag: Some(tag(3, &frames, 64)),
        ..Parts::full(3)
    };
    let rig = Rig::new(parts.bytes());
    let (planned, _, walked) = rig.write(&TagChanges::default(), "Song");
    let removed = id3v2::key(b"GEOB", 1);
    assert_eq!(planned.plan.edits.len(), 1);
    assert_eq!(planned.plan.edits[0].key, removed);
    assert_eq!(planned.plan.edits[0].op, EditOp::Remove);
    let geobs = walked.tag.as_ref().unwrap().frames.iter();
    assert_eq!(
        geobs.filter(|f| &f.id() == b"GEOB").count(),
        1,
        "the other GEOB stays"
    );
}

#[test]
fn a_credential_before_another_geob_is_refused() {
    let mut frames = vec![text(3, b"TIT2", "Song"), geob(3, CREDENTIAL_MIME)];
    frames.push(geob(3, b"application/octet-stream"));
    let parts = Parts {
        tag: Some(tag(3, &frames, 64)),
        ..Parts::full(3)
    };
    let rig = Rig::new(parts.bytes());
    let result = plan_path(&rig.source, &TagChanges::default());
    assert!(matches!(result, Err(TagsError::Layout(_))));
}

// ---- Corpus scenarios ----

const CORPUS_TITLE: &str = "Plisto corpus title";

/// Adds the MP3 walker and the MP3 scenarios to `registry`.
pub(crate) fn with_mp3(registry: Registry) -> Registry {
    registry
        .with_walker(Format::Mp3, Box::new(Mp3))
        .with_scenario(Scenario {
            name: "mp3 title edit",
            kind: Kind::Format,
            dry_run: true,
            run: title_edit,
        })
        .with_scenario(Scenario {
            name: "mp3 trims",
            kind: Kind::Format,
            dry_run: true,
            run: super::trim::tests::trims,
        })
}

// A title edit in the first TIT2 frame, or a new one, mirrored into ID3v1 when the file has one:
// verifier pass, and the output is kept for a GUI tagger to open.
fn title_edit(ctx: &Ctx) -> Outcome {
    if Format::from_source(ctx.path) != Some(Format::Mp3) {
        return Outcome::Skipped("not an mp3 file".to_string());
    }
    let edit = changes(
        vec![title(CORPUS_TITLE)],
        vec![mirror(V1Field::Title, CORPUS_TITLE)],
    );
    let temp = ctx.out_path("title.mp3");
    match write_verified(
        ctx.path,
        &edit,
        &temp,
        vec![Field::Title],
        titled(CORPUS_TITLE),
    ) {
        Ok(_) => Outcome::Passed,
        Err(e) => Outcome::Failed(e),
    }
}

#[test]
fn the_title_scenario_passes_on_a_synthetic_mp3() {
    let root = TempDir::new("mp3_corpus");
    let out = TempDir::new("mp3_corpus_out");
    let path = root.path.join("a.mp3");
    fs::write(&path, Parts::full(4).bytes()).unwrap();
    let golden = crate::file_writes::corpus::golden::Golden::none();
    let ctx = Ctx {
        path: &path,
        folder: "mp3",
        walker: Some(&Mp3),
        refuses: None,
        out: &out.path,
        golden: &golden,
    };
    assert_eq!(title_edit(&ctx), Outcome::Passed);
    assert!(ctx.out_path("title.mp3").exists());
}
