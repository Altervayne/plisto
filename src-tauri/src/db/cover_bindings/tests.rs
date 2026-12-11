use rusqlite::{params, Connection};

use super::*;
use crate::db::{open_in_memory, set_album_cover, upsert_cover};
use crate::model::CoverRecord;

fn add_cover(conn: &Connection, hash: &str, kind: &str) -> i64 {
    upsert_cover(
        conn,
        &CoverRecord {
            content_hash: hash.to_string(),
            source_kind: kind.to_string(),
            origin_path: None,
            width: 600,
            height: 600,
            byte_len: 10,
            created_at: 1,
        },
    )
    .unwrap()
}

fn add_album(conn: &Connection) -> i64 {
    conn.execute(
        "INSERT INTO albums (title, created_at, updated_at) VALUES ('A', 1, 1)",
        [],
    )
    .unwrap();
    conn.last_insert_rowid()
}

fn add_playlist(conn: &Connection) -> i64 {
    conn.execute(
        "INSERT INTO playlists (name, created_at, updated_at) VALUES ('P', 1, 1)",
        [],
    )
    .unwrap();
    conn.last_insert_rowid()
}

fn add_track(conn: &Connection, path: &str) -> i64 {
    conn.execute(
        "INSERT INTO tracks (source_path, filename, ext, size_bytes, mtime, scanned_at)
         VALUES (?1, 'x.mp3', 'mp3', 1, 1, 1)",
        params![path],
    )
    .unwrap();
    conn.last_insert_rowid()
}

fn kept_rows(conn: &Connection) -> i64 {
    conn.query_row("SELECT COUNT(*) FROM cover_kept_art", [], |r| r.get(0))
        .unwrap()
}

fn binding(conn: &Connection, target: &CoverTarget) -> Option<(i64, String, Option<i64>)> {
    cover_binding(conn, target)
        .unwrap()
        .map(|b| (b.cover_id, b.source_kind, b.kept_art_id))
}

#[test]
fn a_library_cover_over_album_art_keeps_it_until_another_bind() {
    let mut conn = open_in_memory().unwrap();
    let album = add_album(&conn);
    let own = add_cover(&conn, "own", "imported");
    let library = add_cover(&conn, "lib", "library");
    let target = CoverTarget::Album { id: album };
    set_cover_binding(&mut conn, &target, Some(own), None, 5).unwrap();

    set_cover_binding(&mut conn, &target, Some(library), Some(own), 6).unwrap();
    assert_eq!(
        binding(&conn, &target),
        Some((library, "library".to_string(), Some(own)))
    );
    let updated: i64 = conn
        .query_row(
            "SELECT updated_at FROM albums WHERE id = ?1",
            params![album],
            |r| r.get(0),
        )
        .unwrap();
    assert!(updated > 1, "the album's updated_at is bumped");

    // Show your art: the kept cover is bound again and its row goes.
    set_cover_binding(&mut conn, &target, Some(own), None, 7).unwrap();
    assert_eq!(
        binding(&conn, &target),
        Some((own, "imported".to_string(), None))
    );
    assert_eq!(kept_rows(&conn), 0);
}

#[test]
fn every_other_writer_drops_the_kept_row() {
    let mut conn = open_in_memory().unwrap();
    let album = add_album(&conn);
    let own = add_cover(&conn, "own", "imported");
    let other = add_cover(&conn, "other", "imported");
    let library = add_cover(&conn, "lib", "library");
    let target = CoverTarget::Album { id: album };

    set_cover_binding(&mut conn, &target, Some(library), Some(own), 6).unwrap();
    set_album_cover(&conn, album, other, 8).unwrap();
    assert_eq!(kept_rows(&conn), 0, "a file bind drops it");

    set_cover_binding(&mut conn, &target, Some(library), Some(own), 9).unwrap();
    set_cover_binding(&mut conn, &target, None, None, 10).unwrap();
    assert_eq!(kept_rows(&conn), 0, "a clear drops it");
    assert_eq!(binding(&conn, &target), None);

    set_cover_binding(&mut conn, &target, Some(library), Some(own), 11).unwrap();
    set_cover_binding(&mut conn, &target, Some(library), None, 12).unwrap();
    assert_eq!(
        kept_rows(&conn),
        0,
        "a library bind without kept art drops it"
    );
}

#[test]
fn a_kept_row_is_read_only_behind_a_library_binding() {
    let conn = open_in_memory().unwrap();
    let album = add_album(&conn);
    let own = add_cover(&conn, "own", "imported");
    conn.execute(
        "INSERT INTO cover_kept_art (album_id, cover_id, kept_at) VALUES (?1, ?2, 1)",
        params![album, own],
    )
    .unwrap();
    conn.execute(
        "UPDATE albums SET cover_id = ?1 WHERE id = ?2",
        params![own, album],
    )
    .unwrap();
    let target = CoverTarget::Album { id: album };
    assert_eq!(
        binding(&conn, &target),
        Some((own, "imported".to_string(), None))
    );
}

#[test]
fn bad_bindings_and_targets_are_refused_with_nothing_written() {
    let mut conn = open_in_memory().unwrap();
    let album = add_album(&conn);
    let own = add_cover(&conn, "own", "imported");
    let library = add_cover(&conn, "lib", "library");
    let other_library = add_cover(&conn, "lib2", "library");
    let target = CoverTarget::Album { id: album };

    for (cover, kept) in [
        (Some(own), Some(own)),
        (None, Some(own)),
        (Some(library), Some(other_library)),
        (Some(999), None),
        (Some(library), Some(999)),
    ] {
        assert!(
            set_cover_binding(&mut conn, &target, cover, kept, 2).is_err(),
            "{cover:?} over {kept:?}"
        );
    }
    for bad in [
        CoverTarget::Album { id: 999 },
        CoverTarget::Playlist { id: 999 },
        CoverTarget::Tracks { ids: vec![] },
        CoverTarget::Tracks { ids: vec![999] },
        CoverTarget::Folder {
            path: "  ".to_string(),
        },
    ] {
        assert!(
            set_cover_binding(&mut conn, &bad, Some(own), None, 2).is_err(),
            "{bad:?}"
        );
    }
    assert_eq!(binding(&conn, &target), None);
    assert_eq!(kept_rows(&conn), 0);
}

#[test]
fn tracks_playlists_and_folders_bind_and_clear() {
    let mut conn = open_in_memory().unwrap();
    let own = add_cover(&conn, "own", "imported");
    let library = add_cover(&conn, "lib", "library");
    let a = add_track(&conn, "/music/a.mp3");
    let b = add_track(&conn, "/music/b.mp3");
    let playlist = add_playlist(&conn);
    let targets = [
        CoverTarget::Tracks { ids: vec![a, b] },
        CoverTarget::Playlist { id: playlist },
        CoverTarget::Folder {
            path: "/Music/Album".to_string(),
        },
    ];

    for target in &targets {
        set_cover_binding(&mut conn, target, Some(library), Some(own), 3).unwrap();
        assert_eq!(
            binding(&conn, target),
            Some((library, "library".to_string(), Some(own))),
            "{target:?}"
        );
    }
    assert_eq!(
        kept_rows(&conn),
        4,
        "one row per track, playlist and folder"
    );
    let folder: String = conn
        .query_row("SELECT folder_path FROM folder_covers", [], |r| r.get(0))
        .unwrap();
    assert_eq!(folder, normalize_path_key("/Music/Album"));

    for target in &targets {
        set_cover_binding(&mut conn, target, None, None, 4).unwrap();
        assert_eq!(binding(&conn, target), None, "{target:?}");
    }
    assert_eq!(kept_rows(&conn), 0);
}

#[test]
fn library_rows_describe_their_render_once() {
    let conn = open_in_memory().unwrap();
    let library = add_cover(&conn, "lib", "library");
    let meta = |id: &str| LibraryCoverMeta {
        library_id: id.to_string(),
        seed: "album:1".to_string(),
        title: "A".to_string(),
        draw_version: 1,
    };
    insert_library_cover(&conn, library, &meta("session-pipes"), 1).unwrap();
    insert_library_cover(&conn, library, &meta("riso-dots"), 2).unwrap();
    assert_eq!(
        library_cover_id(&conn, library).unwrap().as_deref(),
        Some("session-pipes")
    );
    assert_eq!(library_cover_id(&conn, 999).unwrap(), None);
}

#[test]
fn library_ids_are_short_lowercase_slugs() {
    assert!(valid_library_id("session-pipes"));
    assert!(valid_library_id("tile-07"));
    for bad in ["", "Session", "a b", "a_b", "a/b", &"x".repeat(65)] {
        assert!(!valid_library_id(bad), "{bad:?}");
    }
}
