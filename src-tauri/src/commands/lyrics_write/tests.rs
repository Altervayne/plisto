use super::*;
use crate::file_writes::lyrics::tests::{Lyrics, PRIOR};
use crate::lyrics::cache::Key;
use crate::lyrics::model::Line;
use crate::lyrics::parse_bytes;
use crate::lyrics::source::Sources;
use crate::scan::{run_scan, ScanRoot};
use std::collections::HashMap;
use std::fs;
use std::sync::atomic::AtomicBool;
use std::sync::Arc;

mod tags;

/// What the editor holds: a doc and the hash of the lyrics file as it was read, None for no file.
struct Read {
    doc: LyricsDoc,
    hash: Option<String>,
}

// The command state over a lyrics fixture with the Lyrics files switch on. The fixture is the last
// field, so the state's index closes before its folder is removed.
pub(super) struct Lib {
    pub(super) state: AppState,
    pub(super) cache: LyricsCache,
    pub(super) l: Lyrics,
}

impl Lib {
    fn new(tag: &str, prior: Option<&[u8]>) -> Self {
        Lib::of(Lyrics::new(tag, prior))
    }

    pub(super) fn of(l: Lyrics) -> Self {
        db::set_setting(&l.f.conn, "lyricsFiles", "1").unwrap();
        let mut state = AppState::for_test(
            db::open_db(&l.f.db_path).unwrap(),
            l.f.dir.path.join("covers"),
        );
        state.db_path = l.f.db_path.clone();
        Lib {
            state,
            cache: LyricsCache::default(),
            l,
        }
    }

    fn save(&self, track_id: i64, read: &Read) -> Result<LyricsSaveResult, String> {
        let expect = LyricsSaveExpect {
            sidecar_hash: read.hash.clone(),
            tag_hash: None,
        };
        self.save_expecting(track_id, &read.doc, &expect)
    }

    pub(super) fn save_expecting(
        &self,
        track_id: i64,
        doc: &LyricsDoc,
        expect: &LyricsSaveExpect,
    ) -> Result<LyricsSaveResult, String> {
        save_track(
            &self.state,
            &self.cache,
            track_id,
            doc,
            expect,
            Fault::NONE,
            &mut Vec::new(),
        )
    }

    pub(super) fn undo(&self, handle: &str) -> Result<(), String> {
        undo_track(
            &self.state,
            &self.cache,
            handle,
            Fault::NONE,
            &mut Vec::new(),
        )
    }

    // The lyrics file read back, or a new doc, with one line added.
    fn edited(&self) -> Read {
        let bytes = fs::read(self.l.path()).ok();
        let mut doc = match &bytes {
            Some(bytes) => parse_bytes(bytes, None).unwrap(),
            None => LyricsDoc::new(),
        };
        doc.lines.push(Line {
            edited: true,
            ..Line::plain("[00:09.00]Added")
        });
        Read {
            doc,
            hash: bytes.as_deref().map(content_hash),
        }
    }

    fn sidecar_column(&self) -> Option<String> {
        self.l
            .f
            .conn
            .query_row(
                "SELECT lyrics_sidecar FROM tracks WHERE id = ?1",
                [self.l.f.track_id],
                |r| r.get(0),
            )
            .unwrap()
    }
}

#[test]
fn a_save_writes_the_file_indexes_it_and_announces_the_track() {
    let lib = Lib::new("cmd_lrc_ok", Some(PRIOR));
    let read = lib.edited();
    let mut changed = Vec::new();

    let expect = LyricsSaveExpect {
        sidecar_hash: read.hash.clone(),
        tag_hash: None,
    };
    let done = save_track(
        &lib.state,
        &lib.cache,
        lib.l.f.track_id,
        &read.doc,
        &expect,
        Fault::NONE,
        &mut changed,
    )
    .unwrap();

    assert!(!done.reencoded);
    assert_eq!(fs::read(lib.l.path()).unwrap(), serialize(&read.doc).bytes);
    assert_eq!(changed, vec![lib.l.f.track_id]);
    assert_eq!(lib.sidecar_column().as_deref(), Some("synced"));

    lib.undo(&done.undo_handle).unwrap();
    assert_eq!(fs::read(lib.l.path()).unwrap(), PRIOR);
}

#[test]
fn the_switch_off_refuses_with_off_and_writes_nothing() {
    let lib = Lib::new("cmd_lrc_off", None);
    db::set_setting(&lib.l.f.conn, "lyricsFiles", "0").unwrap();

    let done = lib.save(lib.l.f.track_id, &lib.edited());

    assert_eq!(done, Err("off".to_string()));
    assert!(!lib.l.path().exists());
    assert_eq!(lib.l.f.staged(), Vec::<String>::new());
}

#[test]
fn a_negative_id_is_refused_before_anything_else() {
    let lib = Lib::new("cmd_lrc_negative", None);
    db::set_setting(&lib.l.f.conn, "lyricsFiles", "0").unwrap();

    let done = lib.save(-4, &lib.edited());

    assert_eq!(done, Err("unavailable: not a library track".to_string()));
}

#[test]
fn an_offline_folder_and_a_missing_audio_file_are_refused() {
    let lib = Lib::new("cmd_lrc_offline", None);
    let gone = lib.l.f.dir.path.join("unplugged");
    lib.l
        .f
        .conn
        .execute(
            "UPDATE roots SET path = ?1 WHERE id = ?2",
            params![gone.to_string_lossy(), lib.l.f.root_id],
        )
        .unwrap();
    assert_eq!(
        lib.save(lib.l.f.track_id, &lib.edited()),
        Err("offline".to_string())
    );

    let lib = Lib::new("cmd_lrc_missing", None);
    fs::remove_file(lib.l.f.source()).unwrap();
    assert_eq!(
        lib.save(lib.l.f.track_id, &lib.edited()),
        Err("missing".to_string())
    );
    assert!(!lib.l.path().exists());
}

#[test]
fn a_read_only_lyrics_file_is_refused_and_keeps_its_flag() {
    let lib = Lib::new("cmd_lrc_readonly", Some(PRIOR));
    let writable = fs::metadata(lib.l.path()).unwrap().permissions();
    let mut locked = writable.clone();
    locked.set_readonly(true);
    fs::set_permissions(lib.l.path(), locked).unwrap();

    let done = lib.save(lib.l.f.track_id, &lib.edited());

    let still = is_read_only(&lib.l.path()).unwrap();
    fs::set_permissions(lib.l.path(), writable).unwrap();
    assert_eq!(done, Err("denied".to_string()));
    assert!(still, "the flag is never cleared");
    assert_eq!(fs::read(lib.l.path()).unwrap(), PRIOR);
    assert_eq!(lib.l.f.staged(), Vec::<String>::new());
}

#[test]
fn a_file_changed_since_the_read_is_refused_even_with_every_line_edited() {
    let lib = Lib::new("cmd_lrc_changed", Some(PRIOR));
    let mut read = lib.edited();
    for line in &mut read.doc.lines {
        line.edited = true;
    }
    let theirs = b"[00:01.00]Rewritten elsewhere\r\n";
    fs::write(lib.l.path(), theirs).unwrap();

    assert_eq!(
        lib.save(lib.l.f.track_id, &read),
        Err("changed".to_string())
    );
    assert_eq!(fs::read(lib.l.path()).unwrap(), theirs);
}

#[test]
fn a_file_that_appeared_since_the_read_is_refused() {
    let lib = Lib::new("cmd_lrc_appeared", None);
    let read = lib.edited();
    let theirs = b"[00:01.00]Theirs\n";
    fs::write(lib.l.path(), theirs).unwrap();

    assert_eq!(
        lib.save(lib.l.f.track_id, &read),
        Err("changed".to_string())
    );
    assert_eq!(fs::read(lib.l.path()).unwrap(), theirs);
}

#[test]
fn a_file_gone_since_the_read_is_refused() {
    let lib = Lib::new("cmd_lrc_gone", Some(PRIOR));
    let read = lib.edited();
    fs::remove_file(lib.l.path()).unwrap();

    assert_eq!(
        lib.save(lib.l.f.track_id, &read),
        Err("changed".to_string())
    );
    assert!(!lib.l.path().exists());
}

#[test]
fn a_same_size_edit_in_the_same_second_is_refused() {
    let lib = Lib::new("cmd_lrc_same_second", Some(PRIOR));
    let read = lib.edited();
    let modified = fs::metadata(lib.l.path()).unwrap().modified().unwrap();
    let mut other = PRIOR.to_vec();
    other[12] = b'X';
    fs::write(lib.l.path(), &other).unwrap();
    fs::File::options()
        .write(true)
        .open(lib.l.path())
        .unwrap()
        .set_modified(modified)
        .unwrap();

    assert_eq!(
        lib.save(lib.l.f.track_id, &read),
        Err("changed".to_string())
    );
    assert_eq!(fs::read(lib.l.path()).unwrap(), other);
}

#[test]
fn a_doc_from_the_tags_replaces_the_lyrics_file_it_was_read_beside() {
    let lib = Lib::new("cmd_lrc_from_tags", Some(PRIOR));
    // The view shows the tags' lyrics and still hands the hash of the lyrics file beside them.
    let mut doc = LyricsDoc::new();
    doc.lines = vec![Line::plain("[00:04.00]From the tags")];
    let read = Read {
        doc,
        hash: Some(content_hash(PRIOR)),
    };

    let done = lib.save(lib.l.f.track_id, &read).unwrap();

    assert_eq!(
        fs::read(lib.l.path()).unwrap(),
        b"[00:04.00]From the tags\n"
    );
    lib.undo(&done.undo_handle).unwrap();
    assert_eq!(fs::read(lib.l.path()).unwrap(), PRIOR);
}

#[test]
fn a_stale_undo_handle_reaches_nothing() {
    let lib = Lib::new("cmd_lrc_stale", Some(PRIOR));
    let first = lib.save(lib.l.f.track_id, &lib.edited()).unwrap();
    // The second save retires the first row, and its own row can take over the id.
    let second = lib.save(lib.l.f.track_id, &lib.edited()).unwrap();
    let no_save = Err("unavailable: no lyrics save to undo".to_string());

    assert_eq!(lib.undo(&first.undo_handle), no_save);
    assert_eq!(lib.undo("not a handle"), no_save);
    lib.undo(&second.undo_handle).unwrap();
}

#[test]
fn an_undo_after_an_outside_edit_is_refused() {
    for prior in [Some(PRIOR), None] {
        let lib = Lib::new("cmd_lrc_undo_edit", prior);
        let done = lib.save(lib.l.f.track_id, &lib.edited()).unwrap();
        let theirs = b"[00:01.00]Edited elsewhere\n";
        fs::write(lib.l.path(), theirs).unwrap();

        assert_eq!(lib.undo(&done.undo_handle), Err("changed".to_string()));
        assert_eq!(fs::read(lib.l.path()).unwrap(), theirs);
    }
}

#[test]
fn an_undo_of_a_create_removes_only_the_file_it_wrote() {
    let lib = Lib::new("cmd_lrc_undo_create", None);
    let done = lib.save(lib.l.f.track_id, &lib.edited()).unwrap();
    assert_eq!(lib.sidecar_column().as_deref(), Some("synced"));

    lib.undo(&done.undo_handle).unwrap();

    assert!(!lib.l.path().exists());
    assert_eq!(lib.sidecar_column(), None);
    assert_eq!(fs::read(lib.l.f.source()).unwrap(), lib.l.f.original);
    assert_eq!(
        lib.undo(&done.undo_handle),
        Err("unavailable: no lyrics save to undo".to_string())
    );
}

#[test]
fn a_handle_never_reaches_a_later_save_of_the_same_bytes() {
    let lib = Lib::new("cmd_lrc_round_trip", Some(PRIOR));
    let x = lib.edited();
    let first = lib.save(lib.l.f.track_id, &x).unwrap();
    let y = Read {
        doc: parse_bytes(b"[00:05.00]Y\n", None).unwrap(),
        hash: Some(content_hash(&fs::read(lib.l.path()).unwrap())),
    };
    lib.save(lib.l.f.track_id, &y).unwrap();
    let again = Read {
        doc: x.doc,
        hash: Some(content_hash(&fs::read(lib.l.path()).unwrap())),
    };
    let third = lib.save(lib.l.f.track_id, &again).unwrap();

    // The third save writes the bytes of the first, and its row can take over the first id.
    assert_eq!(
        lib.undo(&first.undo_handle),
        Err("unavailable: no lyrics save to undo".to_string())
    );
    lib.undo(&third.undo_handle).unwrap();
    assert_eq!(fs::read(lib.l.path()).unwrap(), b"[00:05.00]Y\n");
}

#[test]
fn a_handle_never_reaches_another_track_saved_with_the_same_bytes() {
    let lib = Lib::new("cmd_lrc_other_track", None);
    let f = &lib.l.f;
    fs::write(f.root.join("other.opus"), &f.original).unwrap();
    let roots = [ScanRoot {
        id: f.root_id,
        path: f.root.clone(),
        units: None,
    }];
    let cancel = Arc::new(AtomicBool::new(false));
    run_scan(&roots, &f.db_path, &cancel, 20, &HashMap::new(), |_| {}).unwrap();
    let other: i64 = f
        .conn
        .query_row(
            "SELECT id FROM tracks WHERE filename = 'other.opus'",
            [],
            |r| r.get(0),
        )
        .unwrap();

    let read = lib.edited();
    let first = lib.save(f.track_id, &read).unwrap();
    lib.undo(&first.undo_handle).unwrap();
    // The same bytes on another track, in a row that can take over the freed id.
    lib.save(other, &read).unwrap();

    assert_eq!(
        lib.undo(&first.undo_handle),
        Err("unavailable: no lyrics save to undo".to_string())
    );
    assert!(f.root.join("other.lrc").exists());
}

#[test]
fn a_save_and_an_undo_drop_the_cached_lyrics_of_the_track() {
    let lib = Lib::new("cmd_lrc_cache", Some(PRIOR));
    let key = Key::of(&lib.l.f.source(), "en", None).unwrap();
    let reads = std::cell::Cell::new(0);
    let read = || {
        lib.cache
            .get_or_read(lib.l.f.track_id, key.clone(), || {
                reads.set(reads.get() + 1);
                Ok(Sources::default())
            })
            .unwrap()
    };
    read();
    read();
    assert_eq!(reads.get(), 1);

    // Each write is then read under the old key, as a same-size rewrite in the same second leaves
    // it.
    let done = lib.save(lib.l.f.track_id, &lib.edited()).unwrap();
    read();
    assert_eq!(reads.get(), 2);

    lib.undo(&done.undo_handle).unwrap();
    read();
    assert_eq!(reads.get(), 3);
}

impl Lib {
    fn shift(&self, track_id: i64, ms: i64, hash: &str) -> Result<LyricsSaveResult, String> {
        shift_track(
            &self.state,
            &self.cache,
            track_id,
            ms,
            hash,
            Fault::NONE,
            &mut Vec::new(),
        )
    }

    fn hash(&self) -> String {
        content_hash(&fs::read(self.l.path()).unwrap())
    }
}

#[test]
fn a_shift_moves_the_offset_line_only_and_its_undo_puts_the_file_back() {
    let lib = Lib::new("cmd_lrc_shift", Some(PRIOR));
    let mut changed = Vec::new();

    let done = shift_track(
        &lib.state,
        &lib.cache,
        lib.l.f.track_id,
        -2500,
        &lib.hash(),
        Fault::NONE,
        &mut changed,
    )
    .unwrap();

    let doc = parse_bytes(&fs::read(lib.l.path()).unwrap(), None).unwrap();
    assert_eq!(doc.offset_ms, 2500);
    let stamps: Vec<_> = doc.lines.iter().flat_map(|l| l.stamps.clone()).collect();
    assert_eq!(stamps, vec![1000, 2500], "no stamp is rewritten");
    assert_eq!(changed, vec![lib.l.f.track_id]);

    lib.undo(&done.undo_handle).unwrap();
    assert_eq!(fs::read(lib.l.path()).unwrap(), PRIOR);
}

#[test]
fn a_shift_adds_to_an_existing_offset() {
    let prior = b"[offset:+500]\r\n[00:01.00]First line\r\n";
    let lib = Lib::new("cmd_lrc_shift_add", Some(prior));

    lib.shift(lib.l.f.track_id, -1000, &lib.hash()).unwrap();

    let doc = parse_bytes(&fs::read(lib.l.path()).unwrap(), None).unwrap();
    assert_eq!(doc.offset_ms, 1500);
}

#[test]
fn a_shift_is_refused_for_each_reason_and_writes_nothing() {
    let lib = Lib::new("cmd_lrc_shift_off", Some(PRIOR));
    let hash = lib.hash();
    let id = lib.l.f.track_id;
    db::set_setting(&lib.l.f.conn, "lyricsFiles", "0").unwrap();
    assert_eq!(lib.shift(id, -1000, &hash), Err("off".to_string()));
    db::set_setting(&lib.l.f.conn, "lyricsFiles", "1").unwrap();

    assert_eq!(
        lib.shift(id, -1000, "not-the-hash"),
        Err("changed".to_string())
    );
    assert_eq!(
        lib.shift(-4, -1000, &hash),
        Err("unavailable: not a library track".to_string())
    );

    let writable = fs::metadata(lib.l.path()).unwrap().permissions();
    let mut locked = writable.clone();
    locked.set_readonly(true);
    fs::set_permissions(lib.l.path(), locked).unwrap();
    let denied = lib.shift(id, -1000, &hash);
    fs::set_permissions(lib.l.path(), writable).unwrap();
    assert_eq!(denied, Err("denied".to_string()));

    assert_eq!(fs::read(lib.l.path()).unwrap(), PRIOR);
    assert_eq!(lib.l.f.staged(), Vec::<String>::new());
}

#[test]
fn a_shift_is_refused_without_a_lyrics_file_or_without_synced_lines() {
    let lib = Lib::new("cmd_lrc_shift_none", None);
    assert_eq!(
        lib.shift(lib.l.f.track_id, -1000, "any"),
        Err("changed".to_string())
    );

    let plain = b"just words\r\nmore words\r\n";
    let lib = Lib::new("cmd_lrc_shift_plain", Some(plain));
    assert_eq!(
        lib.shift(lib.l.f.track_id, -1000, &lib.hash()),
        Err("unavailable: the lyrics are not synced".to_string())
    );
    assert_eq!(fs::read(lib.l.path()).unwrap(), plain);
}

#[test]
fn a_shift_is_refused_for_an_offline_folder_and_a_missing_audio_file() {
    let lib = Lib::new("cmd_lrc_shift_offline", Some(PRIOR));
    let hash = lib.hash();
    let gone = lib.l.f.dir.path.join("unplugged");
    lib.l
        .f
        .conn
        .execute(
            "UPDATE roots SET path = ?1 WHERE id = ?2",
            params![gone.to_string_lossy(), lib.l.f.root_id],
        )
        .unwrap();
    assert_eq!(
        lib.shift(lib.l.f.track_id, -1000, &hash),
        Err("offline".to_string())
    );

    let lib = Lib::new("cmd_lrc_shift_missing", Some(PRIOR));
    let hash = lib.hash();
    fs::remove_file(lib.l.f.source()).unwrap();
    assert_eq!(
        lib.shift(lib.l.f.track_id, -1000, &hash),
        Err("missing".to_string())
    );
    assert_eq!(fs::read(lib.l.path()).unwrap(), PRIOR);
}

#[test]
fn a_shift_drops_the_cached_lyrics_of_the_track() {
    let lib = Lib::new("cmd_lrc_shift_cache", Some(PRIOR));
    let key = Key::of(&lib.l.f.source(), "en", None).unwrap();
    let reads = std::cell::Cell::new(0);
    let read = || {
        lib.cache
            .get_or_read(lib.l.f.track_id, key.clone(), || {
                reads.set(reads.get() + 1);
                Ok(Sources::default())
            })
            .unwrap()
    };
    read();
    lib.shift(lib.l.f.track_id, -1000, &lib.hash()).unwrap();
    read();
    assert_eq!(reads.get(), 2);
}

#[test]
fn a_line_stamped_at_ten_seconds_shows_at_eight_after_a_two_second_head_is_trimmed() {
    let prior = b"[00:10.00]Ten seconds in\r\n";
    let lib = Lib::new("cmd_lrc_shift_display", Some(prior));
    // The receipt sends the trimmed head negated, in whole milliseconds.
    let head_ms = (2.0_f64 * 1000.0).round() as i64;

    lib.shift(lib.l.f.track_id, -head_ms, &lib.hash()).unwrap();

    let doc = parse_bytes(&fs::read(lib.l.path()).unwrap(), None).unwrap();
    let shown: Vec<i64> = doc.timeline().iter().map(|t| t.time_ms).collect();
    assert_eq!(shown, vec![8000]);
}

#[test]
fn a_shift_of_a_latin_1_file_writes_utf_8_reports_it_and_its_undo_restores_the_bytes() {
    let prior = b"[ti:Chanson]\r\n[00:10.00]Le caf\xe9 est pr\xeat\r\n";
    let lib = Lib::new("cmd_lrc_shift_latin1", Some(prior));

    let done = lib.shift(lib.l.f.track_id, -2000, &lib.hash()).unwrap();

    assert!(done.reencoded);
    let written = fs::read(lib.l.path()).unwrap();
    let doc = parse_bytes(&written, None).unwrap();
    assert_eq!(doc.encoding, "UTF-8");
    assert_eq!(doc.offset_ms, 2000);
    assert!(std::str::from_utf8(&written)
        .unwrap()
        .contains("Le caf\u{e9} est pr\u{ea}t"));

    lib.undo(&done.undo_handle).unwrap();
    assert_eq!(fs::read(lib.l.path()).unwrap(), prior);
}

#[test]
fn a_save_over_a_tags_only_file_keeps_its_tag_lines_byte_for_byte() {
    const TAGS: &[u8] = b"[ti:Song]\r\n[offset:+120]\r\n";
    let lib = Lib::new("cmd_lrc_tags_only", Some(TAGS));
    let read = lib.edited();
    assert_eq!(read.doc.kind, crate::lyrics::model::LyricsKind::None);

    lib.save(lib.l.f.track_id, &read).unwrap();

    let written = fs::read(lib.l.path()).unwrap();
    assert!(
        written.starts_with(TAGS),
        "{}",
        String::from_utf8_lossy(&written)
    );
    assert!(String::from_utf8_lossy(&written).contains("Added"));
}
