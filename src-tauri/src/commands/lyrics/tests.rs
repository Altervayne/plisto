use super::*;
use crate::db;
use crate::dto::LyricsSourceKind;
use crate::lyrics::model::LyricsKind;
use std::fs;

struct Dir(PathBuf);

impl Dir {
    fn new(name: &str) -> Self {
        let dir =
            std::env::temp_dir().join(format!("plisto_lyrics_cmd_{}_{name}", std::process::id()));
        let _ = fs::remove_dir_all(&dir);
        fs::create_dir_all(&dir).unwrap();
        Dir(dir)
    }
}

impl Drop for Dir {
    fn drop(&mut self) {
        let _ = fs::remove_dir_all(&self.0);
    }
}

// An index holding one root and one track under it; returns the connection and the track id.
fn library(root: &Path, file: &str, missing: bool) -> (Connection, i64) {
    let conn = db::open_in_memory().unwrap();
    let root_text = root.to_string_lossy().into_owned();
    conn.execute(
        "INSERT INTO roots (root_key, path, added_at) VALUES (?1, ?2, 1)",
        params![root_text.to_lowercase(), root_text],
    )
    .unwrap();
    let root_id = conn.last_insert_rowid();
    let path = root.join(file).to_string_lossy().into_owned();
    conn.execute(
        "INSERT INTO tracks (source_path, display_path, filename, ext, size_bytes, mtime,
                             has_embedded_cover, scanned_at, root_id, missing_at)
         VALUES (?1, ?2, ?3, 'mp3', 1, 1, 0, 1, ?4, ?5)",
        params![
            path.to_lowercase(),
            path,
            file,
            root_id,
            missing.then_some(5)
        ],
    )
    .unwrap();
    let id = conn.last_insert_rowid();
    (conn, id)
}

fn view(conn: &Connection, cache: &LyricsCache, id: i64) -> LyricsView {
    let located = locate(conn, id).unwrap();
    view_of(&load(cache, id, located, None).unwrap())
}

#[test]
fn a_library_track_reads_its_sidecar() {
    let dir = Dir::new("sidecar");
    fs::write(dir.0.join("song.mp3"), b"x").unwrap();
    fs::write(dir.0.join("song.lrc"), "[00:01.00]one\n[00:02.00]two\n").unwrap();
    let (conn, id) = library(&dir.0, "song.mp3", false);
    let v = view(&conn, &LyricsCache::default(), id);
    assert_eq!(v.doc.unwrap().kind, LyricsKind::Synced);
    let source = v.source.unwrap();
    assert_eq!(source.kind, LyricsSourceKind::Sidecar);
    assert_eq!(source.name.as_deref(), Some("song.lrc"));
    assert!(v.others.is_empty() && v.editable && !v.shared_stem);
    let bytes = b"[00:01.00]one
[00:02.00]two
";
    assert_eq!(v.sidecar_hash, Some(crate::lyrics::content_hash(bytes)));
}

#[test]
fn a_sidecar_with_nothing_to_show_still_hands_its_hash() {
    let dir = Dir::new("blank_sidecar");
    fs::write(dir.0.join("song.mp3"), b"x").unwrap();
    fs::write(dir.0.join("song.lrc"), "").unwrap();
    let (conn, id) = library(&dir.0, "song.mp3", false);
    let v = view(&conn, &LyricsCache::default(), id);
    assert!(v.doc.is_none());
    assert_eq!(v.sidecar_hash, Some(crate::lyrics::content_hash(b"")));

    fs::remove_file(dir.0.join("song.lrc")).unwrap();
    assert_eq!(view(&conn, &LyricsCache::default(), id).sidecar_hash, None);
}

#[test]
fn a_second_audio_file_with_the_stem_marks_the_view_shared() {
    let dir = Dir::new("shared");
    fs::write(dir.0.join("song.mp3"), b"x").unwrap();
    fs::write(dir.0.join("song.flac"), b"x").unwrap();
    fs::write(dir.0.join("song.lrc"), "text").unwrap();
    let (conn, id) = library(&dir.0, "song.mp3", false);
    assert!(view(&conn, &LyricsCache::default(), id).shared_stem);
}

#[test]
fn a_negative_or_unknown_id_reads_as_none_and_not_editable() {
    let dir = Dir::new("none");
    let (conn, _) = library(&dir.0, "song.mp3", false);
    for id in [-4, 9999] {
        let v = view(&conn, &LyricsCache::default(), id);
        assert!(v.doc.is_none() && v.source.is_none() && v.others.is_empty());
        assert!(!v.editable);
    }
}

#[test]
fn an_offline_root_reads_as_none_not_an_error() {
    let dir = Dir::new("offline");
    let root = dir.0.join("gone");
    let (conn, id) = library(&root, "song.mp3", false);
    let v = view(&conn, &LyricsCache::default(), id);
    assert!(v.doc.is_none());
    assert!(v.editable);
}

#[test]
fn a_track_the_scan_flagged_gone_reads_as_none() {
    let dir = Dir::new("missing");
    fs::write(dir.0.join("song.mp3"), b"x").unwrap();
    fs::write(dir.0.join("song.lrc"), "text").unwrap();
    let (conn, id) = library(&dir.0, "song.mp3", true);
    assert!(view(&conn, &LyricsCache::default(), id).doc.is_none());
}

#[test]
fn the_language_comes_from_the_locale_setting() {
    let dir = Dir::new("locale");
    let (conn, id) = library(&dir.0, "song.mp3", false);
    assert_eq!(locate(&conn, id).unwrap().locale, "en");
    db::set_setting(&conn, "locale", "fr").unwrap();
    assert_eq!(locate(&conn, id).unwrap().locale, "fr");
}

#[test]
fn an_unknown_encoding_label_is_rejected() {
    let dir = Dir::new("encoding");
    fs::write(dir.0.join("song.mp3"), b"x").unwrap();
    fs::write(dir.0.join("song.lrc"), "text").unwrap();
    let (conn, id) = library(&dir.0, "song.mp3", false);
    let located = locate(&conn, id).unwrap();
    assert!(load(&LyricsCache::default(), id, located, Some("nope")).is_err());
}
