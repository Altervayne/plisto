/*
 * Tests of the bulk genre changes: the counts, the point threshold, the order genres keep on a track,
 * and the refusals.
 */

// -- Local Imports --
use super::*;
use crate::db::{self, open_in_memory};

fn genre(conn: &Connection, name: &str) -> i64 {
    db::create_genre(conn, name, 1).unwrap().id
}

fn genres(conn: &Connection, count: usize) -> Vec<i64> {
    (0..count)
        .map(|i| genre(conn, &format!("Genre {i}")))
        .collect()
}

fn track(conn: &Connection, genre_ids: &[i64]) -> i64 {
    conn.execute(
        "INSERT INTO tracks (source_path, filename, ext, size_bytes, mtime, scanned_at)
         SELECT '/m/' || COUNT(*) || '.mp3', 'a.mp3', 'mp3', 1, 1, 1 FROM tracks",
        [],
    )
    .unwrap();
    let id = conn.last_insert_rowid();
    db::set_track_genres(conn, id, genre_ids).unwrap();
    id
}

// A track's genres as (genre, position), in position order.
fn placed(conn: &Connection, track_id: i64) -> Vec<(i64, i64)> {
    conn.prepare(
        "SELECT genre_id, position FROM track_genres WHERE track_id = ?1 ORDER BY position",
    )
    .unwrap()
    .query_map(params![track_id], |r| Ok((r.get(0)?, r.get(1)?)))
    .unwrap()
    .collect::<rusqlite::Result<_>>()
    .unwrap()
}

fn names(conn: &Connection) -> Vec<String> {
    let rows = db::list_genres(conn).unwrap();
    rows.into_iter().map(|g| g.name).collect()
}

fn merge(groups: &[(i64, &[i64])]) -> GenreChange {
    GenreChange::Merge {
        groups: groups
            .iter()
            .map(|&(target_id, source_ids)| GenreMergeGroup {
                target_id,
                source_ids: source_ids.to_vec(),
            })
            .collect(),
    }
}

fn remove(genre_ids: &[i64]) -> GenreChange {
    GenreChange::Remove {
        genre_ids: genre_ids.to_vec(),
    }
}

fn impact(conn: &Connection, change: &GenreChange) -> GenreChangeImpact {
    plan_genre_change(conn, change).unwrap().impact()
}

fn run(conn: &mut Connection, change: &GenreChange) -> GenrePlan {
    let plan = plan_genre_change(conn, change).unwrap();
    apply_genre_change(conn, change, &plan).unwrap();
    plan
}

#[test]
fn a_track_with_two_merged_genres_counts_once_and_keeps_one() {
    let mut conn = open_in_memory().unwrap();
    let ids = genres(&conn, 3);
    let both = track(&conn, &[ids[1], ids[2]]);
    let kept_only = track(&conn, &[ids[0]]);

    let change = merge(&[(ids[0], &ids[1..])]);
    let counted = impact(&conn, &change);
    assert_eq!((counted.tracks, counted.genres), (1, 2));

    let plan = run(&mut conn, &change);
    assert_eq!(plan.track_ids, [both], "only the track that changed");
    assert_eq!(placed(&conn, both), [(ids[0], 1)]);
    assert_eq!(placed(&conn, kept_only), [(ids[0], 1)]);
    assert_eq!(names(&conn), ["Genre 0"]);
}

#[test]
fn a_track_in_two_merge_groups_counts_once() {
    let mut conn = open_in_memory().unwrap();
    let ids = genres(&conn, 4);
    let shared = track(&conn, &[ids[1], ids[3]]);

    let change = merge(&[(ids[0], &[ids[1]]), (ids[2], &[ids[3]])]);
    let counted = impact(&conn, &change);
    assert_eq!((counted.tracks, counted.genres), (1, 2));

    run(&mut conn, &change);
    assert_eq!(placed(&conn, shared), [(ids[0], 1), (ids[2], 2)]);
}

#[test]
fn the_kept_genre_takes_the_lowest_position_and_the_rest_renumber() {
    let mut conn = open_in_memory().unwrap();
    let ids = genres(&conn, 5);
    let (kept, a, b, x, y) = (ids[0], ids[1], ids[2], ids[3], ids[4]);
    let kept_last = track(&conn, &[x, a, y, b, kept]);
    let kept_first = track(&conn, &[kept, x, a]);
    let kept_absent = track(&conn, &[x, y, b, a]);

    run(&mut conn, &merge(&[(kept, &[a, b])]));
    assert_eq!(placed(&conn, kept_last), [(x, 1), (kept, 2), (y, 3)]);
    assert_eq!(placed(&conn, kept_first), [(kept, 1), (x, 2)]);
    assert_eq!(placed(&conn, kept_absent), [(x, 1), (y, 2), (kept, 3)]);
}

#[test]
fn removing_genres_counts_tracks_once_and_renumbers_what_stays() {
    let mut conn = open_in_memory().unwrap();
    let ids = genres(&conn, 4);
    let mixed = track(&conn, &[ids[0], ids[2], ids[1], ids[3]]);
    let emptied = track(&conn, &[ids[1]]);
    let other = track(&conn, &[ids[3]]);

    let change = remove(&ids[..2]);
    let counted = impact(&conn, &change);
    assert_eq!((counted.tracks, counted.genres), (2, 2));

    let plan = run(&mut conn, &change);
    assert_eq!(plan.track_ids, [mixed, emptied]);
    assert_eq!(placed(&conn, mixed), [(ids[2], 1), (ids[3], 2)]);
    assert!(placed(&conn, emptied).is_empty());
    assert_eq!(placed(&conn, other), [(ids[3], 1)]);
    assert_eq!(names(&conn), ["Genre 2", "Genre 3"]);
}

#[test]
fn a_point_is_due_from_100_tracks() {
    let conn = open_in_memory().unwrap();
    let ids = genres(&conn, 2);
    for _ in 0..99 {
        track(&conn, &[ids[1]]);
    }
    // Tracks that only carry the kept genre do not change, so they do not count.
    track(&conn, &[ids[0]]);
    for change in [merge(&[(ids[0], &[ids[1]])]), remove(&[ids[1]])] {
        assert!(!impact(&conn, &change).takes_point);
    }
    track(&conn, &[ids[1]]);
    for change in [merge(&[(ids[0], &[ids[1]])]), remove(&[ids[1]])] {
        assert!(impact(&conn, &change).takes_point);
    }
}

#[test]
fn a_point_is_due_from_6_genres_going_away() {
    let conn = open_in_memory().unwrap();
    let ids = genres(&conn, 7);
    assert!(!impact(&conn, &merge(&[(ids[0], &ids[1..6])])).takes_point);
    assert!(impact(&conn, &merge(&[(ids[0], &ids[1..7])])).takes_point);
    assert!(!impact(&conn, &remove(&ids[..5])).takes_point);
    assert!(impact(&conn, &remove(&ids[..6])).takes_point);
}

#[test]
fn a_genre_named_twice_or_unknown_is_refused() {
    let conn = open_in_memory().unwrap();
    let ids = genres(&conn, 3);
    let refusal = |change: &GenreChange| plan_genre_change(&conn, change).unwrap_err().to_string();

    assert_eq!(refusal(&merge(&[(ids[0], &[ids[0]])])), "overlap");
    assert_eq!(
        refusal(&merge(&[(ids[0], &[ids[1]]), (ids[2], &[ids[1]])])),
        "overlap"
    );
    assert_eq!(
        refusal(&merge(&[(ids[0], &[ids[1]]), (ids[1], &[ids[2]])])),
        "overlap"
    );
    assert_eq!(refusal(&remove(&[ids[0], ids[0]])), "overlap");
    assert_eq!(refusal(&merge(&[(999, &[ids[1]])])), "stale");
    assert_eq!(refusal(&merge(&[(ids[0], &[ids[1], 999])])), "stale");
    assert_eq!(refusal(&remove(&[ids[0], 999])), "stale");
}

#[test]
fn a_write_that_fails_part_way_rolls_back() {
    let mut conn = open_in_memory().unwrap();
    let ids = genres(&conn, 4);
    let id = track(&conn, &[ids[3], ids[1]]);
    let change = merge(&[(ids[0], &[ids[1]]), (ids[2], &[ids[3]])]);
    let plan = plan_genre_change(&conn, &change).unwrap();
    // The second kept genre goes between the check and the write.
    conn.execute("DELETE FROM genres WHERE id = ?1", params![ids[2]])
        .unwrap();

    assert!(apply_genre_change(&mut conn, &change, &plan).is_err());
    assert_eq!(placed(&conn, id), [(ids[3], 1), (ids[1], 2)]);
    assert_eq!(names(&conn), ["Genre 0", "Genre 1", "Genre 3"]);
}

#[test]
fn an_empty_change_does_nothing() {
    let mut conn = open_in_memory().unwrap();
    let ids = genres(&conn, 1);
    for change in [merge(&[]), merge(&[(ids[0], &[])]), remove(&[])] {
        let plan = run(&mut conn, &change);
        let counted = plan.impact();
        assert_eq!(
            (counted.tracks, counted.genres, counted.takes_point),
            (0, 0, false)
        );
    }
    assert_eq!(names(&conn), ["Genre 0"]);
}
