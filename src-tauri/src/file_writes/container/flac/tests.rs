use super::tags::{plan_tags, TagPlan};
use super::*;
use crate::audio::stream::test_media::flac_bytes;
use crate::file_writes::container::emit::emit;
use crate::file_writes::container::id3v2::rebuild::GROW_PADDING;
use crate::file_writes::container::riff::tags::TagsError;
use crate::file_writes::container::vorbis::{self, Change, CommentEdit, RAW, VENDOR};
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

fn block(kind: u8, last: bool, body: &[u8]) -> Vec<u8> {
    let mut out = block_header(kind, last, body.len() as u64)
        .unwrap()
        .to_vec();
    out.extend_from_slice(body);
    out
}

fn entry(text: &[u8]) -> Vec<u8> {
    [&(text.len() as u32).to_le_bytes()[..], text].concat()
}

fn comment_body(entries: &[&[u8]]) -> Vec<u8> {
    let mut out = entry(b"reference libFLAC 1.4.3 20230623");
    out.extend_from_slice(&(entries.len() as u32).to_le_bytes());
    for e in entries {
        out.extend(entry(e));
    }
    out
}

// A front cover JPEG picture block body.
fn picture_body() -> Vec<u8> {
    let field = |b: &[u8]| [&(b.len() as u32).to_be_bytes()[..], b].concat();
    let mut out = 3u32.to_be_bytes().to_vec();
    out.extend(field(b"image/jpeg"));
    out.extend(field(b"Front"));
    for n in [1u32, 1, 24, 0] {
        out.extend_from_slice(&n.to_be_bytes());
    }
    out.extend(field(&[0xFF, 0xD8, 0xFF, 0xE0, 1, 2, 3, 4, 0xFF, 0xD9]));
    out
}

// A one-track cue sheet: track 1 at 0 with one index, then the lead-out.
fn cuesheet_body() -> Vec<u8> {
    let mut out = vec![0u8; 128];
    out.extend_from_slice(&88_200u64.to_be_bytes());
    out.push(0x80);
    out.extend_from_slice(&[0; 258]);
    out.push(2);
    out.extend_from_slice(&0u64.to_be_bytes());
    out.push(1);
    out.extend_from_slice(&[0; 12 + 1 + 13]);
    out.push(1);
    out.extend_from_slice(&0u64.to_be_bytes());
    out.extend_from_slice(&[1, 0, 0, 0]);
    out.extend_from_slice(&256u64.to_be_bytes());
    out.push(170);
    out.extend_from_slice(&[0; 12 + 1 + 13]);
    out.push(0);
    out
}

// The STREAMINFO body and the frames of a short real FLAC.
fn stream() -> (Vec<u8>, Vec<u8>) {
    let plain = flac_bytes(4, 64);
    (plain[8..42].to_vec(), plain[42..].to_vec())
}

const ENTRIES: [&[u8]; 6] = [
    b"TITLE=Song",
    b"ARTIST=One",
    b"ARTIST=Two",
    b"album=Lower",
    b"NOEQUALSIGN",
    b"DATE=2001",
];

// A FLAC with every block a tag write must keep: SEEKTABLE, the comment when asked, APPLICATION,
// PICTURE, CUESHEET, then PADDING of `padding` bytes when given, behind an ID3v2 tag when asked.
fn flac(id3: bool, with_comment: bool, padding: Option<usize>) -> Vec<u8> {
    let (info, frames) = stream();
    let mut seek = 0u64.to_be_bytes().to_vec();
    seek.extend_from_slice(&0u64.to_be_bytes());
    seek.extend_from_slice(&64u16.to_be_bytes());
    let mut blocks = vec![(STREAMINFO, info), (3, seek)];
    if with_comment {
        blocks.push((VORBIS_COMMENT, comment_body(&ENTRIES)));
    }
    blocks.push((2, b"PLSTapplication data".to_vec()));
    blocks.push((6, picture_body()));
    blocks.push((5, cuesheet_body()));
    if let Some(n) = padding {
        blocks.push((PADDING, vec![0; n]));
    }
    let mut out = match id3 {
        true => id3_tag(),
        false => Vec::new(),
    };
    out.extend_from_slice(MARKER);
    let n = blocks.len();
    for (i, (kind, body)) in blocks.into_iter().enumerate() {
        out.extend(block(kind, i + 1 == n, &body));
    }
    out.extend(frames);
    out
}

// An ID3v2.3 tag of one TIT2 frame and some padding.
fn id3_tag() -> Vec<u8> {
    let mut frame = b"TIT2".to_vec();
    frame.extend_from_slice(&5u32.to_be_bytes());
    frame.extend_from_slice(&[0, 0, 0]);
    frame.extend_from_slice(b"Tag1");
    frame.resize(frame.len() + 16, 0);
    let size = frame.len() as u8;
    [&b"ID3\x03\x00\x00\x00\x00\x00"[..], &[size], &frame].concat()
}

fn text(key: &[u8], occurrence: u32, value: &str) -> Change {
    Change {
        key: key.to_vec(),
        occurrence,
        edit: CommentEdit::Text(value.to_string()),
    }
}

fn remove(key: &[u8], occurrence: u32) -> Change {
    Change {
        key: key.to_vec(),
        occurrence,
        edit: CommentEdit::Remove,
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
    paced(|pace| Flac.walk(&mut file, pace))
}

fn walk_file(path: &Path) -> FlacFile {
    let mut file = File::open(path).unwrap();
    let len = file.metadata().unwrap().len();
    paced(|pace| walk_flac(&mut file, len, pace)).unwrap()
}

fn plan_path(path: &Path, changes: &[Change]) -> Result<TagPlan, TagsError> {
    let mut file = File::open(path)?;
    paced(|pace| plan_tags(&mut file, changes, pace))
}

/// Plans `changes` on the FLAC at `source`, writes the temp at `temp` and runs the whole verifier,
/// with the scan's read-back of `named` as `intended`.
fn write_verified(
    source: &Path,
    changes: &[Change],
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
        &Flac,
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
        let dir = TempDir::new("flac");
        let source = dir.path.join("song.flac");
        fs::write(&source, &bytes).unwrap();
        let layout = walk_path(&source).unwrap();
        Rig {
            dir,
            source,
            bytes,
            layout,
        }
    }

    // Writes `changes` through the verifier with the title read back as `title`; returns the plan,
    // the temp's bytes and its walk.
    fn write(&self, changes: &[Change], title: &str) -> (TagPlan, Verified, Vec<u8>, FlacFile) {
        self.write_reading(changes, vec![Field::Title], titled(title))
    }

    fn write_reading(
        &self,
        changes: &[Change],
        named: Vec<Field>,
        intended: RawTags,
    ) -> (TagPlan, Verified, Vec<u8>, FlacFile) {
        let temp = self.dir.path.join("temp.flac");
        let (planned, verified) =
            write_verified(&self.source, changes, &temp, named, intended).unwrap();
        let walked = walk_file(&temp);
        (planned, verified, fs::read(&temp).unwrap(), walked)
    }
}

fn ids(layout: &Layout) -> Vec<String> {
    layout
        .units
        .iter()
        .map(|u| {
            let id = match u.key.path.as_str() {
                PATH => u.key.id[0].to_string(),
                _ => String::from_utf8_lossy(&u.key.id).into_owned(),
            };
            format!("{}/{id}#{}", u.key.path, u.key.occurrence)
        })
        .collect()
}

// The units of `after` outside the comment equal those of `before`, in order, hash for hash.
fn blocks_kept(before: &Layout, after: &Layout) {
    let others = |layout: &Layout| -> Vec<(UnitKey, blake3::Hash)> {
        layout
            .units
            .iter()
            .filter(|u| u.key.path != vorbis::PATH)
            .map(|u| (u.key.clone(), u.blake3))
            .collect()
    };
    assert_eq!(others(before), others(after));
}

fn bytes_of<'a>(bytes: &'a [u8], range: &Range<u64>) -> &'a [u8] {
    &bytes[range.start as usize..range.end as usize]
}

fn unit_bytes<'a>(bytes: &'a [u8], layout: &Layout, key: &UnitKey) -> &'a [u8] {
    let unit = layout
        .units
        .iter()
        .find(|u| &u.key == key)
        .expect("the unit is there");
    bytes_of(bytes, &unit.range)
}

fn unparsed_detail(result: Result<Layout, WalkError>) -> String {
    match result {
        Err(WalkError::Unparsed(detail)) => detail,
        other => panic!("expected unparsed, got {other:?}"),
    }
}

fn walk_bytes(bytes: &[u8]) -> Result<Layout, WalkError> {
    let dir = TempDir::new("flac_walk");
    let path = dir.path.join("w.flac");
    fs::write(&path, bytes).unwrap();
    walk_path(&path)
}

// The flags and types of the blocks, in order.
fn shape(flac: &FlacFile) -> Vec<(u8, bool)> {
    flac.blocks.iter().map(|b| (b.kind, b.last)).collect()
}

// ---- The walk ----

#[test]
fn every_block_walks_as_a_unit_slack_or_a_comment_of_units() {
    let rig = Rig::new(flac(false, true, Some(64)));
    let want = [
        "flac/meta/0#0",
        "flac/meta/3#0",
        "vorbis/=vendor#0",
        "vorbis/TITLE#0",
        "vorbis/ARTIST#0",
        "vorbis/ARTIST#1",
        "vorbis/album#0",
        "vorbis/=raw#0",
        "vorbis/DATE#0",
        "flac/meta/2#0",
        "flac/meta/6#0",
        "flac/meta/5#0",
    ];
    assert_eq!(ids(&rig.layout), want);
    let (info, frames) = stream();
    assert_eq!(
        unit_bytes(&rig.bytes, &rig.layout, &key(STREAMINFO, 0)),
        &info[..]
    );
    assert_eq!(rig.layout.payload.len(), 1);
    assert_eq!(bytes_of(&rig.bytes, &rig.layout.payload[0]), &frames[..]);
    assert_eq!(rig.layout.slack.len(), 1);
    assert_eq!(rig.layout.slack[0].end - rig.layout.slack[0].start, 64);
    let headers = rig
        .layout
        .derived
        .iter()
        .filter(|d| d.field == BLOCK_HEADER_FIELD)
        .count();
    assert_eq!(headers, 7);
    assert!(rig
        .layout
        .derived
        .iter()
        .any(|d| d.field == vorbis::COUNT_FIELD));
}

#[test]
fn a_leading_id3_tag_is_one_unit_and_nonzero_padding_is_a_block_unit() {
    let rig = Rig::new(flac(true, true, None));
    assert_eq!(ids(&rig.layout)[0], "flac/id3v2#0");
    assert_eq!(rig.layout.units[0].range, 0..id3_tag().len() as u64);

    let (info, frames) = stream();
    let mut bytes = MARKER.to_vec();
    bytes.extend(block(STREAMINFO, false, &info));
    bytes.extend(block(PADDING, true, b"notzero"));
    bytes.extend(frames);
    let layout = walk_bytes(&bytes).unwrap();
    assert_eq!(ids(&layout), ["flac/meta/0#0", "flac/meta/1#0"]);
    assert!(layout.slack.is_empty());
}

#[test]
fn broken_shapes_do_not_walk() {
    let (info, frames) = stream();
    let file = |blocks: &[Vec<u8>], tail: &[u8]| [&MARKER[..], &blocks.concat(), tail].concat();
    let comment = comment_body(&[b"TITLE=a"]);
    let two = file(
        &[
            block(STREAMINFO, false, &info),
            block(VORBIS_COMMENT, false, &comment),
            block(VORBIS_COMMENT, true, &comment),
        ],
        &frames,
    );
    assert_eq!(
        unparsed_detail(walk_bytes(&two)),
        "two vorbis comment blocks"
    );

    let first = file(&[block(3, true, &[0; 18])], &frames);
    assert_eq!(
        unparsed_detail(walk_bytes(&first)),
        "the first block is not streaminfo"
    );

    let mut past = file(&[block(STREAMINFO, true, &info)], &frames);
    past[5] = 0x10;
    assert_eq!(
        unparsed_detail(walk_bytes(&past)),
        "block runs past the file"
    );

    let no_sync = file(&[block(STREAMINFO, true, &info)], b"garbage after");
    assert_eq!(
        unparsed_detail(walk_bytes(&no_sync)),
        "no frame after the metadata"
    );

    let invalid = file(
        &[block(STREAMINFO, false, &info), block(INVALID, true, &[])],
        &frames,
    );
    assert_eq!(unparsed_detail(walk_bytes(&invalid)), "invalid block type");

    // A comment whose count promises more entries than its block holds.
    let mut short = comment_body(&[b"TITLE=a"]);
    let count_at = short.len() - 15;
    short[count_at] = 2;
    let bad = file(
        &[
            block(STREAMINFO, false, &info),
            block(VORBIS_COMMENT, true, &short),
        ],
        &frames,
    );
    assert_eq!(unparsed_detail(walk_bytes(&bad)), "short comment length");

    assert_eq!(unparsed_detail(walk_bytes(b"OggS....")), "not a flac file");
}

#[test]
fn the_walker_survives_the_fuzz_pass() {
    let dir = TempDir::new("flac_fuzz");
    let scratch = dir.path.join("mutant.flac");
    let stats = fuzz_walker(
        &Flac,
        &flac(true, true, Some(32)),
        SEED,
        MUTATIONS,
        &scratch,
    )
    .unwrap();
    assert!(stats.parsed > 0 && stats.refused > 0, "{stats:?}");
}

// ---- Tag writes ----

#[test]
fn no_change_writes_the_file_as_it_is() {
    let rig = Rig::new(flac(true, true, Some(64)));
    let (planned, _, written, _) = rig.write(&[], "Song");
    assert!(planned.plan.edits.is_empty());
    assert!(!planned.moved);
    assert_eq!(written, rig.bytes);
}

#[test]
fn a_short_edit_takes_its_room_from_the_padding() {
    let rig = Rig::new(flac(false, true, Some(64)));
    let (planned, verified, written, walked) =
        rig.write(&[text(b"TITLE", 0, "A longer title")], "A longer title");
    assert!(!planned.moved);
    assert_eq!(written.len(), rig.bytes.len());
    assert_eq!(verified.classes.edited, 1);
    assert_eq!(verified.classes.slack, 1);
    let layout = walked.layout();
    blocks_kept(&rig.layout, &layout);
    assert_eq!(
        layout.payload, rig.layout.payload,
        "the frames keep their offset"
    );
    assert_eq!(layout.slack[0].end - layout.slack[0].start, 64 - 10);
    let title = unit_bytes(&written, &layout, &vorbis::key(b"TITLE", 0));
    assert_eq!(&title[4..], b"TITLE=A longer title");

    // Every block but the comment and the padding is byte-identical, header included.
    let source = walk_file(&rig.source);
    let whole = |flac: &FlacFile, bytes: &[u8]| -> Vec<Vec<u8>> {
        flac.blocks
            .iter()
            .filter(|b| matches!(b.body, Body::Unit(_)))
            .map(|b| bytes_of(bytes, &b.range).to_vec())
            .collect()
    };
    assert_eq!(whole(&source, &rig.bytes), whole(&walked, &written));
    assert_eq!(shape(&source), shape(&walked));
}

#[test]
fn a_long_edit_with_no_padding_moves_the_frames_and_adds_padding() {
    let rig = Rig::new(flac(false, true, None));
    let long = "A title long enough that no padding could ever hold it";
    let (planned, _, written, walked) = rig.write(&[text(b"TITLE", 0, long)], long);
    assert!(planned.moved);
    let growth = (long.len() - "Song".len()) as u64;
    assert_eq!(
        written.len() as u64,
        rig.bytes.len() as u64 + growth + BLOCK_HEADER_LEN + GROW_PADDING
    );
    let layout = walked.layout();
    blocks_kept(&rig.layout, &layout);
    let (_, frames) = stream();
    assert_eq!(bytes_of(&written, &layout.payload[0]), &frames[..]);
    assert_eq!(
        layout.payload[0].start,
        rig.layout.payload[0].start + growth + BLOCK_HEADER_LEN + GROW_PADDING
    );
    // The CUESHEET loses the last-block flag to the new padding block.
    let kinds = shape(&walked);
    assert_eq!(kinds[kinds.len() - 2], (5, false));
    assert_eq!(kinds[kinds.len() - 1], (PADDING, true));
}

#[test]
fn a_long_edit_past_small_padding_grows_it() {
    let rig = Rig::new(flac(false, true, Some(8)));
    let long = "Longer than eight bytes of padding";
    let (planned, _, _, walked) = rig.write(&[text(b"TITLE", 0, long)], long);
    assert!(planned.moved);
    let layout = walked.layout();
    assert_eq!(layout.slack[0].end - layout.slack[0].start, GROW_PADDING);
    blocks_kept(&rig.layout, &layout);
}

#[test]
fn padding_used_to_the_byte_goes_and_the_block_before_it_ends_the_metadata() {
    let rig = Rig::new(flac(false, true, Some(16)));
    // The title grows by the padding body and its header.
    let exact = format!("Song{}", "x".repeat(16 + 4));
    let (planned, _, written, walked) = rig.write(&[text(b"TITLE", 0, &exact)], &exact);
    assert!(!planned.moved);
    assert_eq!(written.len(), rig.bytes.len());
    assert!(walked.blocks.iter().all(|b| b.kind != PADDING));
    assert_eq!(shape(&walked).last(), Some(&(5, true)));
}

#[test]
fn twins_lowercase_keys_and_raw_entries_keep_their_bytes() {
    let rig = Rig::new(flac(false, true, Some(64)));
    let changes = [text(b"ARTIST", 1, "Second"), text(b"album", 0, "Other")];
    let (_, verified, written, walked) = rig.write_reading(
        &changes,
        vec![Field::Album],
        RawTags {
            album: Some("Other".to_string()),
            ..RawTags::default()
        },
    );
    assert_eq!(verified.classes.edited, 2);
    let layout = walked.layout();
    for key in [
        vorbis::key(VENDOR, 0),
        vorbis::key(b"TITLE", 0),
        vorbis::key(b"ARTIST", 0),
        vorbis::key(RAW, 0),
        vorbis::key(b"DATE", 0),
    ] {
        assert_eq!(
            unit_bytes(&written, &layout, &key),
            unit_bytes(&rig.bytes, &rig.layout, &key)
        );
    }
    let album = unit_bytes(&written, &layout, &vorbis::key(b"album", 0));
    assert_eq!(&album[4..], b"album=Other");
    assert!(
        layout.units.iter().all(|u| u.key.id != b"ALBUM"),
        "the key keeps its case"
    );
}

#[test]
fn removing_the_last_twin_passes_and_an_earlier_one_is_refused() {
    let rig = Rig::new(flac(false, true, Some(64)));
    let (_, verified, _, walked) = rig.write(&[remove(b"ARTIST", 1)], "Song");
    assert_eq!(verified.classes.edited, 1);
    let artists = walked
        .comment()
        .unwrap()
        .entries
        .iter()
        .filter(|u| u.key.id == b"ARTIST")
        .count();
    assert_eq!(artists, 1);

    let refused = |changes: &[Change]| match plan_path(&rig.source, changes) {
        Err(TagsError::Change(detail)) => detail,
        other => panic!("expected a refused change, got {other:?}"),
    };
    assert!(refused(&[remove(b"ARTIST", 0)]).contains("renumbers"));
    assert!(refused(&[remove(b"ARTIST", 1), text(b"ARTIST", 2, "x")]).contains("both removed"));
    assert!(refused(&[text(b"ARTIST", 3, "x")]).contains("next entry"));
    assert!(refused(&[text(RAW, 0, "x")]).contains("no key"));
    assert!(refused(&[text(b"BAD=KEY", 0, "x")]).contains("not a comment key"));
    assert!(refused(&[remove(b"GENRE", 0)]).contains("not in the comment"));
}

#[test]
fn a_raw_entry_can_be_put_back_from_its_bytes() {
    let rig = Rig::new(flac(false, true, Some(64)));
    let back = Change {
        key: b"DATE".to_vec(),
        occurrence: 0,
        edit: CommentEdit::Raw(entry(b"DATE=1999")),
    };
    let (planned, _, _, _) = rig.write_reading(
        &[back],
        vec![Field::Year],
        RawTags {
            year: Some("1999".to_string()),
            ..RawTags::default()
        },
    );
    assert!(matches!(planned.plan.edits[0].op, EditOp::Replace(_)));
    let wrong = Change {
        key: b"DATE".to_vec(),
        occurrence: 0,
        edit: CommentEdit::Raw(entry(b"TITLE=1999")),
    };
    assert!(matches!(
        plan_path(&rig.source, &[wrong]),
        Err(TagsError::Change(_))
    ));
}

#[test]
fn a_file_without_a_comment_gets_one_after_streaminfo() {
    let rig = Rig::new(flac(true, false, Some(64)));
    let (planned, _, _, walked) = rig.write(&[text(b"TITLE", 0, "Fresh")], "Fresh");
    assert!(planned
        .plan
        .edits
        .iter()
        .all(|e| matches!(e.op, EditOp::Insert(_))));
    assert_eq!(planned.plan.edits.len(), 2, "the vendor and the title");
    assert_eq!(walked.blocks[1].kind, VORBIS_COMMENT);
    blocks_kept(&rig.layout, &walked.layout());
    assert!(!planned.moved);
}

#[test]
fn two_comment_blocks_are_refused_before_any_temp_exists() {
    let (info, frames) = stream();
    let comment = comment_body(&[b"TITLE=a"]);
    let bytes = [
        &MARKER[..],
        &block(STREAMINFO, false, &info),
        &block(VORBIS_COMMENT, false, &comment),
        &block(VORBIS_COMMENT, true, &comment),
        &frames,
    ]
    .concat();
    let dir = TempDir::new("flac_two");
    let source = dir.path.join("two.flac");
    fs::write(&source, &bytes).unwrap();
    let temp = dir.path.join("temp.flac");
    let result = write_verified(
        &source,
        &[text(b"TITLE", 0, "x")],
        &temp,
        vec![Field::Title],
        titled("x"),
    );
    assert!(result.unwrap_err().starts_with("plan: layout"));
    assert!(!temp.exists());
}

// ---- Corpus scenarios ----

const CORPUS_TITLE: &str = "Plisto corpus title";

/// Adds the FLAC walker and the FLAC scenarios to `registry`.
pub(crate) fn with_flac(registry: Registry) -> Registry {
    registry
        .with_walker(Format::Flac, Box::new(Flac))
        .with_scenario(Scenario {
            name: "flac title edit",
            kind: Kind::Format,
            dry_run: true,
            run: title_edit,
        })
        .with_scenario(Scenario {
            name: "flac trims",
            kind: Kind::Format,
            dry_run: true,
            run: super::trim::tests::trims,
        })
}

// A title edit in the comment's first title entry, whatever its case, or a new TITLE entry when
// there is none: verifier pass, and the output is kept for a GUI tagger to open.
fn title_edit(ctx: &Ctx) -> Outcome {
    if Format::from_source(ctx.path) != Some(Format::Flac) {
        return Outcome::Skipped("not a flac file".to_string());
    }
    let flac = match File::open(ctx.path)
        .map_err(WalkError::from)
        .and_then(|mut f| {
            let len = f.metadata()?.len();
            paced(|pace| walk_flac(&mut f, len, pace))
        }) {
        Ok(flac) => flac,
        Err(e) => return Outcome::Failed(format!("does not walk: {e:?}")),
    };
    let key = flac
        .comment()
        .and_then(|c| {
            c.entries
                .iter()
                .find(|u| u.key.id.eq_ignore_ascii_case(b"TITLE"))
        })
        .map_or(b"TITLE".to_vec(), |u| u.key.id.clone());
    let temp = ctx.out_path("title.flac");
    match write_verified(
        ctx.path,
        &[text(&key, 0, CORPUS_TITLE)],
        &temp,
        vec![Field::Title],
        titled(CORPUS_TITLE),
    ) {
        Ok(_) => Outcome::Passed,
        Err(e) => Outcome::Failed(e),
    }
}

#[test]
fn the_title_scenario_passes_on_a_synthetic_flac() {
    let root = TempDir::new("flac_corpus");
    let out = TempDir::new("flac_corpus_out");
    let path = root.path.join("a.flac");
    fs::write(&path, flac(false, true, Some(64))).unwrap();
    let golden = crate::file_writes::corpus::golden::Golden::none();
    let ctx = Ctx {
        path: &path,
        folder: "flac",
        walker: Some(&Flac),
        refuses: None,
        out: &out.path,
        golden: &golden,
    };
    assert_eq!(title_edit(&ctx), Outcome::Passed);
    assert!(ctx.out_path("title.flac").exists());
}
