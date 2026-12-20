use super::frame::{pick_encoding, text_body, LATIN1, UTF16, UTF16BE, UTF8};
use super::rebuild::{rebuild, Change, FrameEdit, RebuildError, Rebuilt, GROW_PADDING};
use super::*;
use crate::audio::stream::test_media::mp3_silence;
use crate::file_writes::container::emit::emit;
use crate::file_writes::container::{EditOp, Expect, Piece, WritePlan};
use crate::file_writes::corpus::TempDir;
use crate::file_writes::fuzz::{fuzz_walker, MUTATIONS, SEED};
use crate::file_writes::verify::read_back::{Field, ReadBack};
use crate::file_writes::verify::{check_plan, verify, Source, Verified, Walk};
use crate::model::RawTags;
use crate::scan::{file_stats_checked, read_tags_detailed};
use std::fs::{self, File};
use std::path::PathBuf;
use std::sync::atomic::AtomicBool;

const NEVER: &dyn Fn() -> bool = &|| false;

// ---- Building tags ----

fn size_field(major: u8, n: usize) -> [u8; 4] {
    match major {
        3 => (n as u32).to_be_bytes(),
        _ => [
            (n >> 21) as u8 & 0x7F,
            (n >> 14) as u8 & 0x7F,
            (n >> 7) as u8 & 0x7F,
            n as u8 & 0x7F,
        ],
    }
}

fn frame(major: u8, id: &[u8; 4], flags: [u8; 2], body: &[u8]) -> Vec<u8> {
    let mut out = id.to_vec();
    out.extend_from_slice(&size_field(major, body.len()));
    out.extend_from_slice(&flags);
    out.extend_from_slice(body);
    out
}

fn text(major: u8, id: &[u8; 4], value: &str) -> Vec<u8> {
    let body = [&[LATIN1][..], value.as_bytes()].concat();
    frame(major, id, [0, 0], &body)
}

fn tag_with(major: u8, flags: u8, inner: &[u8], padding: usize) -> Vec<u8> {
    let mut out = vec![b'I', b'D', b'3', major, 0, flags];
    out.extend_from_slice(&size_field(4, inner.len() + padding));
    out.extend_from_slice(inner);
    out.resize(out.len() + padding, 0);
    out
}

fn tag(major: u8, frames: &[Vec<u8>], padding: usize) -> Vec<u8> {
    tag_with(major, 0, &frames.concat(), padding)
}

// A tag of every kind of frame a stamp must leave alone, with twins of TXXX, COMM and USLT.
fn rich_frames(major: u8) -> Vec<Vec<u8>> {
    let genres: &[u8] = match major {
        3 => b"\x00(17)Rock",
        _ => b"\x00Rock\x00Pop",
    };
    vec![
        text(major, b"TIT2", "Song"),
        text(major, b"TPE1", "Artist"),
        frame(major, b"TXXX", [0, 0], b"\x00MusicBrainz Album Id\x00abc"),
        frame(major, b"TXXX", [0, 0], b"\x00MusicBrainz Album Id\x00def"),
        frame(major, b"COMM", [0, 0], b"\x00eng\x00first"),
        frame(major, b"COMM", [0, 0], b"\x00eng\x00second"),
        frame(major, b"USLT", [0, 0], b"\x00eng\x00line one"),
        frame(major, b"USLT", [0, 0], b"\x00deu\x00Zeile eins"),
        frame(major, b"POPM", [0, 0], b"a@b.c\x00\xC4\x00\x00\x00\x07"),
        frame(major, b"PRIV", [0, 0], b"owner\x00\x01\x02\x03"),
        frame(
            major,
            b"GEOB",
            [0, 0],
            b"\x00application/octet-stream\x00cue\x00Serato\x00\x09\x08",
        ),
        frame(
            major,
            b"APIC",
            [0, 0],
            b"\x00image/png\x00\x03\x00\x89PNG\r\n\x1a\n\x00\x00",
        ),
        frame(major, b"TCON", [0, 0], genres),
    ]
}

fn rich(major: u8) -> Vec<u8> {
    tag(major, &rich_frames(major), 64)
}

fn with_audio(tag: &[u8]) -> Vec<u8> {
    [tag, &mp3_silence(20)].concat()
}

fn title(value: &str) -> Change {
    Change {
        id: *b"TIT2",
        occurrence: 0,
        edit: FrameEdit::Text(vec![value.to_string()]),
    }
}

fn change(id: &[u8; 4], occurrence: u32, edit: FrameEdit) -> Change {
    Change {
        id: *id,
        occurrence,
        edit,
    }
}

// ---- A file of a leading tag then audio ----

// The tag at the head, then audio. A file with no leading tag is all audio, unless a tag is
// appended after it, which is refused.
struct TagFile;

impl Walk for TagFile {
    fn walk(&self, file: &mut File, pace: &mut Pace) -> Result<Layout, WalkError> {
        let len = file.metadata()?.len();
        let mut layout = Layout {
            len,
            units: Vec::new(),
            payload: Vec::new(),
            slack: Vec::new(),
            derived: Vec::new(),
            chunk_offsets: Vec::new(),
        };
        let mut magic = [0u8; 3];
        let leading = len >= 3 && {
            read_at(file, 0, &mut magic)?;
            &magic == b"ID3"
        };
        let start = match leading {
            true => {
                let tag = walk_tag(file, 0, len, pace)?;
                tag.add_to(&mut layout);
                tag.range.end
            }
            false if footer_ends_at(file, len)? => {
                return Err(WalkError::Unparsed("appended tag".to_string()));
            }
            false => 0,
        };
        if start < len {
            layout.payload.push(start..len);
        }
        Ok(layout)
    }
}

fn walk_bytes(bytes: &[u8]) -> Result<Tag, WalkError> {
    let dir = TempDir::new("id3_walk");
    let path = dir.path.join("t.mp3");
    fs::write(&path, bytes).unwrap();
    let flag = AtomicBool::new(false);
    let mut pace = Pace::new(&flag, NEVER);
    walk_tag(&mut File::open(&path)?, 0, bytes.len() as u64, &mut pace)
}

fn unparsed_detail(result: Result<Tag, WalkError>) -> String {
    match result {
        Err(WalkError::Unparsed(detail)) => detail,
        other => panic!("expected unparsed, got {other:?}"),
    }
}

struct Rig {
    dir: TempDir,
    source: PathBuf,
    bytes: Vec<u8>,
    layout: Layout,
    tag: Tag,
}

impl Rig {
    fn new(bytes: Vec<u8>) -> Self {
        let dir = TempDir::new("id3");
        let source = dir.path.join("song.mp3");
        fs::write(&source, &bytes).unwrap();
        let layout = walk_path(&source);
        let flag = AtomicBool::new(false);
        let mut pace = Pace::new(&flag, NEVER);
        let mut file = File::open(&source).unwrap();
        let tag = match bytes.starts_with(b"ID3") {
            true => walk_tag(&mut file, 0, bytes.len() as u64, &mut pace).unwrap(),
            false => Tag::fresh(0),
        };
        Rig {
            dir,
            source,
            bytes,
            layout,
            tag,
        }
    }

    fn rebuild(&self, changes: &[Change]) -> Rebuilt {
        rebuild(&self.tag, changes, 0).unwrap()
    }

    fn plan(&self, rebuilt: &Rebuilt) -> WritePlan {
        let mut pieces = rebuilt.pieces.clone();
        pieces.push(Piece::Copy(self.tag.range.end..self.bytes.len() as u64));
        WritePlan {
            pieces,
            edits: rebuilt.edits.clone(),
            derived: rebuilt.derived.clone(),
            expect: Expect::Tags,
        }
    }

    // Checks and emits the plan; returns the temp's bytes and its fresh walk.
    fn emit(&self, rebuilt: &Rebuilt) -> (PathBuf, Vec<u8>, Layout) {
        let plan = self.plan(rebuilt);
        check_plan(&self.layout, &plan).unwrap();
        let temp = self.dir.path.join("temp.mp3");
        let _ = fs::remove_file(&temp);
        let flag = AtomicBool::new(false);
        let mut pace = Pace::new(&flag, NEVER);
        emit(&self.source, &self.layout, &plan, &temp, &mut pace).unwrap();
        let layout = walk_path(&temp);
        (temp.clone(), fs::read(&temp).unwrap(), layout)
    }

    // Emits and runs the whole verifier, with the scan's read-back of the named fields.
    fn verify(&self, rebuilt: &Rebuilt, named: Vec<Field>, intended: RawTags) -> Verified {
        let plan = self.plan(rebuilt);
        let temp = self.dir.path.join("verified.mp3");
        let _ = fs::remove_file(&temp);
        let flag = AtomicBool::new(false);
        let mut pace = Pace::new(&flag, NEVER);
        let emitted = emit(&self.source, &self.layout, &plan, &temp, &mut pace).unwrap();
        let (pre_size, pre_mtime) = file_stats_checked(&self.source).unwrap();
        let source = Source {
            path: &self.source,
            layout: &self.layout,
            pre_size,
            pre_mtime,
        };
        let expect = ReadBack {
            before: read_tags_detailed(&self.source).0,
            named,
            intended,
        };
        match verify(
            &source, &plan, &emitted, &temp, &expect, &TagFile, &mut pace,
        ) {
            Ok(verified) => verified,
            Err(refusal) => panic!("refused: {refusal}"),
        }
    }
}

fn walk_path(path: &std::path::Path) -> Layout {
    let flag = AtomicBool::new(false);
    let mut pace = Pace::new(&flag, NEVER);
    TagFile
        .walk(&mut File::open(path).unwrap(), &mut pace)
        .unwrap()
}

fn titled(value: &str) -> RawTags {
    RawTags {
        title: Some(value.to_string()),
        ..RawTags::default()
    }
}

// The units of `after` other than `except` equal those of `before`, in order, hash for hash.
fn kept_except(before: &Layout, after: &Layout, except: &[&[u8; 4]]) {
    let others = |layout: &Layout| -> Vec<(UnitKey, blake3::Hash)> {
        layout
            .units
            .iter()
            .filter(|u| !except.iter().any(|id| u.key.id == id.as_slice()))
            .map(|u| (u.key.clone(), u.blake3))
            .collect()
    };
    assert_eq!(others(before), others(after));
}

fn frame_in<'a>(bytes: &'a [u8], layout: &Layout, id: &[u8; 4], occurrence: u32) -> &'a [u8] {
    let unit = layout
        .units
        .iter()
        .find(|u| u.key == key(id, occurrence))
        .expect("the frame is there");
    &bytes[unit.range.start as usize..unit.range.end as usize]
}

// ---- The walk ----

#[test]
fn v23_and_v24_tags_walk_into_keyed_frames_padding_and_a_header() {
    for major in [3, 4] {
        let bytes = with_audio(&rich(major));
        let rig = Rig::new(bytes.clone());
        let ids: Vec<(String, u32)> = rig
            .layout
            .units
            .iter()
            .map(|u| {
                (
                    String::from_utf8_lossy(&u.key.id).into_owned(),
                    u.key.occurrence,
                )
            })
            .collect();
        let want = [
            ("TIT2", 0),
            ("TPE1", 0),
            ("TXXX", 0),
            ("TXXX", 1),
            ("COMM", 0),
            ("COMM", 1),
            ("USLT", 0),
            ("USLT", 1),
            ("POPM", 0),
            ("PRIV", 0),
            ("GEOB", 0),
            ("APIC", 0),
            ("TCON", 0),
        ];
        let want: Vec<(String, u32)> = want.iter().map(|(i, n)| (i.to_string(), *n)).collect();
        assert_eq!(ids, want, "v2.{major}");
        for (unit, raw) in rig.layout.units.iter().zip(rich_frames(major)) {
            assert_eq!(unit.range.end - unit.range.start, raw.len() as u64);
            assert_eq!(unit.blake3, blake3::hash(&raw));
        }
        let tag_len = rich(major).len() as u64;
        assert_eq!(rig.layout.slack, vec![tag_len - 64..tag_len]);
        assert_eq!(rig.layout.derived[0].range, 0..HEADER_LEN);
        assert_eq!(rig.layout.payload, vec![tag_len..bytes.len() as u64]);
        assert_eq!(rig.tag.frames[0].encoding, Some(LATIN1));
        assert_eq!(
            rig.tag.frames[11].encoding, None,
            "APIC is not a text frame"
        );
    }
}

#[test]
fn refused_tag_shapes_do_not_walk() {
    let mut v22 = rich(3);
    v22[3] = 2;
    assert!(unparsed_detail(walk_bytes(&v22)).contains("id3v2.2"));

    let unsync = tag_with(3, 0x80, &rich_frames(3).concat(), 8);
    assert!(unparsed_detail(walk_bytes(&unsync)).contains("unsynchronisation"));

    let unknown = tag_with(3, 0x10, &rich_frames(3).concat(), 8);
    assert!(unparsed_detail(walk_bytes(&unknown)).contains("flags"));

    let mut dirty = rich(4);
    let last = dirty.len() - 1;
    dirty[last] = 1;
    assert!(unparsed_detail(walk_bytes(&dirty)).contains("padding"));

    let mut long = tag(3, &[text(3, b"TIT2", "Song")], 0);
    long[17] = 0x40;
    assert!(unparsed_detail(walk_bytes(&long)).contains("past the tag"));

    let short = tag(3, &[text(3, b"TIT2", "Song")], 0);
    assert!(unparsed_detail(walk_bytes(&short[..short.len() - 2])).contains("room"));

    let mut bad_id = tag(3, &[text(3, b"TIT2", "Song")], 0);
    bad_id[13] = b'x';
    assert!(unparsed_detail(walk_bytes(&bad_id)).contains("frame id"));
}

#[test]
fn an_appended_tag_with_no_leading_one_is_refused() {
    let appended = tag_with(4, 0x10, &text(4, b"TIT2", "Song"), 0);
    let mut footer = appended.clone();
    footer[..3].copy_from_slice(b"3DI");
    let bytes = [mp3_silence(4), appended, footer[..10].to_vec()].concat();
    let dir = TempDir::new("id3_appended");
    let path = dir.path.join("a.mp3");
    fs::write(&path, &bytes).unwrap();
    let flag = AtomicBool::new(false);
    let mut pace = Pace::new(&flag, NEVER);
    let mut file = File::open(&path).unwrap();
    assert!(footer_ends_at(&mut file, bytes.len() as u64).unwrap());
    let walked = TagFile.walk(&mut file, &mut pace);
    assert!(matches!(walked, Err(WalkError::Unparsed(d)) if d == "appended tag"));
}

#[test]
fn a_v24_tag_with_a_long_frame_before_padding_reads_synchsafe() {
    let long = text(4, b"TIT2", &"x".repeat(200));
    let walked = walk_bytes(&with_audio(&tag(4, &[long, text(4, b"TPE1", "A")], 1024))).unwrap();
    assert_eq!(walked.sizes, Sizes::Synchsafe);
    assert_eq!(walked.frames.len(), 2);
}

#[test]
fn a_v24_tag_with_plain_frame_sizes_walks_only_when_the_reading_is_proven() {
    // 200 bytes stored plain: the size field's last byte has its high bit set.
    let body = [&b"\x00Note\x00"[..], &[b'x'; 194]].concat();
    let plain = frame(3, b"TXXX", [0, 0], &body);
    let bytes = with_audio(&tag(4, &[text(4, b"TIT2", "Song"), plain.clone()], 32));
    let rig = Rig::new(bytes);
    assert_eq!(rig.tag.sizes, Sizes::Plain);
    assert_eq!(rig.tag.frames.len(), 2);

    let rebuilt = rig.rebuild(&[title("A longer title")]);
    let (_, written, layout) = rig.emit(&rebuilt);
    kept_except(&rig.layout, &layout, &[b"TIT2"]);
    let tit2 = frame_in(&written, &layout, b"TIT2", 0);
    assert_eq!(
        &tit2[4..8],
        &(15u32).to_be_bytes(),
        "the edit keeps the tag's size style"
    );

    // A size that reads under neither style.
    let broken = tag(
        4,
        &[
            frame(3, b"TXXX", [0, 0], &body)[..8].to_vec(),
            vec![0xFF; 4],
        ],
        0,
    );
    assert!(walk_bytes(&broken).is_err());

    // Size bytes 0 0 1 0 read 128 synchsafe and 256 plain. Plain, TIT2 swallows TPE1 and lands in
    // the padding, which proves nothing: the synchsafe reading is taken.
    let mut tit2 = b"TIT2\x00\x00\x01\x00\x00\x00".to_vec();
    tit2.resize(10 + 128, b'a');
    tit2.extend_from_slice(b"TPE1\x00\x00\x00\x76\x00\x00");
    tit2.resize(10 + 256, b'b');
    let swallowed = walk_bytes(&tag(4, &[tit2.clone()], 8)).unwrap();
    assert_eq!(swallowed.sizes, Sizes::Synchsafe);
    assert_eq!(swallowed.frames.len(), 2);

    // Plain, TIT2 lands on TALB, a frame header: both readings chain to real frames.
    let ambiguous = tag(4, &[tit2, text(4, b"TALB", "Album")], 8);
    assert!(unparsed_detail(walk_bytes(&ambiguous)).contains("two ways"));
}

#[test]
fn extended_headers_are_kept_raw_and_a_tied_one_refuses_a_rebuild() {
    // 2.4: six bytes, one flag byte, no flags set.
    let ext24 = [0u8, 0, 0, 6, 1, 0];
    let inner = [&ext24[..], &rich_frames(4).concat()].concat();
    let rig = Rig::new(with_audio(&tag_with(4, 0x40, &inner, 16)));
    assert_eq!(rig.layout.units[0].key.id, EXTENDED);
    assert!(!rig.tag.extended.as_ref().unwrap().tied);
    let rebuilt = rig.rebuild(&[title("Other")]);
    let (_, _, layout) = rig.emit(&rebuilt);
    kept_except(&rig.layout, &layout, &[b"TIT2"]);

    // 2.3: it carries the padding size, so no change is written under it.
    let ext23 = [0u8, 0, 0, 6, 0, 0, 0, 0, 0, 16];
    let inner = [&ext23[..], &rich_frames(3).concat()].concat();
    let rig = Rig::new(with_audio(&tag_with(3, 0x40, &inner, 16)));
    assert!(rig.tag.extended.as_ref().unwrap().tied);
    let refused = rebuild(&rig.tag, &[title("Other")], 0);
    assert!(
        matches!(refused, Err(RebuildError::Layout(_))),
        "{refused:?}"
    );
    let (_, written, _) = rig.emit(&rig.rebuild(&[]));
    assert_eq!(written, rig.bytes, "no change writes the tag as it is");
}

// ---- The rebuild ----

#[test]
fn a_title_edit_keeps_every_other_frame_and_passes_the_verifier() {
    for major in [3, 4] {
        let rig = Rig::new(with_audio(&rich(major)));
        let rebuilt = rig.rebuild(&[title("New title")]);
        let (_, written, layout) = rig.emit(&rebuilt);
        kept_except(&rig.layout, &layout, &[b"TIT2"]);
        assert_eq!(
            written.len(),
            rig.bytes.len(),
            "the padding absorbs the edit"
        );
        assert_eq!(&written[..10], &rig.bytes[..10], "the tag keeps its size");
        assert_eq!(
            frame_in(&written, &layout, b"TIT2", 0),
            text(major, b"TIT2", "New title").as_slice()
        );

        let verified = rig.verify(&rebuilt, vec![Field::Title], titled("New title"));
        assert_eq!(verified.classes.edited, 1);
        assert_eq!(verified.classes.derived, 1);
        assert_eq!(verified.classes.slack, 1);
    }
}

#[test]
fn a_long_edit_grows_the_tag_with_fresh_padding() {
    let rig = Rig::new(with_audio(&tag(3, &rich_frames(3), 4)));
    let long = "A title much longer than the four bytes of padding left";
    let rebuilt = rig.rebuild(&[title(long)]);
    let (_, written, layout) = rig.emit(&rebuilt);
    let grown = (long.len() - "Song".len()) as u64;
    assert_eq!(
        written.len() as u64,
        rig.bytes.len() as u64 + grown - 4 + GROW_PADDING
    );
    let slack = &layout.slack[0];
    assert_eq!(slack.end - slack.start, GROW_PADDING);
    rig.verify(&rebuilt, vec![Field::Title], titled(long));
}

#[test]
fn a_latin1_frame_moves_to_utf16_in_v23_and_utf8_in_v24_for_text_it_cannot_hold() {
    let value = "Caf\u{e9} \u{6771}\u{4EAC}";
    for (major, want) in [(3, UTF16), (4, UTF8)] {
        let rig = Rig::new(with_audio(&rich(major)));
        let rebuilt = rig.rebuild(&[title(value)]);
        let (_, written, layout) = rig.emit(&rebuilt);
        assert_eq!(
            frame_in(&written, &layout, b"TIT2", 0)[10],
            want,
            "v2.{major}"
        );
        rig.verify(&rebuilt, vec![Field::Title], titled(value));
    }
    // Latin-1 still holds an accented letter.
    let rig = Rig::new(with_audio(&rich(3)));
    let (_, written, layout) = rig.emit(&rig.rebuild(&[title("Caf\u{e9}")]));
    assert_eq!(frame_in(&written, &layout, b"TIT2", 0)[10], LATIN1);
}

#[test]
fn an_edited_frame_keeps_an_encoding_that_holds_the_text_and_v23_never_gets_utf8() {
    let plain = || vec!["Plain".to_string()];
    let wide = || vec!["\u{6771}".to_string()];
    assert_eq!(pick_encoding(3, Some(UTF16), &plain()), UTF16);
    assert_eq!(pick_encoding(4, Some(UTF8), &plain()), UTF8);
    assert_eq!(pick_encoding(4, Some(UTF16BE), &wide()), UTF16BE);
    assert_eq!(pick_encoding(3, Some(UTF8), &plain()), UTF16);
    assert_eq!(pick_encoding(3, Some(UTF16BE), &wide()), UTF16);
    assert_eq!(pick_encoding(3, None, &plain()), LATIN1);
    assert_eq!(pick_encoding(3, None, &wide()), UTF16);
    assert_eq!(pick_encoding(4, None, &wide()), UTF8);

    let utf16 = frame(3, b"TIT2", [0, 0], b"\x01\xFF\xFES\x00");
    let rig = Rig::new(with_audio(&tag(3, &[utf16, text(3, b"TPE1", "A")], 32)));
    let rebuilt = rig.rebuild(&[title("Plain")]);
    let (_, written, layout) = rig.emit(&rebuilt);
    assert_eq!(frame_in(&written, &layout, b"TIT2", 0)[10], UTF16);
    rig.verify(&rebuilt, vec![Field::Title], titled("Plain"));
}

#[test]
fn text_bodies_split_values_by_the_null_of_their_encoding() {
    let values = vec!["Ab".to_string(), "C".to_string()];
    assert_eq!(text_body(LATIN1, &values), b"\x00Ab\x00C");
    assert_eq!(text_body(UTF8, &values), b"\x03Ab\x00C");
    assert_eq!(text_body(UTF16BE, &values), b"\x02\x00A\x00b\x00\x00\x00C");
    assert_eq!(
        text_body(UTF16, &values),
        b"\x01\xFF\xFEA\x00b\x00\x00\x00\xFF\xFEC\x00"
    );
}

#[test]
fn a_v24_genre_edit_writes_several_values() {
    let rig = Rig::new(with_audio(&rich(4)));
    let genres = vec!["Jazz".to_string(), "Blues".to_string()];
    let rebuilt = rig.rebuild(&[change(b"TCON", 0, FrameEdit::Text(genres.clone()))]);
    let (_, written, layout) = rig.emit(&rebuilt);
    let tcon = frame_in(&written, &layout, b"TCON", 0);
    assert_eq!(&tcon[10..], b"\x00Jazz\x00Blues");
    let intended = RawTags {
        genre: Some("Jazz".to_string()),
        genres: Some(genres),
        ..RawTags::default()
    };
    rig.verify(&rebuilt, vec![Field::Genres], intended);
}

#[test]
fn an_edited_compressed_frame_is_refused_and_an_untouched_one_is_copied() {
    let packed = frame(3, b"TIT2", [0, 0x80], b"\x00\x00\x00\x04zzzz");
    let rig = Rig::new(with_audio(&tag(
        3,
        &[packed.clone(), text(3, b"TPE1", "A")],
        32,
    )));
    let refused = rebuild(&rig.tag, &[title("New")], 0);
    assert!(
        matches!(refused, Err(RebuildError::Layout(_))),
        "{refused:?}"
    );

    let artist = change(b"TPE1", 0, FrameEdit::Text(vec!["B".to_string()]));
    let rebuilt = rig.rebuild(&[artist]);
    let (_, written, layout) = rig.emit(&rebuilt);
    assert_eq!(frame_in(&written, &layout, b"TIT2", 0), packed.as_slice());
    kept_except(&rig.layout, &layout, &[b"TPE1"]);
}

#[test]
fn a_footer_tag_grows_with_no_padding_and_a_rewritten_footer() {
    let inner = rich_frames(4).concat();
    let head = tag_with(4, 0x10, &inner, 0);
    let mut footer = head[..10].to_vec();
    footer[..3].copy_from_slice(b"3DI");
    let rig = Rig::new(with_audio(&[head, footer].concat()));
    assert!(rig.tag.has_footer());
    let rebuilt = rig.rebuild(&[title("A longer title")]);
    let (_, written, layout) = rig.emit(&rebuilt);
    assert!(layout.slack.is_empty());
    assert_eq!(layout.derived.len(), 2);
    assert!(rebuilt.derived.iter().all(|d| layout.derived.contains(d)));
    assert_eq!(
        written.len(),
        rig.bytes.len() + "A longer title".len() - "Song".len()
    );
    kept_except(&rig.layout, &layout, &[b"TIT2"]);
}

#[test]
fn a_file_with_no_tag_gets_a_new_v23_one() {
    let rig = Rig::new(mp3_silence(20));
    assert!(rig.layout.units.is_empty());
    let rebuilt = rig.rebuild(&[title("Fresh")]);
    assert_eq!(rebuilt.edits[0].key, key(b"TIT2", 0));
    assert!(matches!(rebuilt.edits[0].op, EditOp::Insert(_)));
    let (_, written, layout) = rig.emit(&rebuilt);
    assert_eq!(&written[..5], b"ID3\x03\x00");
    assert_eq!(layout.units.len(), 1);
    assert_eq!(layout.slack[0].end - layout.slack[0].start, GROW_PADDING);
    let verified = rig.verify(&rebuilt, vec![Field::Title], titled("Fresh"));
    assert_eq!(verified.classes.edited, 1);

    assert_eq!(rebuild(&Tag::fresh(0), &[], 0).unwrap().len, 0);
}

#[test]
fn no_change_writes_the_tag_byte_for_byte() {
    for major in [3, 4] {
        let rig = Rig::new(with_audio(&rich(major)));
        let rebuilt = rig.rebuild(&[]);
        assert!(rebuilt.edits.is_empty());
        let (_, written, _) = rig.emit(&rebuilt);
        assert_eq!(written, rig.bytes);
    }
}

#[test]
fn putting_back_a_frame_that_fit_the_padding_restores_the_file_byte_for_byte() {
    let rig = Rig::new(with_audio(&rich(4)));
    let prior = frame_in(&rig.bytes, &rig.layout, b"TIT2", 0).to_vec();
    let (temp, _, _) = rig.emit(&rig.rebuild(&[title("Stamped")]));

    let edited = Rig::new(fs::read(&temp).unwrap());
    let back = edited.rebuild(&[change(b"TIT2", 0, FrameEdit::Raw(prior))]);
    let (_, restored, _) = edited.emit(&back);
    assert_eq!(restored, rig.bytes);
}

#[test]
fn removing_the_last_frame_of_an_id_and_adding_a_new_one_hold_their_keys() {
    let rig = Rig::new(with_audio(&rich(4)));
    let added = change(b"TPE2", 0, FrameEdit::Text(vec!["Band".to_string()]));
    let rebuilt = rig.rebuild(&[change(b"TXXX", 1, FrameEdit::Remove), added]);
    let (_, _, layout) = rig.emit(&rebuilt);
    kept_except(&rig.layout, &layout, &[b"TXXX", b"TPE2"]);
    assert!(layout.units.iter().all(|u| u.key != key(b"TXXX", 1)));
    assert_eq!(layout.units.last().unwrap().key, key(b"TPE2", 0));
}

#[test]
fn changes_that_do_not_fit_the_tag_are_refused() {
    let rig = Rig::new(with_audio(&rich(3)));
    let one = |v: &str| FrameEdit::Text(vec![v.to_string()]);
    let cases = [
        vec![change(b"TXXX", 0, FrameEdit::Remove)],
        vec![change(b"TPE2", 1, one("x"))],
        vec![title("a"), title("b")],
        vec![change(b"APIC", 0, one("x"))],
        vec![change(b"TXXX", 0, one("x"))],
        vec![change(
            b"TIT2",
            0,
            FrameEdit::Text(vec!["a".into(), "b".into()]),
        )],
        vec![title("a\0b")],
        vec![change(b"TPE2", 0, FrameEdit::Remove)],
        vec![
            change(b"TCON", 0, FrameEdit::Remove),
            change(b"TCON", 1, one("x")),
        ],
        vec![change(b"TIT2", 0, FrameEdit::Raw(text(3, b"TPE1", "x")))],
        vec![change(b"tit2", 0, one("x"))],
    ];
    for changes in cases {
        let result = rebuild(&rig.tag, &changes, 0);
        assert!(
            matches!(result, Err(RebuildError::Change(_))),
            "{changes:?}: {result:?}"
        );
    }
}

#[test]
fn the_walker_survives_the_fuzz_budget() {
    let dir = TempDir::new("id3_fuzz");
    let mut footer = tag_with(4, 0x10, &rich_frames(4).concat(), 0);
    let mut foot = footer[..10].to_vec();
    foot[..3].copy_from_slice(b"3DI");
    footer.extend_from_slice(&foot);
    for (n, bytes) in [rich(3), rich(4), footer].iter().enumerate() {
        let file = with_audio(bytes);
        let scratch = dir.path.join(format!("mutant{n}.mp3"));
        let stats = fuzz_walker(&TagFile, &file, SEED + n as u64, MUTATIONS, &scratch).unwrap();
        assert_eq!(stats.parsed + stats.refused, MUTATIONS);
        assert!(stats.refused > 0, "{stats:?}");
    }
}

#[test]
fn synchsafe_integers_hold_28_bits() {
    for n in [0, 1, 127, 128, 0x0FFF_FFFF] {
        assert_eq!(synchsafe_value(&synchsafe(n).unwrap()), Some(n));
    }
    assert_eq!(synchsafe(1 << 28), None);
    assert_eq!(synchsafe_value(&[0, 0, 0x80, 0]), None);
}
