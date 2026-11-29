// Points written in format 1, before ratings. The schema, captured tables and content hash below are
// frozen copies of that format, so a format-1 point is built here exactly as it was written, whatever
// the current format holds.

use std::path::{Path, PathBuf};

use rusqlite::types::ValueRef;
use rusqlite::{params, Connection};

use super::format::content_hash;
use super::tests::{add_track, rows, seed, temp_dir, walk, whole_state, MAIN};
use super::*;
use crate::db;

const FORMAT_1_SCHEMA_SQL: &str = "
CREATE TABLE restore_point.meta (
    id             INTEGER PRIMARY KEY CHECK (id = 1),
    format         INTEGER NOT NULL,
    app_version    TEXT NOT NULL,
    schema_version INTEGER NOT NULL,
    created_at     INTEGER NOT NULL,
    reason         TEXT NOT NULL,
    detail         TEXT,
    albums         INTEGER NOT NULL,
    singles        INTEGER NOT NULL,
    playlists      INTEGER NOT NULL,
    filed_tracks   INTEGER NOT NULL,
    edited_tracks  INTEGER NOT NULL,
    genre_tracks   INTEGER NOT NULL,
    content_hash   TEXT NOT NULL
);
CREATE TABLE restore_point.roots (
    id       INTEGER PRIMARY KEY,
    path     TEXT NOT NULL,
    root_key TEXT
);
CREATE TABLE restore_point.tracks (
    id            INTEGER PRIMARY KEY,
    root_id       INTEGER,
    rel_path      TEXT NOT NULL,
    path_key      TEXT,
    size_bytes    INTEGER NOT NULL,
    duration_secs REAL
);
CREATE TABLE restore_point.covers (
    id           INTEGER PRIMARY KEY,
    content_hash TEXT NOT NULL
);
CREATE TABLE restore_point.albums (
    id           INTEGER PRIMARY KEY,
    title        TEXT,
    album_artist TEXT,
    year         INTEGER,
    genre        TEXT,
    cover_id     INTEGER,
    created_at   INTEGER NOT NULL,
    updated_at   INTEGER NOT NULL,
    kind         TEXT NOT NULL,
    visualizer   TEXT
);
CREATE TABLE restore_point.album_tracks (
    album_id       INTEGER NOT NULL,
    track_id       INTEGER NOT NULL,
    track_no       INTEGER,
    keep_own_cover INTEGER NOT NULL,
    PRIMARY KEY (album_id, track_id)
) WITHOUT ROWID;
CREATE TABLE restore_point.playlists (
    id          INTEGER PRIMARY KEY,
    name        TEXT,
    created_at  INTEGER NOT NULL,
    updated_at  INTEGER NOT NULL,
    description TEXT,
    cover_id    INTEGER
);
CREATE TABLE restore_point.playlist_tracks (
    id          INTEGER PRIMARY KEY,
    playlist_id INTEGER NOT NULL,
    track_id    INTEGER,
    album_id    INTEGER,
    keep_order  INTEGER NOT NULL,
    position    INTEGER NOT NULL
);
CREATE TABLE restore_point.track_edits (
    track_id     INTEGER PRIMARY KEY,
    title        TEXT,
    artist       TEXT,
    album        TEXT,
    album_artist TEXT,
    year         INTEGER,
    disc_no      INTEGER,
    updated_at   INTEGER NOT NULL
);
CREATE TABLE restore_point.genres (
    id         INTEGER PRIMARY KEY,
    name       TEXT NOT NULL,
    name_key   TEXT NOT NULL,
    created_at INTEGER NOT NULL
);
CREATE TABLE restore_point.track_genres (
    track_id INTEGER NOT NULL,
    genre_id INTEGER NOT NULL,
    position INTEGER NOT NULL,
    PRIMARY KEY (track_id, genre_id)
) WITHOUT ROWID;
CREATE TABLE restore_point.track_covers (
    track_id   INTEGER PRIMARY KEY,
    cover_id   INTEGER NOT NULL,
    created_at INTEGER NOT NULL
);
CREATE TABLE restore_point.track_visualizers (
    track_id   INTEGER PRIMARY KEY,
    kind       TEXT NOT NULL,
    updated_at INTEGER NOT NULL
);";

// (name, columns, key) of every table format 1 captures, in its hash order.
const FORMAT_1_TABLES: &[(&str, &[&str], &str)] = &[
    (
        "albums",
        &[
            "id",
            "title",
            "album_artist",
            "year",
            "genre",
            "cover_id",
            "created_at",
            "updated_at",
            "kind",
            "visualizer",
        ],
        "id",
    ),
    (
        "album_tracks",
        &["album_id", "track_id", "track_no", "keep_own_cover"],
        "album_id, track_id",
    ),
    (
        "playlists",
        &[
            "id",
            "name",
            "created_at",
            "updated_at",
            "description",
            "cover_id",
        ],
        "id",
    ),
    (
        "playlist_tracks",
        &[
            "id",
            "playlist_id",
            "track_id",
            "album_id",
            "keep_order",
            "position",
        ],
        "id",
    ),
    (
        "track_edits",
        &[
            "track_id",
            "title",
            "artist",
            "album",
            "album_artist",
            "year",
            "disc_no",
            "updated_at",
        ],
        "track_id",
    ),
    ("genres", &["id", "name", "name_key", "created_at"], "id"),
    (
        "track_genres",
        &["track_id", "genre_id", "position"],
        "track_id, genre_id",
    ),
    (
        "track_covers",
        &["track_id", "cover_id", "created_at"],
        "track_id",
    ),
    (
        "track_visualizers",
        &["track_id", "kind", "updated_at"],
        "track_id",
    ),
];

// The format-1 content hash of `schema`.
fn format_1_hash(conn: &Connection, schema: &str) -> String {
    fn feed_bytes(hasher: &mut blake3::Hasher, bytes: &[u8]) {
        hasher.update(&(bytes.len() as u64).to_le_bytes());
        hasher.update(bytes);
    }
    let mut hasher = blake3::Hasher::new();
    for (name, columns, key) in FORMAT_1_TABLES {
        hasher.update(&[0xfe]);
        feed_bytes(&mut hasher, name.as_bytes());
        let sql = format!(
            "SELECT {} FROM {schema}.{name} ORDER BY {key}",
            columns.join(", ")
        );
        let mut stmt = conn.prepare(&sql).unwrap();
        let mut found = stmt.query([]).unwrap();
        while let Some(row) = found.next().unwrap() {
            hasher.update(&[0xfd]);
            for i in 0..columns.len() {
                match row.get_ref(i).unwrap() {
                    ValueRef::Null => {
                        hasher.update(&[0]);
                    }
                    ValueRef::Integer(v) => {
                        hasher.update(&[1]);
                        hasher.update(&v.to_le_bytes());
                    }
                    ValueRef::Real(v) => {
                        hasher.update(&[2]);
                        hasher.update(&v.to_bits().to_le_bytes());
                    }
                    ValueRef::Text(v) => {
                        hasher.update(&[3]);
                        feed_bytes(&mut hasher, v);
                    }
                    ValueRef::Blob(v) => {
                        hasher.update(&[4]);
                        feed_bytes(&mut hasher, v);
                    }
                }
            }
        }
    }
    hasher.finalize().to_hex().to_string()
}

// A format-1 point of the library on `conn`, as `rp-<now_ms>-daily.sqlite` in `dir`. Its rows come from
// a current point taken into a subfolder, less what format 1 never held: the ratings, and the identity
// rows only the ratings name.
fn format_1_point(conn: &Connection, dir: &Path, now_ms: i64) -> PathBuf {
    let source_dir = dir.join("source");
    let taken = take(conn, &source_dir, Reason::Daily, None, now_ms)
        .unwrap()
        .unwrap();
    let path = dir.join(format!("rp-{now_ms}-daily.sqlite"));

    let build = Connection::open_in_memory().unwrap();
    build
        .execute(
            "ATTACH ?1 AS restore_point",
            params![path.to_str().unwrap()],
        )
        .unwrap();
    build
        .execute(
            "ATTACH ?1 AS src",
            params![source_dir.join(&taken.file).to_str().unwrap()],
        )
        .unwrap();
    build.execute_batch(FORMAT_1_SCHEMA_SQL).unwrap();
    for (name, columns, _) in FORMAT_1_TABLES {
        let columns = columns.join(", ");
        build
            .execute(
                &format!(
                    "INSERT INTO restore_point.{name} ({columns}) SELECT {columns} FROM src.{name}"
                ),
                [],
            )
            .unwrap();
    }
    let named = FORMAT_1_TABLES
        .iter()
        .filter(|(_, columns, _)| columns.contains(&"track_id"))
        .map(|(name, _, _)| format!("SELECT track_id FROM src.{name}"))
        .collect::<Vec<_>>()
        .join(" UNION ");
    build
        .execute_batch(&format!(
            "INSERT INTO restore_point.roots SELECT * FROM src.roots;
             INSERT INTO restore_point.tracks SELECT * FROM src.tracks WHERE id IN ({named});
             INSERT INTO restore_point.covers SELECT * FROM src.covers;
             INSERT INTO restore_point.meta (
                 id, format, app_version, schema_version, created_at, reason, detail, albums, singles,
                 playlists, filed_tracks, edited_tracks, genre_tracks, content_hash
             )
             SELECT id, 1, '2.8.0', 24, created_at, reason, detail, albums, singles, playlists,
                    filed_tracks, edited_tracks, genre_tracks, ''
             FROM src.meta;"
        ))
        .unwrap();
    let hash = format_1_hash(&build, "restore_point");
    build
        .execute(
            "UPDATE restore_point.meta SET content_hash = ?1",
            params![hash],
        )
        .unwrap();
    build
        .execute_batch("DETACH src; DETACH restore_point;")
        .unwrap();
    path
}

fn ratings(conn: &Connection) -> Vec<Vec<rusqlite::types::Value>> {
    rows(conn, "SELECT * FROM track_ratings ORDER BY track_id")
}

#[test]
fn the_format_1_hash_is_computed_as_before() {
    let conn = db::open_in_memory().unwrap();
    seed(&conn);
    assert!(!ratings(&conn).is_empty(), "the fixture rates a track");
    let frozen = format_1_hash(&conn, "main");
    assert_eq!(content_hash(&conn, "main", 1).unwrap(), frozen);
    assert_ne!(content_hash(&conn, "main", 2).unwrap(), frozen);
}

#[test]
fn a_format_1_point_lists_loads_and_verifies() {
    let dir = temp_dir("format_1_load");
    let conn = db::open_in_memory().unwrap();
    seed(&conn);
    let point = format_1_point(&conn, &dir, 1000);

    let listed = list(&dir).unwrap();
    assert_eq!(listed.len(), 1);
    let PointStatus::Ready(meta) = &listed[0].status else {
        panic!("a format-1 point lists as ready: {:?}", listed[0].status);
    };
    assert_eq!((meta.format, meta.rated_tracks), (1, None));
    assert!(!load_point(&point).unwrap().holds_ratings());

    // The hash is checked: a changed row is refused.
    Connection::open(&point)
        .unwrap()
        .execute("UPDATE albums SET title = 'Changed' WHERE id = 1", [])
        .unwrap();
    assert_eq!(
        load_point(&point).err().and_then(|e| e.refusal()),
        Some("integrity")
    );
    let _ = std::fs::remove_dir_all(&dir);
}

#[test]
fn a_format_1_restore_leaves_ratings_untouched() {
    let dir = temp_dir("format_1_restore");
    let mut conn = db::open_in_memory().unwrap();
    seed(&conn);
    let original = whole_state(&conn);
    let point = format_1_point(&conn, &dir, 1000);

    add_track(&conn, 7, 1, &walk(MAIN, &["G.flac"]), true);
    conn.execute_batch(
        "UPDATE track_ratings SET stars = 1, updated_at = 80 WHERE track_id = 2;
         INSERT INTO track_ratings (track_id, stars, favourite, favourite_at, updated_at) VALUES
            (1, 5, 0, NULL, 81), (6, NULL, 1, 82, 82), (7, 3, 0, NULL, 83);
         DELETE FROM album_tracks; DELETE FROM albums WHERE kind = 'single';",
    )
    .unwrap();
    let rated = ratings(&conn);

    let loaded = load_point(&point).unwrap();
    let planned = plan_restore(&conn, &loaded).unwrap();
    let applied = apply_restore(&mut conn, &loaded, &dir, 2000, |_| {}).unwrap();
    assert_eq!(applied.summary, planned);
    assert_eq!(applied.summary.rated_tracks, None);
    assert_eq!(ratings(&conn), rated);
    let restored = whole_state(&conn);
    let ratings_at = restored.len() - 1;
    assert_eq!(restored[..ratings_at], original[..ratings_at]);

    // The point saved before the restore is current, so restoring it brings back the same ratings.
    conn.execute("DELETE FROM track_ratings", []).unwrap();
    let before = dir.join(applied.before.unwrap().file);
    let undone =
        apply_restore(&mut conn, &load_point(&before).unwrap(), &dir, 3000, |_| {}).unwrap();
    assert_eq!(undone.summary.rated_tracks, Some(4));
    assert_eq!(ratings(&conn), rated);
    let _ = std::fs::remove_dir_all(&dir);
}
