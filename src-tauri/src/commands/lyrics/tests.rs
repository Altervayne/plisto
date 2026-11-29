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
    view_of(&load(cache, id, located, None).unwrap(), None)
}

fn view_source(
    conn: &Connection,
    cache: &LyricsCache,
    id: i64,
    source: Option<usize>,
) -> LyricsView {
    let located = locate(conn, id).unwrap();
    view_of(&load(cache, id, located, None).unwrap(), source)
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

// A sidecar plus a plain-text tag source, so there are two to pick from.
fn two_sources(dir: &Dir) -> (Connection, i64) {
    fs::write(dir.0.join("song.mp3"), b"x").unwrap();
    fs::write(
        dir.0.join("song.lrc"),
        "[00:01.00]one
",
    )
    .unwrap();
    let (conn, id) = library(&dir.0, "song.mp3", false);
    (conn, id)
}

#[test]
fn a_chosen_source_is_shown_and_the_rest_are_listed() {
    let dir = Dir::new("choose");
    let (conn, id) = two_sources(&dir);
    let cache = LyricsCache::default();
    let located = locate(&conn, id).unwrap();
    let loaded = load(&cache, id, located, None).unwrap();
    // The fixture's audio has no tags, so a second source is added to the loaded set directly.
    let mut sources = (*loaded.sources).clone();
    let mut tags = sources.found[0].clone();
    tags.info.kind = LyricsSourceKind::Tags;
    tags.info.name = None;
    tags.doc.kind = LyricsKind::Plain;
    sources.found.push(tags);
    let loaded = Loaded {
        sources: Arc::new(sources),
        ..loaded
    };
    let first = view_of(&loaded, None);
    assert_eq!(first.source_index, 0);
    assert_eq!(first.source.unwrap().kind, LyricsSourceKind::Sidecar);
    let second = view_of(&loaded, Some(1));
    assert_eq!(second.source_index, 1);
    assert_eq!(second.source.unwrap().kind, LyricsSourceKind::Tags);
    assert_eq!(second.doc.unwrap().kind, LyricsKind::Plain);
    assert_eq!(second.others.len(), 1);
    assert_eq!(second.others[0].kind, LyricsSourceKind::Sidecar);
    assert_eq!(second.sidecar_hash, first.sidecar_hash);
    assert!(first.sidecar_hash.is_some());
}

#[test]
fn an_unknown_source_falls_back_to_the_first() {
    let dir = Dir::new("fallback");
    let (conn, id) = two_sources(&dir);
    let cache = LyricsCache::default();
    let v = view_source(&conn, &cache, id, Some(7));
    assert_eq!(v.source_index, 0);
    assert_eq!(v.source.unwrap().kind, LyricsSourceKind::Sidecar);
    assert!(v.others.is_empty());
}

#[test]
fn a_tags_only_sidecar_rides_along_as_its_own_doc_while_the_tags_show() {
    use crate::lyrics::probe_p2::{minimal_mp3, raw_uslt, synchsafe};
    let dir = Dir::new("tags_only_sidecar");
    let frame = raw_uslt(4, b"eng", "", "from the tags");
    let mut mp3 = b"ID3".to_vec();
    mp3.extend_from_slice(&[4, 0, 0]);
    mp3.extend_from_slice(&synchsafe(frame.len()));
    mp3.extend(frame);
    mp3.extend(minimal_mp3());
    fs::write(dir.0.join("song.mp3"), mp3).unwrap();
    fs::write(dir.0.join("song.lrc"), "[ti:Song]\r\n[offset:+120]\r\n").unwrap();
    let (conn, id) = library(&dir.0, "song.mp3", false);

    let v = view(&conn, &LyricsCache::default(), id);
    assert_eq!(v.source.unwrap().kind, LyricsSourceKind::Tags);
    let sidecar = v.sidecar_doc.expect("the sidecar's doc");
    assert_eq!(sidecar.kind, LyricsKind::None);
    assert_eq!(sidecar.offset_ms, 120);
    let raws: Vec<_> = sidecar.lines.iter().map(|l| l.raw.as_str()).collect();
    assert_eq!(raws, ["[ti:Song]", "[offset:+120]"]);
    assert!(v.sidecar_hash.is_some());
}

#[test]
fn a_shown_sidecar_is_not_repeated_as_its_own_doc() {
    let dir = Dir::new("shown_sidecar");
    let (conn, id) = two_sources(&dir);
    let v = view(&conn, &LyricsCache::default(), id);
    assert_eq!(v.source.unwrap().kind, LyricsSourceKind::Sidecar);
    assert!(v.sidecar_doc.is_none());
}

// The view of an opened file at `audio` whose tags held `embedded`.
fn opened_view(audio: PathBuf, embedded: Option<&str>) -> LyricsView {
    let embedded = embedded.and_then(|text| crate::lyrics::source::tag_source(text, None));
    view_of(&load_opened(Some((audio, embedded)), None).unwrap(), None)
}

// No document, hash or door that a save could take.
fn assert_read_only(v: &LyricsView) {
    assert!(!v.editable && !v.shared_stem);
    assert!(v.sidecar_hash.is_none() && v.sidecar_doc.is_none());
}

#[test]
fn an_opened_file_reads_its_sidecar_read_only() {
    let dir = Dir::new("opened_sidecar");
    fs::write(dir.0.join("song.mp3"), b"x").unwrap();
    fs::write(dir.0.join("song.lrc"), "[00:01.00]one\n").unwrap();
    let v = opened_view(dir.0.join("song.mp3"), Some("Only words"));
    assert_eq!(v.doc.as_ref().unwrap().kind, LyricsKind::Synced);
    assert_eq!(v.source.as_ref().unwrap().kind, LyricsSourceKind::Sidecar);
    assert_eq!(v.others.len(), 1, "the tags come after the sidecar");
    assert_read_only(&v);
}

#[test]
fn an_opened_file_with_no_sidecar_shows_what_its_tags_held() {
    let dir = Dir::new("opened_tags");
    fs::write(dir.0.join("song.mp3"), b"x").unwrap();
    let v = opened_view(dir.0.join("song.mp3"), Some("[00:02.00]two\n"));
    assert_eq!(v.doc.as_ref().unwrap().kind, LyricsKind::Synced);
    assert_eq!(v.source.as_ref().unwrap().kind, LyricsSourceKind::Tags);
    assert!(v.others.is_empty());
    assert_read_only(&v);
}

#[test]
fn an_opened_file_with_no_lyrics_and_a_stream_item_read_as_none() {
    let dir = Dir::new("opened_none");
    fs::write(dir.0.join("song.mp3"), b"x").unwrap();
    // A sidecar holding only tag lines has nothing to show.
    fs::write(dir.0.join("song.lrc"), "[ti:Song]\n").unwrap();
    let v = opened_view(dir.0.join("song.mp3"), None);
    assert!(v.doc.is_none() && v.source.is_none());
    assert_read_only(&v);

    let stream = view_of(&load_opened(None, None).unwrap(), None);
    assert!(stream.doc.is_none());
    assert_read_only(&stream);
}
