use std::io::Cursor;
use std::path::PathBuf;
use std::sync::atomic::{AtomicU32, Ordering};
use std::sync::Arc;

use image::{DynamicImage, ImageFormat, Rgb, RgbImage};
use rusqlite::Connection;

use super::*;
use crate::commands::album_covers::resolve_albums;
use crate::commands::covers::{import_from_disk, prepare_playlist_cover, resolve_at};
use crate::covers::auto::{AutoCoverState, SETTING_COVER_AUTO};
use crate::covers::auto_cover_path;
use crate::dto::{CoverRef, CoverSource};

struct TempDir {
    path: PathBuf,
}

impl TempDir {
    fn new(tag: &str) -> Self {
        static COUNTER: AtomicU32 = AtomicU32::new(0);
        let n = COUNTER.fetch_add(1, Ordering::Relaxed);
        let path =
            std::env::temp_dir().join(format!("plisto_autocov_{tag}_{}_{n}", std::process::id()));
        std::fs::create_dir_all(&path).unwrap();
        Self { path }
    }

    // A subfolder holding one track path, with a cover image beside it when `art` is set.
    fn folder(&self, name: &str, art: bool) -> String {
        let dir = self.path.join(name);
        std::fs::create_dir_all(&dir).unwrap();
        if art {
            std::fs::write(dir.join("cover.png"), png_bytes(40)).unwrap();
        }
        dir.join("song.mp3").to_string_lossy().into_owned()
    }
}

impl Drop for TempDir {
    fn drop(&mut self) {
        let _ = std::fs::remove_dir_all(&self.path);
    }
}

fn png_bytes(edge: u32) -> Vec<u8> {
    let img = RgbImage::from_pixel(edge, edge, Rgb([10, 90, 20]));
    let mut buf = Cursor::new(Vec::new());
    DynamicImage::ImageRgb8(img)
        .write_to(&mut buf, ImageFormat::Png)
        .unwrap();
    buf.into_inner()
}

fn jpeg_bytes(edge: u32) -> Vec<u8> {
    let img = RgbImage::from_pixel(edge, edge, Rgb([200, 40, 40]));
    let mut buf = Cursor::new(Vec::new());
    DynamicImage::ImageRgb8(img)
        .write_to(&mut buf, ImageFormat::Jpeg)
        .unwrap();
    buf.into_inner()
}

fn insert_track(conn: &Connection, source_path: &str, title: &str) -> i64 {
    conn.execute(
        "INSERT INTO tracks (source_path, filename, ext, size_bytes, mtime, has_embedded_cover, raw_title, scanned_at)
         VALUES (?1, 'song.mp3', 'mp3', 10, 20, 0, ?2, 30)",
        rusqlite::params![source_path, title],
    )
    .unwrap();
    conn.last_insert_rowid()
}

fn make_album(conn: &mut Connection, title: &str, tracks: &[i64]) -> i64 {
    db::create_album(conn, Some(title.into()), None, None, None, None, tracks, "album", 1)
        .unwrap()
        .id
}

fn state_with(covers: &TempDir, on: bool) -> AppState {
    let mut state = AppState::for_test(db::open_in_memory().unwrap(), covers.path.clone());
    state.auto_covers = Arc::new(AutoCoverState::for_test(on));
    state
}

fn read(state: &AppState, track_id: i64) -> Option<CoverRef> {
    tauri::async_runtime::block_on(resolve_at(state, track_id, THUMB_EDGE, false)).unwrap()
}

fn read_album(state: &AppState, album_id: i64) -> Option<CoverRef> {
    tauri::async_runtime::block_on(resolve_albums(state, &[album_id], THUMB_EDGE))
        .unwrap()
        .remove(0)
        .cover
}

// Stores a render for every request waiting, as the front end would.
fn render_wanted(state: &AppState) -> usize {
    let requests = state.auto_covers.take();
    for request in &requests {
        let jpeg = jpeg_bytes(request.edge);
        check_render(&jpeg, request.edge).unwrap();
        store_auto_render(&state.covers_dir, &request.key, request.edge, &jpeg).unwrap();
        state.auto_covers.complete(&request.key, request.edge);
    }
    requests.len()
}

#[test]
fn a_member_falls_to_the_album_cover_then_the_first_member_art_then_automatic() {
    let covers = TempDir::new("covers");
    let music = TempDir::new("music");
    let state = state_with(&covers, true);
    let (first, bare, album) = {
        let mut conn = state.db.lock().unwrap();
        let first = insert_track(&conn, &music.folder("a", true), "One");
        let bare = insert_track(&conn, &music.folder("b", false), "Two");
        let album = make_album(&mut conn, "Album", &[first, bare]);
        (first, bare, album)
    };

    let cover = read(&state, bare).expect("the first member's art stands in");
    assert_eq!(cover.source, CoverSource::Adjacent);
    assert_eq!(read(&state, first).unwrap().path, cover.path);

    let guard = crate::covers::InFlightGuard::default();
    let picked = covers.path.join("picked.png");
    std::fs::write(&picked, png_bytes(64)).unwrap();
    let (record, _, _, _) =
        import_from_disk(&covers.path, &guard, &picked.to_string_lossy(), 100).unwrap();
    {
        let conn = state.db.lock().unwrap();
        let cover_id = db::upsert_cover(&conn, &record).unwrap();
        db::set_album_cover(&conn, album, cover_id, 2).unwrap();
    }
    let cover = read(&state, bare).expect("the album's bound cover stands in");
    assert_eq!(cover.source, CoverSource::Imported);
    assert_eq!(
        read(&state, first).unwrap().source,
        CoverSource::Adjacent,
        "own art still wins"
    );
}

#[test]
fn coverless_items_wear_their_automatic_cover_once_rendered() {
    let covers = TempDir::new("covers");
    let music = TempDir::new("music");
    let state = state_with(&covers, true);
    let (first, second, album, loose) = {
        let mut conn = state.db.lock().unwrap();
        let first = insert_track(&conn, &music.folder("c", false), "One");
        let second = insert_track(&conn, &music.folder("d", false), "Two");
        let album = make_album(&mut conn, "Night", &[first, second]);
        let loose = insert_track(&conn, &music.folder("e", false), "Loose");
        (first, second, album, loose)
    };

    assert!(read(&state, second).is_none(), "a miss answers no cover");
    assert!(read_album(&state, album).is_none());
    assert!(read(&state, loose).is_none());
    assert_eq!(render_wanted(&state), 2, "the album and the loose track, once each");

    let member = read(&state, second).expect("the render is served");
    assert_eq!(member.source, CoverSource::Automatic);
    assert_eq!(member.width, THUMB_EDGE as i64);
    assert_eq!(read(&state, first).unwrap().path, member.path);
    assert_eq!(read_album(&state, album).unwrap().path, member.path);

    let settings = state.auto_covers.settings();
    let pick = settings.pick(album_seed(album), Some("Night")).unwrap();
    assert_eq!(member.library_id.as_deref(), Some(pick.library_id.as_str()));
    assert_eq!(
        member.path,
        auto_cover_path(&covers.path, &pick.key, THUMB_EDGE).to_string_lossy()
    );

    let own = read(&state, loose).unwrap();
    assert_ne!(own.path, member.path, "a loose track wears its own seed");
}

#[test]
fn a_playlist_is_never_filled() {
    let covers = TempDir::new("covers");
    let state = state_with(&covers, true);
    let conn = state.db.lock().unwrap();
    let playlist = db::create_playlist(&conn, Some("Mix".into()), 1).unwrap();
    assert!(prepare_playlist_cover(&conn, &covers.path, playlist.id, THUMB_EDGE)
        .unwrap()
        .is_none());
    drop(conn);
    assert!(state.auto_covers.take().is_empty());
}

#[test]
fn with_the_switch_off_nothing_is_automatic() {
    let covers = TempDir::new("covers");
    let music = TempDir::new("music");
    let state = state_with(&covers, true);
    let (member, album, loose) = {
        let mut conn = state.db.lock().unwrap();
        let member = insert_track(&conn, &music.folder("f", false), "One");
        let album = make_album(&mut conn, "Quiet", &[member]);
        let loose = insert_track(&conn, &music.folder("g", false), "Loose");
        (member, album, loose)
    };
    read(&state, member);
    read(&state, loose);
    render_wanted(&state);
    assert!(read(&state, member).is_some());

    state.auto_covers.apply_setting(SETTING_COVER_AUTO, "0");
    assert!(read(&state, member).is_none());
    assert!(read(&state, loose).is_none());
    assert!(read_album(&state, album).is_none());
    assert!(state.auto_covers.take().is_empty(), "nothing is asked for");
}

#[test]
fn a_renamed_album_asks_for_a_new_render_only_when_its_cover_draws_the_title() {
    let covers = TempDir::new("covers");
    let music = TempDir::new("music");
    let state = state_with(&covers, true);
    let album = {
        let mut conn = state.db.lock().unwrap();
        let member = insert_track(&conn, &music.folder("h", false), "One");
        make_album(&mut conn, "Before", &[member])
    };
    read_album(&state, album);
    render_wanted(&state);
    let before = read_album(&state, album).unwrap();

    state
        .db
        .lock()
        .unwrap()
        .execute("UPDATE albums SET title = 'After' WHERE id = ?1", [album])
        .unwrap();
    let uses_title = crate::covers::library::catalog()
        .iter()
        .find(|c| Some(c.id.as_str()) == before.library_id.as_deref())
        .unwrap()
        .uses_title;
    let after = read_album(&state, album);
    assert_eq!(after.is_none(), uses_title);
}

#[test]
fn the_summary_counts_items_with_no_art_and_lists_each_folder_once() {
    let music = TempDir::new("summary");
    let mut conn = db::open_in_memory().unwrap();
    let with_art = insert_track(&conn, &music.folder("art", true), "A");
    let bare_member = insert_track(&conn, &music.folder("bare", false), "B");
    let loose_bare = insert_track(&conn, &music.folder("loose", false), "C");
    insert_track(&conn, &music.folder("art2", true), "D");
    let loose_embedded = insert_track(&conn, &music.folder("emb", false), "E");
    conn.execute(
        "UPDATE tracks SET has_embedded_cover = 1 WHERE id = ?1",
        [loose_embedded],
    )
    .unwrap();
    make_album(&mut conn, "Has art", &[with_art]);
    let coverless = make_album(&mut conn, "No art", &[bare_member]);

    let candidates = db::coverless_candidates(&conn).unwrap();
    let folders = db::covered_folders(&conn).unwrap();
    let cache = count_coverless((0, 0), candidates, folders);
    assert_eq!((cache.albums, cache.singles, cache.tracks), (1, 0, 1));
    let seeds: Vec<String> = cache.samples.iter().map(|s| s.2.clone()).collect();
    assert_eq!(seeds, vec![album_seed(coverless), track_seed(loose_bare)]);
    assert_eq!(
        cache.albums_list,
        vec![(coverless, false, Some("No art".to_string()))],
        "the albums with no art are listed for the export line"
    );
}
