use super::info::{InfoChange, InfoEdit};
use super::tags::{plan_tags, TagChanges, TagPlan, TagsError};
use super::*;
use crate::audio::stream::test_media::wav_bytes;
use crate::file_writes::container::emit::emit;
use crate::file_writes::container::id3v2::rebuild::{Change, FrameEdit};
use crate::file_writes::container::EditOp;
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

pub(crate) fn chunk(id: &[u8; 4], body: &[u8]) -> Vec<u8> {
    let mut out = id.to_vec();
    out.extend_from_slice(&(body.len() as u32).to_le_bytes());
    out.extend_from_slice(body);
    if body.len() % 2 == 1 {
        out.push(0);
    }
    out
}

pub(crate) fn list(kind: &[u8; 4], subs: &[Vec<u8>]) -> Vec<u8> {
    chunk(b"LIST", &[&kind[..], &subs.concat()].concat())
}

fn info_sub(id: &[u8; 4], value: &str) -> Vec<u8> {
    chunk(id, &[value.as_bytes(), b"\0"].concat())
}

pub(crate) fn riff_of(magic: &[u8; 4], chunks: &[Vec<u8>]) -> Vec<u8> {
    let body = chunks.concat();
    let mut out = magic.to_vec();
    out.extend_from_slice(&(body.len() as u32 + 4).to_le_bytes());
    out.extend_from_slice(b"WAVE");
    out.extend_from_slice(&body);
    out
}

// An ID3v2.3 tag of a Latin-1 title and artist and some padding.
fn id3_tag(title: &str) -> Vec<u8> {
    let text = |id: &[u8; 4], value: &str| {
        let body = [&[0u8][..], value.as_bytes()].concat();
        let mut out = id.to_vec();
        out.extend_from_slice(&(body.len() as u32).to_be_bytes());
        out.extend_from_slice(&[0, 0]);
        out.extend_from_slice(&body);
        out
    };
    let mut frames = [text(b"TIT2", title), text(b"TPE1", "Artist")].concat();
    frames.resize(frames.len() + 32, 0);
    let n = frames.len();
    let size = [
        (n >> 21) as u8 & 0x7F,
        (n >> 14) as u8 & 0x7F,
        (n >> 7) as u8 & 0x7F,
        n as u8 & 0x7F,
    ];
    [&b"ID3\x03\x00\x00"[..], &size, &frames].concat()
}

// The fmt and data chunks of a short PCM file.
fn pcm() -> (Vec<u8>, Vec<u8>) {
    let wav = wav_bytes(8000, 1, 800);
    (wav[12..36].to_vec(), wav[36..].to_vec())
}

// A broadcast WAV with every chunk a tag write must keep: bext, an odd-sized iXML, cue, smpl, an
// adtl list, JUNK, then an INFO list and an `id3 ` chunk when asked.
fn wav(with_info: bool, with_id3: bool) -> Vec<u8> {
    let (fmt, data) = pcm();
    let mut cue = 1u32.to_le_bytes().to_vec();
    cue.extend_from_slice(&[1, 0, 0, 0, 0, 0, 0, 0]);
    cue.extend_from_slice(b"data");
    cue.extend_from_slice(&[0; 8]);
    cue.extend_from_slice(&100u32.to_le_bytes());
    let mut smpl = vec![0u8; 28];
    smpl.extend_from_slice(&1u32.to_le_bytes());
    smpl.extend_from_slice(&[0; 4]);
    smpl.extend_from_slice(&[7; 24]);
    let mut chunks = vec![
        fmt,
        chunk(b"bext", &[b'B'; 40]),
        chunk(b"iXML", b"<BWFXML><NOTE>odd</NOTE></BWFXML>"),
        chunk(b"cue ", &cue),
        chunk(b"smpl", &smpl),
        list(b"adtl", &[chunk(b"labl", b"\x01\x00\x00\x00Mark\x00")]),
        chunk(b"JUNK", &[0; 32]),
    ];
    if with_info {
        chunks.push(list(
            b"INFO",
            &[info_sub(b"INAM", "Song"), info_sub(b"IART", "Artist")],
        ));
    }
    chunks.push(data);
    if with_id3 {
        chunks.push(chunk(b"id3 ", &id3_tag("Song")));
    }
    riff_of(b"RIFF", &chunks)
}

fn title_info(value: &str) -> InfoChange {
    InfoChange {
        id: *b"INAM",
        occurrence: 0,
        edit: InfoEdit::Text(value.to_string()),
    }
}

fn title_id3(value: &str) -> Change {
    Change {
        id: *b"TIT2",
        occurrence: 0,
        edit: FrameEdit::Text(vec![value.to_string()]),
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

fn walk_path(path: &Path) -> Result<Layout, WalkError> {
    let mut file = File::open(path)?;
    paced(|pace| Wav.walk(&mut file, pace))
}

fn plan_path(path: &Path, changes: &TagChanges) -> Result<TagPlan, TagsError> {
    let mut file = File::open(path)?;
    paced(|pace| plan_tags(&mut file, changes, pace))
}

/// Plans `changes` on the WAV at `source`, writes the temp at `temp` and runs the whole verifier,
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
        &Wav,
        &mut pace,
    )
    .map_err(|e| format!("refused: {e}"))?;
    Ok((planned, verified))
}

struct Rig {
    dir: TempDir,
    source: PathBuf,
    bytes: Vec<u8>,
    layout: Layout,
}

impl Rig {
    fn new(bytes: Vec<u8>) -> Self {
        let dir = TempDir::new("riff");
        let source = dir.path.join("song.wav");
        fs::write(&source, &bytes).unwrap();
        let layout = walk_path(&source).unwrap();
        Rig {
            dir,
            source,
            bytes,
            layout,
        }
    }

    // Writes a title edit through the verifier; returns the plan, the temp's bytes and its walk.
    fn retitle(&self, changes: &TagChanges, read_as: &str) -> (TagPlan, Vec<u8>, Layout) {
        let temp = self.dir.path.join("temp.wav");
        let (planned, _) = write_verified(
            &self.source,
            changes,
            &temp,
            vec![Field::Title],
            titled(read_as),
        )
        .unwrap();
        let layout = walk_path(&temp).unwrap();
        (planned, fs::read(&temp).unwrap(), layout)
    }
}

fn ids(layout: &Layout) -> Vec<String> {
    layout
        .units
        .iter()
        .map(|u| {
            format!(
                "{}/{}#{}",
                u.key.path,
                String::from_utf8_lossy(&u.key.id),
                u.key.occurrence
            )
        })
        .collect()
}

// The units of `after` outside `paths` equal those of `before`, in order, hash for hash.
fn kept_outside(before: &Layout, after: &Layout, paths: &[&str]) {
    let others = |layout: &Layout| -> Vec<(UnitKey, blake3::Hash)> {
        layout
            .units
            .iter()
            .filter(|u| !paths.contains(&u.key.path.as_str()))
            .map(|u| (u.key.clone(), u.blake3))
            .collect()
    };
    assert_eq!(others(before), others(after));
}

fn unit_bytes<'a>(bytes: &'a [u8], layout: &Layout, key: &UnitKey) -> &'a [u8] {
    let unit = layout
        .units
        .iter()
        .find(|u| &u.key == key)
        .expect("the unit is there");
    &bytes[unit.range.start as usize..unit.range.end as usize]
}

fn payload_hash(bytes: &[u8], layout: &Layout) -> blake3::Hash {
    let mut hasher = blake3::Hasher::new();
    for r in &layout.payload {
        hasher.update(&bytes[r.start as usize..r.end as usize]);
    }
    hasher.finalize()
}

fn unparsed_detail(result: Result<Layout, WalkError>) -> String {
    match result {
        Err(WalkError::Unparsed(detail)) => detail,
        other => panic!("expected unparsed, got {other:?}"),
    }
}

fn walk_bytes(bytes: &[u8]) -> Result<Layout, WalkError> {
    let dir = TempDir::new("riff_walk");
    let path = dir.path.join("w.wav");
    fs::write(&path, bytes).unwrap();
    walk_path(&path)
}

// ---- The walk ----

#[test]
fn every_chunk_walks_as_a_unit_payload_slack_or_a_container_of_units() {
    let rig = Rig::new(wav(true, true));
    let want = [
        "riff/fmt #0",
        "riff/bext#0",
        "riff/iXML#0",
        "riff/cue #0",
        "riff/smpl#0",
        "riff/LIST#0",
        "riff/LIST:INFO/INAM#0",
        "riff/LIST:INFO/IART#0",
        "id3v2/TIT2#0",
        "id3v2/TPE1#0",
    ];
    assert_eq!(ids(&rig.layout), want);
    let (_, data) = pcm();
    assert_eq!(rig.layout.payload.len(), 1);
    let body = &rig.layout.payload[0];
    assert_eq!(
        &rig.bytes[body.start as usize..body.end as usize],
        &data[8..]
    );
    // The JUNK body, then the id3 padding.
    assert_eq!(rig.layout.slack.len(), 2);
    assert_eq!(rig.layout.slack[0].end - rig.layout.slack[0].start, 32);
    let pads = rig
        .layout
        .derived
        .iter()
        .filter(|d| d.field == PAD_FIELD)
        .count();
    assert_eq!(pads, 3, "iXML, INAM and IART");
    let ixml = rig
        .layout
        .units
        .iter()
        .find(|u| u.key.id == b"iXML")
        .unwrap();
    assert!(rig
        .layout
        .derived
        .iter()
        .any(|d| d.field == PAD_FIELD && d.range.start == ixml.range.end));
}

#[test]
fn a_non_zero_junk_chunk_is_a_unit_and_a_two_data_file_does_not_walk() {
    let (fmt, data) = pcm();
    let junk = riff_of(
        b"RIFF",
        &[fmt.clone(), chunk(b"JUNK", b"notzero!"), data.clone()],
    );
    let layout = walk_bytes(&junk).unwrap();
    assert_eq!(ids(&layout), ["riff/fmt #0", "riff/JUNK#0"]);
    assert!(layout.slack.is_empty());

    let twice = riff_of(b"RIFF", &[fmt, data.clone(), data]);
    assert_eq!(unparsed_detail(walk_bytes(&twice)), "two data chunks");
}

#[test]
fn rf64_bw64_and_broken_sizes_do_not_walk() {
    let mut rf64 = wav(true, false);
    rf64[..4].copy_from_slice(b"RF64");
    assert_eq!(unparsed_detail(walk_bytes(&rf64)), "rf64");
    let mut bw64 = wav(true, false);
    bw64[..4].copy_from_slice(b"BW64");
    assert_eq!(unparsed_detail(walk_bytes(&bw64)), "bw64");

    let mut long = wav(false, false);
    long[4] = long[4].wrapping_add(2);
    assert!(unparsed_detail(walk_bytes(&long)).contains("past the file"));

    let trailing = [wav(false, false), vec![1, 2, 3, 4]].concat();
    assert_eq!(
        unparsed_detail(walk_bytes(&trailing)),
        "bytes after the riff chunk"
    );

    // A pad byte missing after the last odd chunk.
    let (fmt, data) = pcm();
    let mut odd = riff_of(b"RIFF", &[fmt, data, chunk(b"iXML", b"abc")]);
    odd.pop();
    let size = (odd.len() - 8) as u32;
    odd[4..8].copy_from_slice(&size.to_le_bytes());
    assert!(unparsed_detail(walk_bytes(&odd)).contains("room"));
}

#[test]
fn an_appended_only_id3_tag_is_refused() {
    let appended = [wav(true, false), id3_tag("Song")].concat();
    assert_eq!(unparsed_detail(walk_bytes(&appended)), "appended id3v2 tag");

    // Counted in the RIFF size, it is still not a chunk.
    let mut counted = appended.clone();
    let size = (counted.len() - 8) as u32;
    counted[4..8].copy_from_slice(&size.to_le_bytes());
    assert_eq!(unparsed_detail(walk_bytes(&counted)), "appended id3v2 tag");

    // A 2.4 tag with a footer, found by the footer at the end of the file.
    let mut v24 = id3_tag("Song");
    v24[3] = 4;
    v24[5] = 0x10;
    let mut footer = v24[..10].to_vec();
    footer[..3].copy_from_slice(b"3DI");
    let footed = [wav(false, false), b"\x00\x00".to_vec(), v24, footer].concat();
    assert_eq!(unparsed_detail(walk_bytes(&footed)), "appended id3v2 tag");
}

#[test]
fn the_walker_survives_the_fuzz_pass() {
    let dir = TempDir::new("riff_fuzz");
    let scratch = dir.path.join("mutant.wav");
    let stats = fuzz_walker(&Wav, &wav(true, true), SEED, MUTATIONS, &scratch).unwrap();
    assert!(stats.parsed > 0 && stats.refused > 0, "{stats:?}");
}

// ---- Tag writes ----

#[test]
fn no_change_writes_the_file_as_it_is() {
    let rig = Rig::new(wav(true, true));
    let (planned, written, _) = rig.retitle(&TagChanges::default(), "Song");
    assert!(planned.plan.edits.is_empty());
    assert_eq!(written, rig.bytes);
}

#[test]
fn a_title_edit_in_info_only_keeps_every_other_chunk() {
    let rig = Rig::new(wav(true, false));
    let changes = TagChanges {
        restore: None,
        info: vec![title_info("A new title")],
        id3: Vec::new(),
    };
    let (planned, written, layout) = rig.retitle(&changes, "A new title");
    assert_eq!(planned.plan.edits.len(), 1);
    assert!(planned.left_alone.is_empty());
    kept_outside(&rig.layout, &layout, &[INFO_PATH]);
    let inam = unit_bytes(&written, &layout, &key(INFO_PATH, b"INAM", 0));
    assert_eq!(&inam[8..], b"A new title\0");
    assert_eq!(
        payload_hash(&written, &layout),
        payload_hash(&rig.bytes, &rig.layout)
    );
    assert_eq!(layout.len, written.len() as u64);
}

#[test]
fn a_title_edit_in_id3_only_keeps_every_other_chunk() {
    let rig = Rig::new(wav(false, true));
    let changes = TagChanges {
        restore: None,
        info: Vec::new(),
        id3: vec![title_id3("Other")],
    };
    let (_, written, layout) = rig.retitle(&changes, "Other");
    kept_outside(&rig.layout, &layout, &["id3v2"]);
    let tpe1 = key("id3v2", b"TPE1", 0);
    assert_eq!(
        unit_bytes(&written, &layout, &tpe1),
        unit_bytes(&rig.bytes, &rig.layout, &tpe1)
    );
    assert_eq!(
        written.len(),
        rig.bytes.len(),
        "the tag padding absorbs the edit"
    );
    assert_eq!(
        payload_hash(&written, &layout),
        payload_hash(&rig.bytes, &rig.layout)
    );
}

#[test]
fn a_title_edit_in_both_writes_both() {
    let rig = Rig::new(wav(true, true));
    let changes = TagChanges {
        restore: None,
        info: vec![title_info("Both way")],
        id3: vec![title_id3("Both way")],
    };
    let (planned, written, layout) = rig.retitle(&changes, "Both way");
    assert_eq!(planned.plan.edits.len(), 2);
    kept_outside(&rig.layout, &layout, &[INFO_PATH, "id3v2"]);
    let inam = unit_bytes(&written, &layout, &key(INFO_PATH, b"INAM", 0));
    assert_eq!(&inam[8..], b"Both way\0");
    // The odd size of the new INAM gets a pad byte the plan names.
    let pad = planned
        .plan
        .derived
        .iter()
        .find(|d| d.field == PAD_FIELD)
        .unwrap();
    assert_eq!(
        pad.range.start,
        layout
            .units
            .iter()
            .find(|u| u.key.id == b"INAM")
            .unwrap()
            .range
            .end
    );
    assert_eq!(written[pad.range.start as usize], 0);
}

#[test]
fn a_title_info_cannot_hold_leaves_info_alone() {
    let rig = Rig::new(wav(true, true));
    let changes = TagChanges {
        restore: None,
        info: vec![title_info("Caf\u{e9}")],
        id3: vec![title_id3("Caf\u{e9}")],
    };
    let (planned, _, layout) = rig.retitle(&changes, "Caf\u{e9}");
    assert_eq!(planned.left_alone, vec![title_info("Caf\u{e9}")]);
    kept_outside(&rig.layout, &layout, &["id3v2"]);
    let info_units = |l: &Layout| -> Vec<blake3::Hash> {
        l.units
            .iter()
            .filter(|u| u.key.path == INFO_PATH)
            .map(|u| u.blake3)
            .collect()
    };
    assert_eq!(info_units(&rig.layout), info_units(&layout));
}

#[test]
fn a_file_without_tags_gets_an_info_list_and_an_id3_chunk_at_the_end() {
    let rig = Rig::new(wav(false, false));
    let changes = TagChanges {
        restore: None,
        info: vec![title_info("Fresh")],
        id3: vec![title_id3("Fresh")],
    };
    let (planned, written, layout) = rig.retitle(&changes, "Fresh");
    assert!(planned
        .plan
        .edits
        .iter()
        .all(|e| matches!(e.op, EditOp::Insert(_))));
    kept_outside(&rig.layout, &layout, &[INFO_PATH, "id3v2"]);
    let tail = &ids(&layout)[ids(&rig.layout).len()..];
    assert_eq!(tail, ["riff/LIST:INFO/INAM#0", "id3v2/TIT2#0"]);
    assert_eq!(
        &written[..rig.bytes.len()][12..],
        &rig.bytes[12..],
        "the old chunks come first"
    );
}

#[test]
fn rf64_is_refused_before_any_temp_exists() {
    for magic in [b"RF64", b"BW64"] {
        let mut bytes = wav(true, true);
        bytes[..4].copy_from_slice(magic);
        let rig_dir = TempDir::new("riff_rf64");
        let source = rig_dir.path.join("big.wav");
        fs::write(&source, &bytes).unwrap();
        let changes = TagChanges {
            restore: None,
            info: vec![title_info("x")],
            id3: Vec::new(),
        };
        let temp = rig_dir.path.join("temp.wav");
        let result = write_verified(&source, &changes, &temp, vec![Field::Title], titled("x"));
        assert!(result.unwrap_err().starts_with("plan: layout"));
        assert!(!temp.exists());
        assert_eq!(fs::read_dir(&rig_dir.path).unwrap().count(), 1);
    }
}

#[test]
fn info_and_id3_changes_that_would_renumber_or_are_not_text_are_refused() {
    let (fmt, data) = pcm();
    let twins = list(
        b"INFO",
        &[info_sub(b"ICMT", "one"), info_sub(b"ICMT", "two")],
    );
    let rig = Rig::new(riff_of(b"RIFF", &[fmt, twins, data]));
    let remove_first = TagChanges {
        restore: None,
        info: vec![InfoChange {
            id: *b"ICMT",
            occurrence: 0,
            edit: InfoEdit::Remove,
        }],
        id3: Vec::new(),
    };
    let refused = plan_path(&rig.source, &remove_first);
    assert!(matches!(refused, Err(TagsError::Change(d)) if d.contains("renumbers")));

    let readd = TagChanges {
        restore: None,
        info: vec![
            InfoChange {
                id: *b"ICMT",
                occurrence: 1,
                edit: InfoEdit::Remove,
            },
            InfoChange {
                id: *b"ICMT",
                occurrence: 2,
                edit: InfoEdit::Text("three".to_string()),
            },
        ],
        id3: Vec::new(),
    };
    let refused = plan_path(&rig.source, &readd);
    assert!(matches!(refused, Err(TagsError::Change(d)) if d.contains("both removed and added")));

    let txxx = TagChanges {
        restore: None,
        info: Vec::new(),
        id3: vec![Change {
            id: *b"TXXX",
            occurrence: 0,
            edit: FrameEdit::Text(vec!["x".to_string()]),
        }],
    };
    assert!(matches!(
        plan_path(&rig.source, &txxx),
        Err(TagsError::Change(_))
    ));
}

#[test]
fn removing_the_last_info_twin_passes_the_verifier() {
    let (fmt, data) = pcm();
    let twins = list(
        b"INFO",
        &[
            info_sub(b"INAM", "Song"),
            info_sub(b"ICMT", "one"),
            info_sub(b"ICMT", "two"),
        ],
    );
    let rig = Rig::new(riff_of(b"RIFF", &[fmt, twins, data]));
    let changes = TagChanges {
        restore: None,
        info: vec![InfoChange {
            id: *b"ICMT",
            occurrence: 1,
            edit: InfoEdit::Remove,
        }],
        id3: Vec::new(),
    };
    let temp = rig.dir.path.join("temp.wav");
    let (_, verified) =
        write_verified(&rig.source, &changes, &temp, Vec::new(), RawTags::default()).unwrap();
    assert_eq!(verified.classes.edited, 1);
    let layout = walk_path(&temp).unwrap();
    assert_eq!(
        layout.len + 12,
        rig.layout.len,
        "the removed subchunk is gone"
    );
}

// The order of a signed export: fmt, data, an odd-sized C2PA credential, INFO, then `id3 `.
pub(crate) fn credentialed() -> Vec<u8> {
    let (fmt, data) = pcm();
    let info = list(b"INFO", &[info_sub(b"INAM", "Song")]);
    let credential = chunk(&CREDENTIAL, &[0xC2; 301]);
    riff_of(
        b"RIFF",
        &[
            fmt,
            data,
            credential,
            info,
            chunk(b"id3 ", &id3_tag("Song")),
        ],
    )
}

#[test]
fn a_title_edit_drops_the_credential_as_a_removal_and_keeps_every_other_chunk() {
    let rig = Rig::new(credentialed());
    let changes = TagChanges {
        restore: None,
        info: vec![title_info("Clean")],
        id3: vec![title_id3("Clean")],
    };
    let (planned, written, layout) = rig.retitle(&changes, "Clean");
    let credential = key(PATH, &CREDENTIAL, 0);
    assert!(planned
        .plan
        .edits
        .iter()
        .any(|e| e.key == credential && e.op == EditOp::Remove));
    assert!(!layout.units.iter().any(|u| u.key == credential));
    let mut before = rig.layout.clone();
    before.units.retain(|u| u.key != credential);
    kept_outside(&before, &layout, &[INFO_PATH, "id3v2"]);
    assert_eq!(
        payload_hash(&written, &layout),
        payload_hash(&rig.bytes, &rig.layout)
    );
    assert_eq!(
        u64::from(u32::from_le_bytes(written[4..8].try_into().unwrap())) + 8,
        written.len() as u64
    );
}

#[test]
fn a_write_with_no_change_still_drops_the_credential() {
    let rig = Rig::new(credentialed());
    let (planned, written, _) = rig.retitle(&TagChanges::default(), "Song");
    assert_eq!(planned.plan.edits.len(), 1);
    assert_eq!(written.len(), rig.bytes.len() - 310);
}

#[test]
fn a_credential_geob_frame_in_the_id3_chunk_is_dropped_on_any_write() {
    let mime = crate::file_writes::container::id3v2::credential::CREDENTIAL_MIME;
    let mut tag = id3_tag("Song");
    let geob = [&[0u8][..], mime, b"\0c2pa\0store\0\x01\x02"].concat();
    let mut frame = b"GEOB".to_vec();
    frame.extend_from_slice(&(geob.len() as u32).to_be_bytes());
    frame.extend_from_slice(&[0, 0]);
    frame.extend_from_slice(&geob);
    // In place of the padding, so the tag size stays.
    let padding_at = tag.len() - 32;
    tag.truncate(padding_at);
    tag.extend_from_slice(&frame);
    let n = tag.len() - 10;
    tag[6..10].copy_from_slice(&crate::file_writes::container::id3v2::synchsafe(n as u64).unwrap());
    let (fmt, data) = pcm();
    let rig = Rig::new(riff_of(b"RIFF", &[fmt, data, chunk(b"id3 ", &tag)]));
    let (planned, written, _) = rig.retitle(&TagChanges::default(), "Song");
    let removed = crate::file_writes::container::id3v2::key(b"GEOB", 0);
    assert_eq!(planned.plan.edits.len(), 1);
    assert_eq!(planned.plan.edits[0].key, removed);
    assert!(!written.windows(mime.len()).any(|w| w == mime));
}

// ---- Corpus scenarios ----

const CORPUS_TITLE: &str = "Plisto corpus title";

/// Adds the WAV walker and the WAV scenarios to `registry`.
pub(crate) fn with_wav(registry: Registry) -> Registry {
    registry
        .with_walker(Format::Wav, Box::new(Wav))
        .with_scenario(Scenario {
            name: "title edit",
            kind: Kind::Format,
            dry_run: true,
            run: title_edit,
        })
        .with_scenario(Scenario {
            name: "trims",
            kind: Kind::Format,
            dry_run: true,
            run: super::trim::tests::trims,
        })
}

// A title edit in every tag the file has, or in a new `id3 ` chunk when it has none: verifier
// pass, and the output is kept for a GUI tagger to open.
fn title_edit(ctx: &Ctx) -> Outcome {
    if Format::from_source(ctx.path) != Some(Format::Wav) {
        return Outcome::Skipped("not a wav file".to_string());
    }
    let riff = match File::open(ctx.path)
        .map_err(WalkError::from)
        .and_then(|mut f| {
            let len = f.metadata()?.len();
            paced(|pace| walk_riff(&mut f, len, pace))
        }) {
        Ok(riff) => riff,
        Err(e) => return Outcome::Failed(format!("does not walk: {e:?}")),
    };
    let mut changes = TagChanges::default();
    if riff.info().is_some() {
        changes.info.push(title_info(CORPUS_TITLE));
    }
    if riff.id3().is_some() || riff.info().is_none() {
        changes.id3.push(title_id3(CORPUS_TITLE));
    }
    let temp = ctx.out_path("title.wav");
    match write_verified(
        ctx.path,
        &changes,
        &temp,
        vec![Field::Title],
        titled(CORPUS_TITLE),
    ) {
        Ok(_) => Outcome::Passed,
        Err(e) => Outcome::Failed(e),
    }
}

#[test]
fn the_title_scenario_passes_on_a_synthetic_wav() {
    let root = TempDir::new("riff_corpus");
    let out = TempDir::new("riff_corpus_out");
    let path = root.path.join("a.wav");
    fs::write(&path, wav(true, true)).unwrap();
    let golden = crate::file_writes::corpus::golden::Golden::none();
    let ctx = Ctx {
        path: &path,
        folder: "wav",
        walker: Some(&Wav),
        refuses: None,
        out: &out.path,
        golden: &golden,
    };
    assert_eq!(title_edit(&ctx), Outcome::Passed);
    assert!(ctx.out_path("title.wav").exists());
}
