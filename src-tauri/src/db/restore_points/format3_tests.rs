// Points written in format 3, with the album twin dismissals and before pinned boxes. Format 3 is
// format 2 plus the dismissals table, frozen here the same way.

use std::path::{Path, PathBuf};

use rusqlite::types::Value;
use rusqlite::Connection;

use super::format::{content_hash, DATA_TABLES};
use super::format1_tests::{frozen_hash, frozen_point, Frozen};
use super::format2_tests::format_2;
use super::tests::{add_track, rows, seed, temp_dir, walk, whole_state, MAIN};
use super::*;
use crate::db;

const FORMAT_3_ADDED_SQL: &str = "
CREATE TABLE restore_point.album_twin_dismissals (
    album_lo     INTEGER NOT NULL,
    album_hi     INTEGER NOT NULL,
    dismissed_at INTEGER NOT NULL,
    PRIMARY KEY (album_lo, album_hi)
) WITHOUT ROWID;";

pub(super) fn format_3() -> Frozen {
    let mut frozen = format_2();
    frozen.format = 3;
    frozen.schema_version = 26;
    frozen.schema_sql.push(FORMAT_3_ADDED_SQL);
    frozen.tables.push((
        "album_twin_dismissals",
        &["album_lo", "album_hi", "dismissed_at"],
        "album_lo, album_hi",
    ));
    frozen
}

fn format_3_point(conn: &Connection, dir: &Path, now_ms: i64) -> PathBuf {
    frozen_point(conn, dir, now_ms, &format_3())
}

fn int(v: i64) -> Value {
    Value::Integer(v)
}

#[test]
fn the_format_3_hash_is_computed_as_before() {
    let conn = db::open_in_memory().unwrap();
    seed(&conn);
    let frozen = frozen_hash(&conn, "main", &format_3().tables);
    assert_eq!(content_hash(&conn, "main", 3).unwrap(), frozen);
    assert_ne!(content_hash(&conn, "main", 4).unwrap(), frozen);
}

#[test]
fn a_format_3_point_lists_loads_and_verifies() {
    let dir = temp_dir("format_3_load");
    let conn = db::open_in_memory().unwrap();
    seed(&conn);
    let point = format_3_point(&conn, &dir, 1000);

    let listed = list(&dir).unwrap();
    assert_eq!(listed.len(), 1);
    let PointStatus::Ready(meta) = &listed[0].status else {
        panic!("a format-3 point lists as ready: {:?}", listed[0].status);
    };
    assert_eq!(
        (meta.format, meta.rated_tracks, meta.pinned_boxes),
        (3, Some(1), None)
    );
    load_point(&point).unwrap();

    // The hash is checked: a changed row is refused.
    Connection::open(&point)
        .unwrap()
        .execute("UPDATE album_twin_dismissals SET dismissed_at = 1", [])
        .unwrap();
    assert_eq!(
        load_point(&point).err().and_then(|e| e.refusal()),
        Some("integrity")
    );
    let _ = std::fs::remove_dir_all(&dir);
}

#[test]
fn a_format_3_restore_brings_back_the_rest_and_leaves_the_pins() {
    let dir = temp_dir("format_3_restore");
    let mut conn = db::open_in_memory().unwrap();
    seed(&conn);
    let original = whole_state(&conn);
    let point = format_3_point(&conn, &dir, 1000);

    conn.execute_batch(
        "UPDATE albums SET title = 'Changed' WHERE id = 1;
         DELETE FROM album_twin_dismissals;
         UPDATE home_pins SET label = 'Later' WHERE id = 1;
         INSERT INTO home_pins (id, label, mode, created_at, updated_at) VALUES (2, 'New', 'both', 90, 90);
         INSERT INTO home_pin_items (id, pin_id, track_id, album_id, position) VALUES
            (3, 2, NULL, 1, 1), (4, 2, 6, NULL, 2);",
    )
    .unwrap();
    let live = whole_state(&conn);

    let loaded = load_point(&point).unwrap();
    let planned = plan_restore(&conn, &loaded).unwrap();
    let applied = apply_restore(&mut conn, &loaded, &dir, 2000, |_| {}).unwrap();
    assert_eq!(applied.summary, planned);
    assert_eq!(
        (
            applied.summary.pinned_boxes,
            applied.summary.dropped_pin_items
        ),
        (None, 0)
    );
    let restored = whole_state(&conn);
    let tables = DATA_TABLES.iter().zip(&restored).zip(&original).zip(&live);
    for (((table, now), then), before) in tables {
        match table.name {
            "home_pins" | "home_pin_items" => {
                assert_eq!(now, before, "{} stay as they are", table.name)
            }
            _ => assert_eq!(now, then, "{}", table.name),
        }
    }
    let _ = std::fs::remove_dir_all(&dir);
}

// The albums delete cascades every pinned album item away; the restore puts back those whose album it
// recreates, turns one whose album it does not into that album's tracks, and drops an empty one.
#[test]
fn pinned_album_items_survive_a_format_3_restore() {
    let dir = temp_dir("format_3_pinned_albums");
    let mut conn = db::open_in_memory().unwrap();
    seed(&conn);
    let point = format_3_point(&conn, &dir, 1000);

    add_track(&conn, 7, 1, &walk(MAIN, &["G.flac"]), true);
    conn.execute_batch(
        "INSERT INTO albums (id, title, created_at, updated_at) VALUES (4, 'Since', 1, 1), (5, 'Empty', 1, 1);
         INSERT INTO album_tracks (album_id, track_id, track_no) VALUES (4, 6, 1), (4, 7, 2);
         INSERT INTO home_pins (id, label, mode, created_at, updated_at) VALUES (2, 'Mixed', 'both', 90, 90);
         INSERT INTO home_pin_items (id, pin_id, track_id, album_id, position) VALUES
            (10, 2, 4, NULL, 1), (11, 2, NULL, 4, 2), (12, 2, NULL, 1, 3), (13, 2, NULL, 5, 4),
            (14, 2, 7, NULL, 5);",
    )
    .unwrap();
    let first_box = rows(
        &conn,
        "SELECT * FROM home_pin_items WHERE pin_id = 1 ORDER BY id",
    );

    let loaded = load_point(&point).unwrap();
    let planned = plan_restore(&conn, &loaded).unwrap();
    let applied = apply_restore(&mut conn, &loaded, &dir, 2000, |_| {}).unwrap();
    assert_eq!(applied.summary, planned);
    assert_eq!(
        (planned.dissolved_pin_items, planned.dropped_pin_items),
        (1, 1)
    );
    assert_eq!(
        rows(
            &conn,
            "SELECT * FROM home_pin_items WHERE pin_id = 1 ORDER BY id"
        ),
        first_box,
        "an item of an album the point holds comes back as it was"
    );
    assert_eq!(
        rows(
            &conn,
            "SELECT track_id, album_id, position FROM home_pin_items WHERE pin_id = 2 ORDER BY position, id"
        ),
        vec![
            vec![int(4), Value::Null, int(1)],
            vec![int(6), Value::Null, int(2)],
            vec![Value::Null, int(1), int(3)],
            vec![int(7), Value::Null, int(4)],
        ],
        "album 4 becomes its tracks less the one the box holds, album 5 holds none and goes"
    );
    assert_eq!(
        rows(
            &conn,
            "SELECT id FROM home_pin_items WHERE album_id = 1 AND pin_id = 2"
        ),
        vec![vec![int(12)]],
        "a kept album item keeps its id"
    );
    let _ = std::fs::remove_dir_all(&dir);
}

// An album deleted after the point whose id a newer album took: the pinned newer album is not the
// point's, so it becomes its tracks and the point's album comes back unpinned.
#[test]
fn a_pinned_album_on_a_reused_id_becomes_its_tracks() {
    let dir = temp_dir("format_3_reused_album");
    let mut conn = db::open_in_memory().unwrap();
    seed(&conn);
    conn.execute("DELETE FROM home_pin_items WHERE album_id = 1", [])
        .unwrap();
    let point = format_3_point(&conn, &dir, 1000);

    conn.execute_batch(
        "DELETE FROM album_twin_dismissals; DELETE FROM album_tracks WHERE album_id = 1;
         DELETE FROM albums WHERE id = 1;
         INSERT INTO albums (id, title, created_at, updated_at) VALUES (1, 'Other', 500, 500);
         INSERT INTO album_tracks (album_id, track_id, track_no) VALUES (1, 6, 1);
         INSERT INTO home_pin_items (id, pin_id, track_id, album_id, position) VALUES (20, 1, NULL, 1, 2);",
    )
    .unwrap();

    let loaded = load_point(&point).unwrap();
    let planned = plan_restore(&conn, &loaded).unwrap();
    let applied = apply_restore(&mut conn, &loaded, &dir, 2000, |_| {}).unwrap();
    assert_eq!(applied.summary, planned);
    assert_eq!(
        (planned.dissolved_pin_items, planned.dropped_pin_items),
        (1, 0)
    );
    assert_eq!(
        rows(&conn, "SELECT title FROM albums WHERE id = 1"),
        vec![vec![Value::Text("Record".to_string())]]
    );
    assert_eq!(
        rows(
            &conn,
            "SELECT track_id, album_id, position FROM home_pin_items ORDER BY position, id"
        ),
        vec![
            vec![int(5), Value::Null, int(1)],
            vec![int(6), Value::Null, int(2)],
        ]
    );
    let _ = std::fs::remove_dir_all(&dir);
}
