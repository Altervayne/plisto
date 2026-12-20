// Points written in format 4, with the pinned boxes and before album notes. Format 4 is format 3 plus
// the two pinned box tables and the `pinned_boxes` meta column, frozen here the same way.

use std::path::{Path, PathBuf};

use rusqlite::types::Value;
use rusqlite::Connection;

use super::format::{content_hash, DATA_TABLES};
use super::format1_tests::{frozen_hash, frozen_point, Frozen};
use super::format3_tests::format_3;
use super::tests::{rows, seed, temp_dir, whole_state};
use super::*;
use crate::db;

const FORMAT_4_ADDED_SQL: &str = "
ALTER TABLE restore_point.meta ADD COLUMN pinned_boxes INTEGER;
CREATE TABLE restore_point.home_pins (
    id         INTEGER PRIMARY KEY,
    label      TEXT NOT NULL,
    mode       TEXT NOT NULL,
    created_at INTEGER NOT NULL,
    updated_at INTEGER NOT NULL
);
CREATE TABLE restore_point.home_pin_items (
    id       INTEGER PRIMARY KEY,
    pin_id   INTEGER NOT NULL,
    track_id INTEGER,
    album_id INTEGER,
    position INTEGER NOT NULL
);";

fn format_4() -> Frozen {
    let mut frozen = format_3();
    frozen.format = 4;
    frozen.app_version = "2.9.2";
    frozen.schema_version = 30;
    frozen.schema_sql.push(FORMAT_4_ADDED_SQL);
    frozen.tables.push((
        "home_pins",
        &["id", "label", "mode", "created_at", "updated_at"],
        "id",
    ));
    frozen.tables.push((
        "home_pin_items",
        &["id", "pin_id", "track_id", "album_id", "position"],
        "id",
    ));
    frozen
}

fn format_4_point(conn: &Connection, dir: &Path, now_ms: i64) -> PathBuf {
    frozen_point(conn, dir, now_ms, &format_4())
}

fn notes(conn: &Connection) -> Vec<Vec<Value>> {
    rows(conn, "SELECT * FROM album_notes ORDER BY album_id")
}

fn note(album: i64, body: &str, at: i64) -> Vec<Value> {
    vec![
        Value::Integer(album),
        Value::Text(body.to_string()),
        Value::Integer(at),
    ]
}

#[test]
fn the_format_4_hash_is_computed_as_before() {
    let conn = db::open_in_memory().unwrap();
    seed(&conn);
    assert!(!notes(&conn).is_empty(), "the fixture holds a note");
    let frozen = frozen_hash(&conn, "main", &format_4().tables);
    assert_eq!(content_hash(&conn, "main", 4).unwrap(), frozen);
    assert_ne!(content_hash(&conn, "main", 5).unwrap(), frozen);
}

#[test]
fn a_format_4_point_lists_loads_and_verifies() {
    let dir = temp_dir("format_4_load");
    let conn = db::open_in_memory().unwrap();
    seed(&conn);
    let point = format_4_point(&conn, &dir, 1000);

    let listed = list(&dir).unwrap();
    assert_eq!(listed.len(), 1);
    let PointStatus::Ready(meta) = &listed[0].status else {
        panic!("a format-4 point lists as ready: {:?}", listed[0].status);
    };
    assert_eq!(
        (meta.format, meta.pinned_boxes, meta.noted_albums),
        (4, Some(1), None)
    );
    load_point(&point).unwrap();

    // The hash is checked: a changed row is refused.
    Connection::open(&point)
        .unwrap()
        .execute("UPDATE home_pins SET label = 'Changed'", [])
        .unwrap();
    assert_eq!(
        load_point(&point).err().and_then(|e| e.refusal()),
        Some("integrity")
    );
    let _ = std::fs::remove_dir_all(&dir);
}

// The albums delete cascades every note away; the restore puts back, as they are now, the notes of the
// albums it recreates, and drops the note of an album the point does not hold.
#[test]
fn a_format_4_restore_keeps_the_live_notes_of_albums_it_recreates() {
    let dir = temp_dir("format_4_restore");
    let mut conn = db::open_in_memory().unwrap();
    seed(&conn);
    let original = whole_state(&conn);
    let point = format_4_point(&conn, &dir, 1000);

    conn.execute_batch(
        "UPDATE albums SET title = 'Changed' WHERE id = 1;
         UPDATE album_notes SET body = 'Written since', updated_at = 300 WHERE album_id = 1;
         INSERT INTO album_notes (album_id, body, updated_at) VALUES (2, 'On the single', 301);
         INSERT INTO albums (id, title, created_at, updated_at) VALUES (4, 'Since', 1, 1);
         INSERT INTO album_notes (album_id, body, updated_at) VALUES (4, 'Gone with it', 302);",
    )
    .unwrap();

    let loaded = load_point(&point).unwrap();
    let planned = plan_restore(&conn, &loaded).unwrap();
    let applied = apply_restore(&mut conn, &loaded, &dir, 2000, |_| {}).unwrap();
    assert_eq!(applied.summary, planned);
    assert_eq!((planned.noted_albums, planned.dropped_notes), (None, 1));
    assert_eq!(
        notes(&conn),
        vec![note(1, "Written since", 300), note(2, "On the single", 301)]
    );
    let restored = whole_state(&conn);
    for ((table, now), then) in DATA_TABLES.iter().zip(&restored).zip(&original) {
        if table.name != "album_notes" {
            assert_eq!(now, then, "{}", table.name);
        }
    }

    // The point saved before the restore is current, so restoring it brings back the notes it held.
    conn.execute("DELETE FROM album_notes", []).unwrap();
    let before = dir.join(applied.before.unwrap().file);
    let undone =
        apply_restore(&mut conn, &load_point(&before).unwrap(), &dir, 3000, |_| {}).unwrap();
    assert_eq!(undone.summary.noted_albums, Some(3));
    assert_eq!(
        rows(&conn, "SELECT album_id FROM album_notes ORDER BY album_id"),
        vec![
            vec![Value::Integer(1)],
            vec![Value::Integer(2)],
            vec![Value::Integer(4)]
        ]
    );
    let _ = std::fs::remove_dir_all(&dir);
}

// An album deleted after the point whose id a newer album took: the note belongs to the newer album, so
// it goes, and the point's album comes back without it.
#[test]
fn a_note_on_a_reused_album_id_is_dropped() {
    let dir = temp_dir("format_4_reused_album");
    let mut conn = db::open_in_memory().unwrap();
    seed(&conn);
    let point = format_4_point(&conn, &dir, 1000);

    conn.execute_batch(
        "DELETE FROM home_pin_items WHERE album_id = 1; DELETE FROM album_twin_dismissals;
         DELETE FROM album_tracks WHERE album_id = 1; DELETE FROM albums WHERE id = 1;
         INSERT INTO albums (id, title, created_at, updated_at) VALUES (1, 'Other', 500, 500);
         INSERT INTO album_tracks (album_id, track_id, track_no) VALUES (1, 6, 1);
         INSERT INTO album_notes (album_id, body, updated_at) VALUES (1, 'Not the record', 501);",
    )
    .unwrap();

    let loaded = load_point(&point).unwrap();
    let planned = plan_restore(&conn, &loaded).unwrap();
    let applied = apply_restore(&mut conn, &loaded, &dir, 2000, |_| {}).unwrap();
    assert_eq!(applied.summary, planned);
    assert_eq!(planned.dropped_notes, 1);
    assert_eq!(
        rows(&conn, "SELECT title FROM albums WHERE id = 1"),
        vec![vec![Value::Text("Record".to_string())]]
    );
    assert!(notes(&conn).is_empty());
    let _ = std::fs::remove_dir_all(&dir);
}
