// Points written in format 2, with ratings and before the album twin dismissals. Format 2 is format 1
// plus the ratings table and the `rated_tracks` meta column, frozen here the same way.

use std::path::{Path, PathBuf};

use rusqlite::Connection;

use super::format::{content_hash, DATA_TABLES};
use super::format1_tests::{format_1, frozen_hash, frozen_point, ratings, Frozen};
use super::tests::{seed, temp_dir, whole_state};
use super::*;
use crate::db;

const FORMAT_2_ADDED_SQL: &str = "
ALTER TABLE restore_point.meta ADD COLUMN rated_tracks INTEGER;
CREATE TABLE restore_point.track_ratings (
    track_id     INTEGER PRIMARY KEY,
    stars        INTEGER,
    favourite    INTEGER NOT NULL,
    favourite_at INTEGER,
    updated_at   INTEGER NOT NULL
);";

pub(super) fn format_2() -> Frozen {
    let mut frozen = format_1();
    frozen.format = 2;
    frozen.app_version = "2.9.0";
    frozen.schema_version = 25;
    frozen.schema_sql.push(FORMAT_2_ADDED_SQL);
    frozen.tables.push((
        "track_ratings",
        &[
            "track_id",
            "stars",
            "favourite",
            "favourite_at",
            "updated_at",
        ],
        "track_id",
    ));
    frozen
}

fn format_2_point(conn: &Connection, dir: &Path, now_ms: i64) -> PathBuf {
    frozen_point(conn, dir, now_ms, &format_2())
}

fn dismissals(conn: &Connection) -> i64 {
    conn.query_row("SELECT COUNT(*) FROM album_twin_dismissals", [], |r| {
        r.get(0)
    })
    .unwrap()
}

#[test]
fn the_format_2_hash_is_computed_as_before() {
    let conn = db::open_in_memory().unwrap();
    seed(&conn);
    assert!(dismissals(&conn) > 0, "the fixture dismisses a pair");
    let frozen = frozen_hash(&conn, "main", &format_2().tables);
    assert_eq!(content_hash(&conn, "main", 2).unwrap(), frozen);
    assert_ne!(content_hash(&conn, "main", 3).unwrap(), frozen);
}

#[test]
fn a_format_2_point_lists_loads_and_verifies() {
    let dir = temp_dir("format_2_load");
    let conn = db::open_in_memory().unwrap();
    seed(&conn);
    let point = format_2_point(&conn, &dir, 1000);

    let listed = list(&dir).unwrap();
    assert_eq!(listed.len(), 1);
    let PointStatus::Ready(meta) = &listed[0].status else {
        panic!("a format-2 point lists as ready: {:?}", listed[0].status);
    };
    assert_eq!((meta.format, meta.rated_tracks), (2, Some(1)));
    assert!(load_point(&point).unwrap().holds_ratings());

    // The hash is checked: a changed row is refused.
    Connection::open(&point)
        .unwrap()
        .execute("UPDATE track_ratings SET stars = 1", [])
        .unwrap();
    assert_eq!(
        load_point(&point).err().and_then(|e| e.refusal()),
        Some("integrity")
    );
    let _ = std::fs::remove_dir_all(&dir);
}

// A format-2 point holds no dismissals, and emptying `albums` cascades the live ones away. The pinned
// boxes stay as they are.
#[test]
fn a_format_2_restore_brings_back_the_rest_clears_the_dismissals_and_keeps_the_pins() {
    let dir = temp_dir("format_2_restore");
    let mut conn = db::open_in_memory().unwrap();
    seed(&conn);
    let original = whole_state(&conn);
    let rated = ratings(&conn);
    let point = format_2_point(&conn, &dir, 1000);

    conn.execute_batch(
        "UPDATE track_ratings SET stars = 1, updated_at = 80 WHERE track_id = 2;
         UPDATE albums SET title = 'Changed' WHERE id = 1;
         UPDATE home_pins SET label = 'Later' WHERE id = 1;
         INSERT INTO home_pin_items (id, pin_id, track_id, album_id, position) VALUES (3, 1, 6, NULL, 3);",
    )
    .unwrap();
    assert!(dismissals(&conn) > 0);
    let live = whole_state(&conn);

    let loaded = load_point(&point).unwrap();
    let planned = plan_restore(&conn, &loaded).unwrap();
    let applied = apply_restore(&mut conn, &loaded, &dir, 2000, |_| {}).unwrap();
    assert_eq!(applied.summary, planned);
    assert_eq!(applied.summary.rated_tracks, Some(1));
    assert_eq!(applied.summary.pinned_boxes, None);
    assert_eq!(ratings(&conn), rated);
    let restored = whole_state(&conn);
    let tables = DATA_TABLES.iter().zip(&restored).zip(&original).zip(&live);
    for (((table, now), then), before) in tables {
        match table.name {
            "album_twin_dismissals" => {
                assert!(now.is_empty(), "the dismissals cascade with the albums")
            }
            "home_pins" | "home_pin_items" => assert_eq!(now, before, "{} stay as they are", table.name),
            _ => assert_eq!(now, then, "{}", table.name),
        }
    }
    let _ = std::fs::remove_dir_all(&dir);
}
