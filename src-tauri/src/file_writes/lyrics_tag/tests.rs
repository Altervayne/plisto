use super::field::read_fields;
use super::*;
use crate::db::file_writes::{begin_batch, journal_rows, kept_backups, undo_row};
use crate::file_writes::container::id3v2::synchsafe;
use crate::file_writes::fault::Fault;
use crate::file_writes::stamp::tests::{flac, item, m4a_tagged, mp3, wav};
use crate::file_writes::trim::tests::{segment, Fixture, NOW};
use crate::lyrics::lrc::parse_str;
use crate::lyrics::source::read_embedded;
use std::fs;

const LRC_TEXT: &str = "[00:01.00]First line\n[00:02.50]Second line\n";
const PLAIN: &str = "Just words\nand more words";
const SAVED: &str = "[00:01.00]First line, fixed\n";

// ---- Building files ----

pub(crate) fn frame(major: u8, id: &[u8; 4], body: &[u8]) -> Vec<u8> {
    let size = match major {
        3 => (body.len() as u32).to_be_bytes(),
        _ => synchsafe(body.len() as u64).unwrap(),
    };
    [&id[..], &size, &[0, 0], body].concat()
}

/// A Latin-1 USLT frame.
pub(crate) fn uslt(major: u8, lang: &[u8; 3], desc: &str, text: &str) -> Vec<u8> {
    let body = [&[0u8][..], lang, desc.as_bytes(), &[0], text.as_bytes()].concat();
    frame(major, b"USLT", &body)
}

/// A SYLT frame of lyrics with millisecond stamps.
pub(crate) fn sylt(lines: &[(u32, &str)]) -> Vec<u8> {
    let mut body = vec![0u8];
    body.extend_from_slice(b"eng");
    body.extend_from_slice(&[2, 1, 0]);
    for (at, line) in lines {
        body.extend_from_slice(line.as_bytes());
        body.push(0);
        body.extend_from_slice(&at.to_be_bytes());
    }
    frame(3, b"SYLT", &body)
}

fn id3_tag(major: u8, frames: &[Vec<u8>]) -> Vec<u8> {
    let inner = frames.concat();
    let padding = 256;
    let mut out = vec![b'I', b'D', b'3', major, 0, 0];
    out.extend_from_slice(&synchsafe((inner.len() + padding) as u64).unwrap());
    out.extend_from_slice(&inner);
    out.resize(out.len() + padding, 0);
    out
}

fn wav_with_id3(frames: &[Vec<u8>]) -> Vec<u8> {
    let tag = id3_tag(3, frames);
    let mut chunk = b"id3 ".to_vec();
    chunk.extend_from_slice(&(tag.len() as u32).to_le_bytes());
    chunk.extend_from_slice(&tag);
    if tag.len() % 2 == 1 {
        chunk.push(0);
    }
    wav(&[chunk])
}

fn fixture(tag: &str, name: &'static str, bytes: Vec<u8>) -> Fixture {
    Fixture::with_file(tag, name, bytes, segment())
}

// ---- Saving ----

fn save(f: &Fixture, text: &str, hash: Option<&str>) -> Result<Saved, Halt> {
    let fields = read_fields(&f.source()).unwrap().unwrap();
    let unit = target(&fields, hash).expect("the field is there").cloned();
    let planned = plan_lyrics(&f.file(), &fields, unit.as_ref(), text)?;
    let batch = begin_batch(&f.conn, "lyrics", None, NOW).unwrap();
    let mut run = WriteRun::new(&f.conn, Fault::NONE, NOW);
    save_lyrics_tag(&mut run, &f.file(), batch, &planned)
}

fn undo(f: &Fixture, undo_id: i64) -> Result<Vec<i64>, Halt> {
    let row = undo_row(&f.conn, undo_id).unwrap().unwrap();
    let mut run = WriteRun::new(&f.conn, Fault::NONE, NOW + 1);
    undo_lyrics_tag(&mut run, &f.file(), &row)
}

fn units(f: &Fixture) -> Vec<LyricsUnit> {
    read_fields(&f.source()).unwrap().unwrap().units
}

// The file holds `text` as the app reads it, in a field of `key`.
fn holds(f: &Fixture, key: &str, text: &str) {
    let want = parse_str(text);
    assert!(
        read_embedded(&f.source())
            .iter()
            .any(|found| found.doc == want),
        "the reader finds the saved lyrics"
    );
    let units = units(f);
    let unit = units
        .iter()
        .find(|u| u.field.key == key)
        .expect("the field");
    assert_eq!(unit.text.as_deref(), Some(text));
}

// Saves into the file's only lyrics field, or a new one, then undoes it: every field reads as before.
fn round_trip(tag: &str, name: &'static str, bytes: Vec<u8>, key: &str) {
    let f = fixture(tag, name, bytes);
    let before = units(&f);
    let hash = before.first().map(|u| u.hash.clone());
    let saved = save(&f, SAVED, hash.as_deref()).unwrap();
    holds(&f, key, SAVED);
    let row = undo_row(&f.conn, saved.undo_id).unwrap().unwrap();
    assert_eq!(row.kind, "lyrics_tag");
    assert!(row.backup_name.is_none(), "the original is not kept");
    assert!(row.sweep.is_empty(), "the original was swept");
    assert!(journal_rows(&f.conn, f.root_id).unwrap().is_empty());
    assert!(kept_backups(&f.conn).unwrap().is_empty());
    assert_eq!(f.staged(), Vec::<String>::new(), "no temp or backup left");

    undo(&f, saved.undo_id).unwrap();
    let after = units(&f);
    assert_eq!(
        after.iter().map(|u| (&u.key, &u.hash)).collect::<Vec<_>>(),
        before.iter().map(|u| (&u.key, &u.hash)).collect::<Vec<_>>(),
    );
    assert_eq!(f.staged(), Vec::<String>::new());
}

#[test]
fn an_mp3_uslt_frame_round_trips_with_its_language_and_description() {
    let bytes = mp3(3, &[uslt(3, b"fra", "Paroles", LRC_TEXT)]);
    round_trip("lt_mp3_uslt", "song.mp3", bytes.clone(), "USLT");
    let f = fixture("lt_mp3_uslt_keep", "song.mp3", bytes);
    let hash = units(&f)[0].hash.clone();
    save(&f, SAVED, Some(&hash)).unwrap();
    let field = &units(&f)[0].field;
    assert_eq!(
        (field.lang.as_deref(), field.desc.as_deref()),
        (Some("fra"), Some("Paroles"))
    );
}

#[test]
fn an_mp3_with_no_lyrics_and_one_with_no_tag_get_a_new_uslt_frame() {
    round_trip("lt_mp3_new", "song.mp3", mp3(4, &[]), "USLT");
    let bare = crate::audio::stream::test_media::mp3_silence(20);
    let f = fixture("lt_mp3_bare", "song.mp3", bare);
    save(&f, PLAIN, None).unwrap();
    holds(&f, "USLT", PLAIN);
}

#[test]
fn a_wav_id3_chunk_round_trips() {
    round_trip(
        "lt_wav",
        "song.wav",
        wav_with_id3(&[uslt(3, b"eng", "", PLAIN)]),
        "USLT",
    );
    round_trip("lt_wav_new", "song.wav", wav_with_id3(&[]), "USLT");
}

#[test]
fn a_flac_lyrics_entry_round_trips_and_keeps_its_key() {
    let lrc = format!("unsyncedlyrics={LRC_TEXT}");
    round_trip(
        "lt_flac",
        "song.flac",
        flac(&["TITLE=Song", &lrc]),
        "unsyncedlyrics",
    );
    round_trip("lt_flac_new", "song.flac", flac(&["TITLE=Song"]), "LYRICS");
}

#[test]
fn an_m4a_lyrics_item_round_trips() {
    let tagged = m4a_tagged(&[item(b"\xA9nam", &["Song"]), item(b"\xA9lyr", &[PLAIN])]);
    round_trip("lt_m4a", "song.m4a", tagged, "\u{a9}lyr");
    let new = m4a_tagged(&[item(b"\xA9nam", &["Song"])]);
    round_trip("lt_m4a_new", "song.m4a", new, "\u{a9}lyr");
}

#[test]
fn a_sylt_source_is_read_only() {
    let f = fixture("lt_sylt", "song.mp3", mp3(3, &[sylt(&[(1000, "Timed")])]));
    let units = units(&f);
    assert!(units[0].synced);
    assert_eq!(units[0].field.key, "SYLT");
    let fields = read_fields(&f.source()).unwrap().unwrap();
    let refused = plan_lyrics(&f.file(), &fields, Some(&units[0]), SAVED);
    assert!(matches!(refused, Err(Halt::Failed(TrimFailure::Layout(_)))));
    // A SYLT frame is no writable field, so a new USLT frame goes beside it.
    assert_eq!(target(&fields, None), Some(None));
}

#[test]
fn a_changed_field_has_no_target_and_a_new_field_beside_one_is_refused() {
    let f = fixture(
        "lt_changed",
        "song.mp3",
        mp3(3, &[uslt(3, b"eng", "", PLAIN)]),
    );
    let read = units(&f)[0].hash.clone();
    save(&f, SAVED, Some(&read)).unwrap();
    let fields = read_fields(&f.source()).unwrap().unwrap();
    assert_eq!(
        target(&fields, Some(&read)),
        None,
        "the field the caller read is gone"
    );
    assert_eq!(
        target(&fields, None),
        None,
        "a field the caller did not see is there"
    );
}

#[test]
fn an_undo_after_the_field_changed_is_refused_and_writes_nothing() {
    let f = fixture(
        "lt_undo_changed",
        "song.mp3",
        mp3(3, &[uslt(3, b"eng", "", PLAIN)]),
    );
    let read = units(&f)[0].hash.clone();
    let saved = save(&f, SAVED, Some(&read)).unwrap();
    // Another app rewrites the lyrics frame.
    fs::write(f.source(), mp3(3, &[uslt(3, b"eng", "", LRC_TEXT)])).unwrap();
    let before = fs::read(f.source()).unwrap();
    assert!(matches!(
        undo(&f, saved.undo_id),
        Err(Halt::Failed(TrimFailure::Changed))
    ));
    assert_eq!(fs::read(f.source()).unwrap(), before);
}

#[test]
fn only_the_newest_save_of_a_file_keeps_its_undo() {
    let f = fixture("lt_newest", "song.flac", flac(&["TITLE=Song"]));
    let first = save(&f, PLAIN, None).unwrap();
    let hash = units(&f)[0].hash.clone();
    let second = save(&f, SAVED, Some(&hash)).unwrap();
    let op = |id| {
        undo_row(&f.conn, id)
            .unwrap()
            .and_then(|row| row.written_json)
            .and_then(|json| written_op(&json))
    };
    // The first row is gone; its id may be taken again by the second.
    assert_ne!(op(first.undo_id), Some(first.op));
    assert_eq!(op(second.undo_id), Some(second.op));
}

#[test]
fn a_null_character_and_a_v1_only_mp3_are_refused_before_any_write() {
    let f = fixture("lt_refuse", "song.mp3", mp3(3, &[]));
    let fields = read_fields(&f.source()).unwrap().unwrap();
    let refused = plan_lyrics(&f.file(), &fields, None, "a\0b");
    assert!(matches!(refused, Err(Halt::Failed(TrimFailure::Layout(_)))));

    let mut v1 = crate::audio::stream::test_media::mp3_silence(20);
    let mut tag = vec![0u8; 128];
    tag[..3].copy_from_slice(b"TAG");
    tag[3..7].copy_from_slice(b"Song");
    v1.extend(tag);
    let g = fixture("lt_v1", "song.mp3", v1);
    let fields = read_fields(&g.source()).unwrap().unwrap();
    let refused = plan_lyrics(&g.file(), &fields, None, PLAIN);
    assert!(matches!(refused, Err(Halt::Failed(TrimFailure::Layout(_)))));
}

#[test]
fn the_written_record_names_the_op_and_the_unit() {
    let f = fixture(
        "lt_record",
        "song.m4a",
        m4a_tagged(&[item(b"\xA9nam", &["Song"])]),
    );
    let saved = save(&f, PLAIN, None).unwrap();
    let row = undo_row(&f.conn, saved.undo_id).unwrap().unwrap();
    let written = row.written_json.unwrap();
    assert_eq!(written_op(&written), Some(saved.op));
    let parsed: LyricsTagWritten = serde_json::from_str(&written).unwrap();
    assert_eq!(parsed.units.len(), 1);
    assert_eq!(parsed.file.size, fs::metadata(f.source()).unwrap().len());
}
