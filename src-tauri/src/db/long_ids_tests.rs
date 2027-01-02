/*
 * The reads and writes that take a list of ids, given more ids than one SQL statement may bind.
 */

use super::*;

// SQLite binds at most 32,766 values to one statement.
const IDS: i64 = 40_000;

// Two gone tracks at the two ends of `ids`, each with the genre and one slot of the playlist.
fn library() -> (Connection, Vec<i64>) {
    let conn = open_in_memory().unwrap();
    conn.execute_batch(
        "INSERT INTO genres (id, name, name_key, created_at) VALUES (1, 'Jazz', 'jazz', 1);
         INSERT INTO playlists (id, name, created_at, updated_at) VALUES (1, 'P', 1, 1);",
    )
    .unwrap();
    for id in [1, IDS] {
        conn.execute(
            "INSERT INTO tracks (id, source_path, filename, ext, size_bytes, mtime,
                 has_embedded_cover, scanned_at, missing_at)
             VALUES (?1, 'm' || ?1, 'm' || ?1, 'mp3', 1, 1, 0, 1, 5)",
            [id],
        )
        .unwrap();
        conn.execute(
            "INSERT INTO track_genres (track_id, genre_id, position) VALUES (?1, 1, 1)",
            [id],
        )
        .unwrap();
        conn.execute(
            "INSERT INTO playlist_tracks (id, playlist_id, track_id, position) VALUES (?1, 1, ?1, ?1)",
            [id],
        )
        .unwrap();
    }
    (conn, (1..=IDS).collect())
}

fn slots(conn: &Connection) -> i64 {
    conn.query_row("SELECT COUNT(*) FROM playlist_tracks", [], |r| r.get(0))
        .unwrap()
}

#[test]
fn long_id_lists_are_read() {
    let (conn, ids) = library();
    assert_eq!(load_track_genre_ids_for(&conn, &ids).unwrap(), [(1, 1), (IDS, 1)]);
    assert_eq!(load_queue_tracks(&conn, &ids).unwrap().len(), 2);

    let mut paths = load_track_export_paths(&conn, &ids).unwrap();
    paths.sort();
    assert_eq!(paths, [(1, "m1".to_string()), (IDS, format!("m{IDS}"))]);
}

#[test]
fn a_long_list_of_slots_is_removed() {
    let (mut conn, ids) = library();
    remove_playlist_slots(&mut conn, &ids).unwrap();
    assert_eq!(slots(&conn), 0);
}

#[test]
fn a_long_list_of_gone_tracks_is_removed() {
    let (mut conn, ids) = library();
    assert_eq!(remove_missing_tracks(&mut conn, &ids).unwrap().removed, 2);
    assert_eq!(slots(&conn), 0);
}
