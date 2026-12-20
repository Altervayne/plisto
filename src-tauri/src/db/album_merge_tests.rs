// The album merge against a real schema: every check compares whole-table dumps, so a row the merge
// or its undo leaves different shows up whatever table it lives in.

// -- Library Imports --
use std::time::Instant;

use rusqlite::types::Value;
use rusqlite::{params, Connection};

// -- Local Imports --
use super::album_merge::{
    check_album_merges, merge_albums, plan_album_merge, undo_merge_albums, AlbumMergeError,
    FieldOutcome, MergeCover, MergePlan,
};
use crate::db::{self, ALBUM_KIND, SINGLE_KIND};
use crate::dto::{
    AlbumMergeReceipt, AlbumMergeRefusalReason, AlbumMergeRequest, AlbumTwinDismissal,
};

// A track with a resolved title and disc; each gets its own path.
fn track(conn: &Connection, title: &str, disc: Option<i64>) -> i64 {
    let n: i64 = conn
        .query_row("SELECT COUNT(*) FROM tracks", [], |r| r.get(0))
        .unwrap();
    conn.execute(
        "INSERT INTO tracks (source_path, filename, ext, size_bytes, mtime, has_embedded_cover,
                             scanned_at, raw_title, raw_disc_no)
         VALUES (?1, 'song.mp3', 'mp3', 10, 20, 0, 30, ?2, ?3)",
        params![format!("/m/{n}.mp3"), title, disc],
    )
    .unwrap();
    conn.last_insert_rowid()
}

// An album of the given kind stamped 5, with every other field unset.
fn album(conn: &Connection, title: &str, kind: &str) -> i64 {
    conn.execute(
        "INSERT INTO albums (title, album_artist, kind, created_at, updated_at)
         VALUES (?1, 'Band', ?2, 1, 5)",
        params![title, kind],
    )
    .unwrap();
    conn.last_insert_rowid()
}

fn file(conn: &Connection, album_id: i64, track_id: i64, track_no: Option<i64>) {
    conn.execute(
        "INSERT INTO album_tracks (album_id, track_id, track_no) VALUES (?1, ?2, ?3)",
        params![album_id, track_id, track_no],
    )
    .unwrap();
}

// An album holding one track per (disc, number), each titled after its slot.
fn album_with(conn: &Connection, title: &str, slots: &[(i64, Option<i64>)]) -> (i64, Vec<i64>) {
    let id = album(conn, title, ALBUM_KIND);
    let tracks = slots
        .iter()
        .map(|&(disc, no)| {
            let t = track(conn, &format!("{title} {disc}-{no:?}"), Some(disc));
            file(conn, id, t, no);
            t
        })
        .collect();
    (id, tracks)
}

// Numbers 1..=n on disc 1.
fn run(n: i64) -> Vec<(i64, Option<i64>)> {
    (1..=n).map(|i| (1, Some(i))).collect()
}

fn playlist(conn: &Connection) -> i64 {
    conn.execute(
        "INSERT INTO playlists (created_at, updated_at) VALUES (1, 1)",
        [],
    )
    .unwrap();
    conn.last_insert_rowid()
}

fn entry(conn: &Connection, playlist_id: i64, album_id: i64, position: i64) -> i64 {
    conn.execute(
        "INSERT INTO playlist_tracks (playlist_id, album_id, position) VALUES (?1, ?2, ?3)",
        params![playlist_id, album_id, position],
    )
    .unwrap();
    conn.last_insert_rowid()
}

fn slot(conn: &Connection, playlist_id: i64, track_id: i64, position: i64) -> i64 {
    conn.execute(
        "INSERT INTO playlist_tracks (playlist_id, track_id, position) VALUES (?1, ?2, ?3)",
        params![playlist_id, track_id, position],
    )
    .unwrap();
    conn.last_insert_rowid()
}

fn pin(conn: &Connection) -> i64 {
    db::create_pin(conn, "Car", "player", 1).unwrap().id
}

fn pin_album(conn: &Connection, pin_id: i64, album_id: i64, position: i64) -> i64 {
    conn.execute(
        "INSERT INTO home_pin_items (pin_id, album_id, position) VALUES (?1, ?2, ?3)",
        params![pin_id, album_id, position],
    )
    .unwrap();
    conn.last_insert_rowid()
}

fn cover(conn: &Connection, n: i64) -> i64 {
    conn.execute(
        "INSERT INTO covers (content_hash, source_kind, width, height, byte_len, created_at)
         VALUES (?1, 'imported', 600, 600, 9, 1)",
        params![format!("{n:064x}")],
    )
    .unwrap();
    conn.last_insert_rowid()
}

fn dismiss(conn: &Connection, a: i64, b: i64, stamp: i64) {
    conn.execute(
        "INSERT INTO album_twin_dismissals (album_lo, album_hi, dismissed_at) VALUES (?1, ?2, ?3)",
        params![a.min(b), a.max(b), stamp],
    )
    .unwrap();
}

fn request(keeper_id: i64, twin_ids: &[i64]) -> AlbumMergeRequest {
    AlbumMergeRequest {
        keeper_id,
        twin_ids: twin_ids.to_vec(),
    }
}

fn plan(conn: &Connection, keeper_id: i64, twin_ids: &[i64]) -> MergePlan {
    plan_album_merge(conn, &request(keeper_id, twin_ids))
        .unwrap()
        .unwrap()
}

// Plans and writes one merge that must pass.
fn merge(conn: &mut Connection, keeper_id: i64, twin_ids: &[i64], now: i64) -> AlbumMergeReceipt {
    let (plans, refused) = check_album_merges(conn, &[request(keeper_id, twin_ids)]).unwrap();
    assert_eq!(refused, vec![]);
    merge_albums(conn, &plans, now).unwrap().remove(0)
}

// Every row of `table` in a stable order, every column as a raw value.
fn dump(conn: &Connection, table: &str, order: &str) -> Vec<Vec<Value>> {
    let mut stmt = conn
        .prepare(&format!("SELECT * FROM {table} ORDER BY {order}"))
        .unwrap();
    let cols = stmt.column_count();
    stmt.query_map([], |r| (0..cols).map(|i| r.get::<_, Value>(i)).collect())
        .unwrap()
        .collect::<rusqlite::Result<Vec<_>>>()
        .unwrap()
}

// The tables a merge may write.
fn index_state(conn: &Connection) -> Vec<Vec<Vec<Value>>> {
    vec![
        dump(conn, "albums", "id"),
        dump(conn, "album_tracks", "track_id"),
        dump(conn, "playlist_tracks", "id"),
        dump(conn, "playlists", "id"),
        dump(conn, "album_twin_dismissals", "album_lo, album_hi"),
        dump(conn, "home_pin_items", "id"),
        dump(conn, "album_notes", "album_id"),
    ]
}

// The tables a merge never writes.
fn untouchable(conn: &Connection) -> Vec<Vec<Vec<Value>>> {
    vec![
        dump(conn, "tracks", "id"),
        dump(conn, "track_edits", "track_id"),
        dump(conn, "track_ratings", "track_id"),
        dump(conn, "plays", "id"),
        dump(conn, "track_genres", "track_id, genre_id"),
        dump(conn, "track_covers", "track_id"),
        dump(conn, "track_visualizers", "track_id"),
        dump(conn, "covers", "id"),
        dump(conn, "export_ledger", "dest_key, rel_path"),
        dump(conn, "duplicate_dismissals", "track_lo, track_hi"),
    ]
}

// Each track's (album, number), in track order.
fn placed(conn: &Connection, track_ids: &[i64]) -> Vec<(i64, Option<i64>)> {
    track_ids
        .iter()
        .map(|&t| {
            conn.query_row(
                "SELECT album_id, track_no FROM album_tracks WHERE track_id = ?1",
                params![t],
                |r| Ok((r.get(0)?, r.get(1)?)),
            )
            .unwrap()
        })
        .collect()
}

fn keeper_rows(conn: &Connection, keeper_id: i64) -> Vec<Vec<Value>> {
    dump(conn, "album_tracks", "track_id")
        .into_iter()
        .filter(|row| row[0] == Value::Integer(keeper_id))
        .collect()
}

fn visualizer(conn: &Connection, album_id: i64) -> Option<String> {
    conn.query_row(
        "SELECT visualizer FROM albums WHERE id = ?1",
        params![album_id],
        |r| r.get(0),
    )
    .unwrap()
}

fn stale(result: Result<(), AlbumMergeError>) -> bool {
    matches!(result, Err(AlbumMergeError::Stale))
}

// ---- Cascade loss ----

#[test]
fn a_merge_keeps_every_entry_and_its_undo_restores_the_dump_exactly() {
    let mut conn = db::open_in_memory().unwrap();
    let (keeper, kt) = album_with(&conn, "Rumours", &run(2));
    let (twin, tt) = album_with(&conn, "Rumours", &[(1, Some(1)), (1, Some(3))]);
    let outside = album(&conn, "Tusk", ALBUM_KIND);
    let art = cover(&conn, 1);
    conn.execute(
        "UPDATE albums SET year = 1977, genre = 'Rock', cover_id = ?1, visualizer = 'ridge'
         WHERE id = ?2",
        params![art, twin],
    )
    .unwrap();
    dismiss(&conn, twin, outside, 7);
    let both = playlist(&conn);
    entry(&conn, both, twin, 1);
    slot(&conn, both, kt[0], 2);
    entry(&conn, both, keeper, 3);
    let twin_only = playlist(&conn);
    entry(&conn, twin_only, twin, 1);
    let before = index_state(&conn);
    let slots_before = dump(&conn, "playlist_tracks", "id").len();

    let receipt = merge(&mut conn, keeper, &[twin], 50);

    assert_eq!(dump(&conn, "playlist_tracks", "id").len(), slots_before);
    let named: Vec<i64> = conn
        .prepare("SELECT album_id FROM playlist_tracks WHERE album_id IS NOT NULL ORDER BY id")
        .unwrap()
        .query_map([], |r| r.get(0))
        .unwrap()
        .collect::<rusqlite::Result<Vec<_>>>()
        .unwrap();
    assert_eq!(named, vec![keeper, keeper, keeper]);
    let plays: Vec<i64> = db::playlist_expanded(&conn, twin_only)
        .unwrap()
        .iter()
        .map(|r| r.track_id)
        .collect();
    assert_eq!(
        plays,
        vec![kt[0], kt[1], tt[1], tt[0]],
        "the free 3 stays, the 1 goes to 4"
    );
    assert_eq!(db::list_album_twin_dismissals(&conn).unwrap(), vec![]);
    assert_eq!(
        receipt.removed_dismissals,
        vec![AlbumTwinDismissal {
            album_lo: twin.min(outside),
            album_hi: twin.max(outside),
            dismissed_at: 7,
        }]
    );
    let row = db::get_album(&conn, keeper).unwrap().unwrap();
    assert_eq!(
        (row.year, row.genre.as_deref(), row.updated_at),
        (Some(1977), Some("Rock"), 50)
    );

    // The receipt survives the trip to the frontend and back.
    let wire = serde_json::to_string(&receipt).unwrap();
    let back: AlbumMergeReceipt = serde_json::from_str(&wire).unwrap();
    assert_eq!(back, receipt);

    undo_merge_albums(&mut conn, &[back]).unwrap();
    assert_eq!(index_state(&conn), before);
}

#[test]
fn the_tables_a_merge_never_writes_stay_equal_across_merge_and_undo() {
    let mut conn = db::open_in_memory().unwrap();
    let (keeper, kt) = album_with(&conn, "A", &run(2));
    let (twin, tt) = album_with(&conn, "A", &run(2));
    let art = cover(&conn, 1);
    conn.execute_batch(&format!(
        "INSERT INTO track_edits (track_id, title, updated_at) VALUES ({t}, 'Edited', 1);
         INSERT INTO track_ratings (track_id, stars, updated_at) VALUES ({t}, 4, 1);
         INSERT INTO plays (track_id, played_at, completed) VALUES ({t}, 100, 1);
         INSERT INTO genres (id, name, name_key, created_at) VALUES (1, 'Rock', 'rock', 1);
         INSERT INTO track_genres (track_id, genre_id, position) VALUES ({t}, 1, 1);
         INSERT INTO track_covers (track_id, cover_id, created_at) VALUES ({t}, {art}, 1);
         INSERT INTO track_visualizers (track_id, kind, updated_at) VALUES ({t}, 'glass', 1);
         INSERT INTO export_ledger (dest_key, rel_path, fingerprint, exported_at)
             VALUES ('d', 'A (2)/01.mp3', 'f', 1);
         INSERT INTO duplicate_dismissals (track_lo, track_hi, dismissed_at) VALUES ({k}, {t}, 1);",
        t = tt[0],
        k = kt[0],
    ))
    .unwrap();
    let before = untouchable(&conn);

    let receipt = merge(&mut conn, keeper, &[twin], 50);
    assert_eq!(untouchable(&conn), before);

    undo_merge_albums(&mut conn, &[receipt]).unwrap();
    assert_eq!(untouchable(&conn), before);
}

// ---- Numbering ----

// Merges twins built from `twins` into a keeper built from `keeper` and returns each twin's members'
// new numbers in album order, checking the plan, the write and the keeper's untouched rows agree.
fn renumbered(keeper: &[(i64, Option<i64>)], twins: &[&[(i64, Option<i64>)]]) -> Vec<Vec<i64>> {
    let mut conn = db::open_in_memory().unwrap();
    let (keeper_id, _) = album_with(&conn, "K", keeper);
    let built: Vec<(i64, Vec<i64>)> = twins.iter().map(|s| album_with(&conn, "K", s)).collect();
    let twin_ids: Vec<i64> = built.iter().map(|(id, _)| *id).collect();
    let keeper_before = keeper_rows(&conn, keeper_id);

    let planned = plan(&conn, keeper_id, &twin_ids);
    let receipt = merge(&mut conn, keeper_id, &twin_ids, 50);

    assert_eq!(
        keeper_rows(&conn, keeper_id)[..keeper_before.len()],
        keeper_before[..]
    );
    let mut out = Vec::new();
    for (_, tracks) in &built {
        let written: Vec<i64> = placed(&conn, tracks)
            .into_iter()
            .map(|(album, no)| {
                assert_eq!(album, keeper_id);
                no.unwrap()
            })
            .collect();
        let in_plan: Vec<i64> = tracks
            .iter()
            .map(|t| {
                planned
                    .members
                    .iter()
                    .find(|m| m.track_id == *t)
                    .unwrap()
                    .track_no_after
            })
            .collect();
        assert_eq!(written, in_plan);
        out.push(written);
    }
    assert_eq!(
        receipt.moved_members.len(),
        out.iter().map(Vec::len).sum::<usize>()
    );
    out
}

#[test]
fn free_numbers_stay() {
    let twin: Vec<_> = (10..=14).map(|i| (1, Some(i))).collect();
    assert_eq!(
        renumbered(&run(9), &[&twin]),
        vec![vec![10, 11, 12, 13, 14]]
    );
}

#[test]
fn colliding_numbers_go_after_the_top_of_the_disc() {
    assert_eq!(renumbered(&run(11), &[&run(3)]), vec![vec![12, 13, 14]]);
}

#[test]
fn three_albums_keep_free_slots_in_twin_order() {
    let first = [(1, Some(11)), (1, Some(12))];
    let second = [(1, Some(11))];
    assert_eq!(
        renumbered(&run(10), &[&first, &second]),
        vec![vec![11, 12], vec![13]]
    );
}

#[test]
fn a_free_slot_is_kept_before_any_collision_is_placed() {
    let expected: Vec<i64> = (13..=23).chain([12]).collect();
    assert_eq!(renumbered(&run(11), &[&run(12)]), vec![expected]);
}

#[test]
fn a_disc_two_split_keeps_its_numbers() {
    let disc_two: Vec<_> = (1..=7).map(|i| (2, Some(i))).collect();
    assert_eq!(
        renumbered(&run(7), &[&disc_two]),
        vec![(1..=7).collect::<Vec<_>>()]
    );
}

#[test]
fn an_unset_number_appends() {
    // Album order leads with the unset number; the free 5 is claimed before it appends.
    assert_eq!(
        renumbered(&run(3), &[&[(1, None), (1, Some(5))]]),
        vec![vec![6, 5]]
    );
}

// ---- Fields and cover ----

#[test]
fn the_keepers_fields_win_and_differing_values_are_dropped() {
    let mut conn = db::open_in_memory().unwrap();
    let (keeper, _) = album_with(&conn, "Album", &run(1));
    let (twin, _) = album_with(&conn, "album", &run(1));
    conn.execute(
        "UPDATE albums SET year = 2000, genre = 'Rock', visualizer = 'ridge' WHERE id = ?1",
        params![keeper],
    )
    .unwrap();
    conn.execute(
        "UPDATE albums SET year = 2001, genre = 'Pop', visualizer = 'glass' WHERE id = ?1",
        params![twin],
    )
    .unwrap();

    let planned = plan(&conn, keeper, &[twin]);
    let outcome = |field: &'static str, kept: &str, dropped: &str| FieldOutcome {
        field,
        kept: Some(kept.into()),
        filled: None,
        dropped: vec![dropped.into()],
    };
    assert_eq!(
        planned.fields,
        vec![
            outcome("title", "Album", "album"),
            outcome("year", "2000", "2001"),
            outcome("genre", "Rock", "Pop"),
        ]
    );
    merge(&mut conn, keeper, &[twin], 50);
    let row = db::get_album(&conn, keeper).unwrap().unwrap();
    assert_eq!(row.title.as_deref(), Some("Album"));
    assert_eq!((row.year, row.genre.as_deref()), (Some(2000), Some("Rock")));
    assert_eq!(visualizer(&conn, keeper).as_deref(), Some("ridge"));
}

#[test]
fn null_and_blank_keeper_fields_fill_from_the_lowest_id_twin() {
    let mut conn = db::open_in_memory().unwrap();
    let (keeper, _) = album_with(&conn, "X", &run(1));
    let (low, _) = album_with(&conn, "X", &run(1));
    let (high, _) = album_with(&conn, "X", &run(1));
    conn.execute(
        "UPDATE albums SET album_artist = '  ' WHERE id = ?1",
        params![keeper],
    )
    .unwrap();
    conn.execute(
        "UPDATE albums SET album_artist = NULL, year = 1999, genre = '', visualizer = 'ridge'
         WHERE id = ?1",
        params![low],
    )
    .unwrap();
    conn.execute(
        "UPDATE albums SET album_artist = 'B', year = 2005, genre = 'Jazz', visualizer = 'glass'
         WHERE id = ?1",
        params![high],
    )
    .unwrap();

    // The request order does not matter: twins are taken in id order.
    let planned = plan(&conn, keeper, &[high, low]);
    assert_eq!(planned.twin_ids, vec![low, high]);
    let filled = |field: &'static str, value: &str, dropped: Vec<String>| FieldOutcome {
        field,
        kept: None,
        filled: Some(value.into()),
        dropped,
    };
    assert_eq!(
        planned.fields,
        vec![
            filled("album_artist", "B", vec![]),
            filled("year", "1999", vec!["2005".into()]),
            filled("genre", "Jazz", vec![]),
        ]
    );

    let receipt = merge(&mut conn, keeper, &[high, low], 50);
    let row = db::get_album(&conn, keeper).unwrap().unwrap();
    assert_eq!(row.album_artist.as_deref(), Some("B"));
    assert_eq!((row.year, row.genre.as_deref()), (Some(1999), Some("Jazz")));
    assert_eq!(visualizer(&conn, keeper).as_deref(), Some("ridge"));
    assert_eq!(receipt.keeper_before.album_artist.as_deref(), Some("  "));
    assert_eq!(receipt.keeper_after.updated_at, 50);
}

#[test]
fn the_cover_outcome_follows_the_bound_covers() {
    let mut conn = db::open_in_memory().unwrap();
    let (keeper, _) = album_with(&conn, "C", &run(1));
    let (low, _) = album_with(&conn, "C", &run(1));
    let (high, _) = album_with(&conn, "C", &run(1));
    assert_eq!(plan(&conn, keeper, &[low, high]).cover, MergeCover::Members);

    let a = cover(&conn, 1);
    let b = cover(&conn, 2);
    conn.execute(
        "UPDATE albums SET cover_id = ?1 WHERE id = ?2",
        params![b, high],
    )
    .unwrap();
    assert_eq!(
        plan(&conn, keeper, &[low, high]).cover,
        MergeCover::Filled {
            from_album_id: high
        }
    );
    conn.execute(
        "UPDATE albums SET cover_id = ?1 WHERE id = ?2",
        params![a, keeper],
    )
    .unwrap();
    assert_eq!(
        plan(&conn, keeper, &[low, high]).cover,
        MergeCover::KeeperOverOther
    );
    assert_eq!(plan(&conn, keeper, &[low]).cover, MergeCover::Keeper);

    conn.execute(
        "UPDATE albums SET cover_id = NULL WHERE id = ?1",
        params![keeper],
    )
    .unwrap();
    merge(&mut conn, keeper, &[low, high], 50);
    assert_eq!(
        db::get_album(&conn, keeper).unwrap().unwrap().cover_id,
        Some(b)
    );
}

#[test]
fn moved_members_sharing_a_keeper_title_are_counted() {
    let conn = db::open_in_memory().unwrap();
    let keeper = album(&conn, "S", ALBUM_KIND);
    let twin = album(&conn, "S", ALBUM_KIND);
    for (album_id, title, no) in [
        (keeper, "Dreams", 1),
        (keeper, "Songbird", 2),
        (twin, "  DREAMS ", 1),
        (twin, "Gold Dust", 2),
    ] {
        let t = track(&conn, title, None);
        file(&conn, album_id, t, Some(no));
    }
    assert_eq!(plan(&conn, keeper, &[twin]).shared_titles, 1);
}

// ---- Refusals ----

#[test]
fn every_refusal_reason_writes_nothing() {
    let mut conn = db::open_in_memory().unwrap();
    let (keeper, _) = album_with(&conn, "R", &run(1));
    let (twin, _) = album_with(&conn, "R", &run(1));
    let lone = track(&conn, "Lone", None);
    let single = album(&conn, "Lone", SINGLE_KIND);
    file(&conn, single, lone, Some(1));
    let before = index_state(&conn);

    let cases = [
        (
            request(999, &[twin]),
            AlbumMergeRefusalReason::KeeperGone,
            999,
        ),
        (
            request(single, &[twin]),
            AlbumMergeRefusalReason::KeeperSingle,
            single,
        ),
        (
            request(keeper, &[]),
            AlbumMergeRefusalReason::NoTwins,
            keeper,
        ),
        (
            request(keeper, &[keeper]),
            AlbumMergeRefusalReason::KeeperInTwins,
            keeper,
        ),
        (
            request(keeper, &[twin, twin]),
            AlbumMergeRefusalReason::RepeatedTwin,
            twin,
        ),
        (
            request(keeper, &[998]),
            AlbumMergeRefusalReason::TwinGone,
            998,
        ),
        (
            request(keeper, &[single]),
            AlbumMergeRefusalReason::TwinSingle,
            single,
        ),
    ];
    for (req, reason, album_id) in cases {
        let (plans, refused) = check_album_merges(&conn, &[req]).unwrap();
        assert!(plans.is_empty());
        assert_eq!(refused.len(), 1);
        assert_eq!((refused[0].reason, refused[0].album_id), (reason, album_id));
        assert_eq!(merge_albums(&mut conn, &plans, 50).unwrap(), vec![]);
    }
    let refused = check_album_merges(&conn, &[request(keeper, &[single])])
        .unwrap()
        .1;
    assert_eq!(refused[0].album_title.as_deref(), Some("Lone"));

    assert!(matches!(
        check_album_merges(&conn, &[request(keeper, &[twin]), request(twin, &[single])]),
        Err(AlbumMergeError::AlbumInTwoGroups)
    ));
    assert_eq!(index_state(&conn), before);
}

#[test]
fn a_bad_group_in_a_batch_is_reported_and_the_good_one_merges() {
    let mut conn = db::open_in_memory().unwrap();
    let (keeper, _) = album_with(&conn, "G", &run(1));
    let (twin, twin_tracks) = album_with(&conn, "G", &run(1));
    let (other, _) = album_with(&conn, "B", &run(1));

    let (plans, refused) =
        check_album_merges(&conn, &[request(other, &[997]), request(keeper, &[twin])]).unwrap();
    let receipts = merge_albums(&mut conn, &plans, 50).unwrap();

    assert_eq!(refused.len(), 1);
    assert_eq!(refused[0].keeper_id, other);
    assert_eq!(receipts.len(), 1);
    assert_eq!(placed(&conn, &twin_tracks), vec![(keeper, Some(2))]);
    assert!(db::get_album(&conn, twin).unwrap().is_none());
}

// ---- Undo ----

// A keeper with a blank title and a twin with one member each, the twin entered once in a playlist
// and pinned once in a box, and a spare album with the top id.
struct Merged {
    conn: Connection,
    keeper: i64,
    twin: i64,
    spare: i64,
    moved: i64,
    list: i64,
    receipt: AlbumMergeReceipt,
}

fn merged() -> Merged {
    let mut conn = db::open_in_memory().unwrap();
    let (keeper, _) = album_with(&conn, "", &run(1));
    let (twin, tracks) = album_with(&conn, "U", &run(1));
    let list = playlist(&conn);
    entry(&conn, list, twin, 1);
    let box_id = pin(&conn);
    pin_album(&conn, box_id, twin, 1);
    let spare = album(&conn, "Spare", ALBUM_KIND);
    let receipt = merge(&mut conn, keeper, &[twin], 50);
    Merged {
        conn,
        keeper,
        twin,
        spare,
        moved: tracks[0],
        list,
        receipt,
    }
}

// Applies `change` after the merge and checks the undo is refused with nothing written.
fn assert_stale_after(change: impl FnOnce(&Merged)) {
    let mut m = merged();
    change(&m);
    let before = index_state(&m.conn);
    assert!(stale(undo_merge_albums(&mut m.conn, &[m.receipt.clone()])));
    assert_eq!(index_state(&m.conn), before);
}

#[test]
fn undo_is_stale_when_the_keeper_is_deleted() {
    assert_stale_after(|m| {
        m.conn
            .execute("DELETE FROM albums WHERE id = ?1", params![m.keeper])
            .unwrap();
    });
}

#[test]
fn undo_is_stale_when_a_new_album_reuses_the_twin_id() {
    assert_stale_after(|m| {
        m.conn
            .execute("DELETE FROM albums WHERE id = ?1", params![m.spare])
            .unwrap();
        let reused = album(&m.conn, "New", ALBUM_KIND);
        assert_eq!(reused, m.twin, "the top id is reused");
    });
}

#[test]
fn undo_is_stale_when_a_moved_member_left_or_its_track_is_purged() {
    assert_stale_after(|m| {
        m.conn
            .execute(
                "DELETE FROM album_tracks WHERE track_id = ?1",
                params![m.moved],
            )
            .unwrap();
    });
    assert_stale_after(|m| {
        m.conn
            .execute("DELETE FROM tracks WHERE id = ?1", params![m.moved])
            .unwrap();
    });
}

#[test]
fn undo_is_stale_when_an_entry_slot_is_gone_reused_or_re_pointed() {
    assert_stale_after(|m| {
        let slot_id = m.receipt.moved_entries[0].slot_id;
        m.conn
            .execute(
                "DELETE FROM playlist_tracks WHERE id = ?1",
                params![slot_id],
            )
            .unwrap();
    });
    assert_stale_after(|m| {
        let slot_id = m.receipt.moved_entries[0].slot_id;
        m.conn
            .execute(
                "DELETE FROM playlist_tracks WHERE id = ?1",
                params![slot_id],
            )
            .unwrap();
        m.conn
            .execute(
                "INSERT INTO playlist_tracks (id, playlist_id, track_id, position) VALUES (?1, ?2, ?3, 1)",
                params![slot_id, m.list, m.moved],
            )
            .unwrap();
    });
    assert_stale_after(|m| {
        m.conn
            .execute(
                "UPDATE playlist_tracks SET album_id = ?1 WHERE id = ?2",
                params![m.spare, m.receipt.moved_entries[0].slot_id],
            )
            .unwrap();
    });
}

#[test]
fn undo_is_stale_when_the_entry_slot_id_is_reused_by_a_keeper_entry_elsewhere() {
    assert_stale_after(|m| {
        let slot_id = m.receipt.moved_entries[0].slot_id;
        m.conn
            .execute(
                "DELETE FROM playlist_tracks WHERE id = ?1",
                params![slot_id],
            )
            .unwrap();
        let other = playlist(&m.conn);
        let reused = entry(&m.conn, other, m.keeper, 1);
        assert_eq!(reused, slot_id, "the top slot id is reused");
    });
}

#[test]
fn undo_is_stale_when_a_pinned_item_is_gone_re_pointed_or_its_id_is_in_another_box() {
    assert_stale_after(|m| {
        m.conn
            .execute(
                "DELETE FROM home_pin_items WHERE id = ?1",
                params![m.receipt.moved_pin_items[0].item_id],
            )
            .unwrap();
    });
    assert_stale_after(|m| {
        m.conn
            .execute(
                "UPDATE home_pin_items SET album_id = ?1 WHERE id = ?2",
                params![m.spare, m.receipt.moved_pin_items[0].item_id],
            )
            .unwrap();
    });
    assert_stale_after(|m| {
        let item_id = m.receipt.moved_pin_items[0].item_id;
        m.conn
            .execute("DELETE FROM home_pin_items WHERE id = ?1", params![item_id])
            .unwrap();
        let other = pin(&m.conn);
        m.conn
            .execute(
                "INSERT INTO home_pin_items (id, pin_id, album_id, position) VALUES (?1, ?2, ?3, 1)",
                params![item_id, other, m.keeper],
            )
            .unwrap();
    });
}

// ---- Pinned items ----

#[test]
fn a_merge_repoints_pinned_twins_and_its_undo_restores_the_dump_exactly() {
    let mut conn = db::open_in_memory().unwrap();
    let (keeper, _) = album_with(&conn, "Rumours", &run(2));
    let (twin, _) = album_with(&conn, "Rumours", &[(1, Some(3))]);
    let outside = album(&conn, "Tusk", ALBUM_KIND);
    let car = pin(&conn);
    let gym = pin(&conn);
    let twin_in_car = pin_album(&conn, car, twin, 1);
    pin_album(&conn, car, outside, 2);
    pin_album(&conn, gym, keeper, 1);
    let twin_in_gym = pin_album(&conn, gym, twin, 2);
    let items = |conn: &Connection| -> i64 {
        conn.query_row("SELECT COUNT(*) FROM home_pin_items", [], |r| r.get(0))
            .unwrap()
    };
    let before = index_state(&conn);

    let receipt = merge(&mut conn, keeper, &[twin], 50);

    assert_eq!(
        receipt
            .moved_pin_items
            .iter()
            .map(|i| (i.item_id, i.pin_id, i.from_album_id))
            .collect::<Vec<_>>(),
        vec![(twin_in_car, car, twin), (twin_in_gym, gym, twin)]
    );
    assert_eq!(
        items(&conn),
        4,
        "no pinned item is lost to the twin's cascade"
    );
    let on_keeper: i64 = conn
        .query_row(
            "SELECT COUNT(*) FROM home_pin_items WHERE album_id = ?1",
            params![keeper],
            |r| r.get(0),
        )
        .unwrap();
    assert_eq!(on_keeper, 3);

    let wire = serde_json::to_string(&receipt).unwrap();
    let back: AlbumMergeReceipt = serde_json::from_str(&wire).unwrap();
    assert_eq!(back, receipt);
    undo_merge_albums(&mut conn, &[back]).unwrap();
    assert_eq!(index_state(&conn), before);
}

#[test]
fn a_receipt_without_pinned_items_reads_and_undoes() {
    let mut conn = db::open_in_memory().unwrap();
    let (keeper, _) = album_with(&conn, "Rumours", &run(1));
    let (twin, _) = album_with(&conn, "Rumours", &[(1, Some(2))]);
    let before = index_state(&conn);
    let receipt = merge(&mut conn, keeper, &[twin], 50);

    let mut old = serde_json::to_value(&receipt).unwrap();
    old.as_object_mut().unwrap().remove("moved_pin_items");
    let legacy: AlbumMergeReceipt = serde_json::from_value(old).unwrap();
    assert_eq!(legacy, receipt);

    undo_merge_albums(&mut conn, &[legacy]).unwrap();
    assert_eq!(index_state(&conn), before);
}

// ---- Write time ----

#[test]
fn a_member_that_left_its_twin_since_the_plan_stays_where_it_went() {
    let mut conn = db::open_in_memory().unwrap();
    let (keeper, _) = album_with(&conn, "W", &run(1));
    let (twin, tt) = album_with(&conn, "W", &run(2));
    let (elsewhere, _) = album_with(&conn, "E", &run(1));
    let planned = plan(&conn, keeper, &[twin]);
    conn.execute(
        "UPDATE album_tracks SET album_id = ?1, track_no = 2 WHERE track_id = ?2",
        params![elsewhere, tt[1]],
    )
    .unwrap();
    let before = index_state(&conn);

    let receipt = merge_albums(&mut conn, &[planned], 50).unwrap().remove(0);

    assert_eq!(
        receipt
            .moved_members
            .iter()
            .map(|m| m.track_id)
            .collect::<Vec<_>>(),
        vec![tt[0]]
    );
    // The numbers are fixed at plan time: the collided 1 was placed after the then-free 2.
    assert_eq!(
        placed(&conn, &tt),
        vec![(keeper, Some(3)), (elsewhere, Some(2))]
    );
    undo_merge_albums(&mut conn, &[receipt]).unwrap();
    assert_eq!(index_state(&conn), before);
}

#[test]
fn a_member_that_joined_a_twin_since_the_plan_refuses_the_write() {
    let mut conn = db::open_in_memory().unwrap();
    let (keeper, _) = album_with(&conn, "J", &run(1));
    let (twin, _) = album_with(&conn, "J", &run(1));
    let list = playlist(&conn);
    entry(&conn, list, twin, 1);
    let planned = plan(&conn, keeper, &[twin]);
    let late = track(&conn, "Late", None);
    file(&conn, twin, late, Some(2));
    let before = index_state(&conn);

    assert!(matches!(
        merge_albums(&mut conn, &[planned], 50),
        Err(AlbumMergeError::Stale)
    ));
    assert_eq!(index_state(&conn), before);
}

#[test]
fn undo_leaves_a_keeper_field_and_stamp_the_user_changed_since() {
    let mut m = merged();
    assert_eq!(
        m.receipt.keeper_after.title.as_deref(),
        Some("U"),
        "the blank title filled"
    );
    m.conn
        .execute(
            "UPDATE albums SET title = 'Mine', updated_at = 77 WHERE id = ?1",
            params![m.keeper],
        )
        .unwrap();

    undo_merge_albums(&mut m.conn, &[m.receipt.clone()]).unwrap();

    let row = db::get_album(&m.conn, m.keeper).unwrap().unwrap();
    assert_eq!((row.title.as_deref(), row.updated_at), (Some("Mine"), 77));
    assert_eq!(placed(&m.conn, &[m.moved]), vec![(m.twin, Some(1))]);
}

#[test]
fn undo_keeps_a_member_added_since() {
    let mut m = merged();
    let added = track(&m.conn, "Added", None);
    file(&m.conn, m.keeper, added, Some(9));

    undo_merge_albums(&mut m.conn, &[m.receipt.clone()]).unwrap();

    assert_eq!(
        placed(&m.conn, &[added, m.moved]),
        vec![(m.keeper, Some(9)), (m.twin, Some(1))]
    );
    let row = db::get_album(&m.conn, m.keeper).unwrap().unwrap();
    assert_eq!((row.title.as_deref(), row.updated_at), (Some(""), 5));
}

#[test]
fn undo_skips_a_dismissal_whose_other_album_is_gone() {
    let mut conn = db::open_in_memory().unwrap();
    let (keeper, _) = album_with(&conn, "D", &run(1));
    let (twin, _) = album_with(&conn, "D", &run(1));
    let gone = album(&conn, "Gone", ALBUM_KIND);
    let kept = album(&conn, "Kept", ALBUM_KIND);
    dismiss(&conn, twin, gone, 7);
    dismiss(&conn, twin, kept, 8);
    let receipt = merge(&mut conn, keeper, &[twin], 50);
    assert_eq!(receipt.removed_dismissals.len(), 2);
    conn.execute("DELETE FROM albums WHERE id = ?1", params![gone])
        .unwrap();

    undo_merge_albums(&mut conn, &[receipt]).unwrap();

    assert_eq!(
        db::list_album_twin_dismissals(&conn).unwrap(),
        vec![crate::dto::AlbumPair {
            album_lo: twin,
            album_hi: kept
        }]
    );
    assert!(db::get_album(&conn, twin).unwrap().is_some());
}

// ---- Notes ----

fn note(conn: &Connection, album_id: i64, body: &str, stamp: i64) {
    crate::db::set_album_note(conn, album_id, Some(body), stamp).unwrap();
}

fn note_of(conn: &Connection, album_id: i64) -> Option<(String, i64)> {
    crate::db::album_note(conn, album_id)
        .unwrap()
        .map(|n| (n.body, n.updated_at))
}

fn note_field(plan: &MergePlan) -> Option<FieldOutcome> {
    plan.fields.iter().find(|f| f.field == "note").cloned()
}

#[test]
fn the_keepers_note_wins_and_the_twins_is_listed_as_dropped() {
    let mut conn = db::open_in_memory().unwrap();
    let (keeper, _) = album_with(&conn, "N", &run(1));
    let (twin, _) = album_with(&conn, "N", &run(1));
    note(&conn, keeper, "mine", 10);
    note(&conn, twin, "theirs", 20);
    let planned = plan(&conn, keeper, &[twin]);
    let field = note_field(&planned).unwrap();
    assert_eq!(field.kept.as_deref(), Some("mine"));
    assert_eq!(field.filled, None);
    assert_eq!(field.dropped, vec!["theirs".to_string()]);

    let receipt = merge(&mut conn, keeper, &[twin], 50);

    assert_eq!(note_of(&conn, keeper), Some(("mine".into(), 10)));
    assert_eq!(note_of(&conn, twin), None);
    assert_eq!(receipt.removed_notes.len(), 1);
    assert_eq!(receipt.removed_notes[0].album_id, twin);
}

#[test]
fn a_keeper_without_a_note_takes_the_first_twins_and_lists_the_rest() {
    let mut conn = db::open_in_memory().unwrap();
    let (keeper, _) = album_with(&conn, "N", &run(1));
    let (a, _) = album_with(&conn, "N", &run(1));
    let (b, _) = album_with(&conn, "N", &run(1));
    note(&conn, a, "first", 20);
    note(&conn, b, "second", 30);
    let field = note_field(&plan(&conn, keeper, &[b, a])).unwrap();
    assert_eq!(field.filled.as_deref(), Some("first"));
    assert_eq!(field.dropped, vec!["second".to_string()]);

    merge(&mut conn, keeper, &[a, b], 50);

    assert_eq!(note_of(&conn, keeper), Some(("first".into(), 20)));
}

#[test]
fn no_notes_adds_no_note_field() {
    let conn = db::open_in_memory().unwrap();
    let (keeper, _) = album_with(&conn, "N", &run(1));
    let (twin, _) = album_with(&conn, "N", &run(1));
    assert_eq!(note_field(&plan(&conn, keeper, &[twin])), None);
}

#[test]
fn undo_restores_the_notes_of_both_cases_exactly() {
    for keeper_has_note in [true, false] {
        let mut conn = db::open_in_memory().unwrap();
        let (keeper, _) = album_with(&conn, "N", &run(1));
        let (a, _) = album_with(&conn, "N", &run(1));
        let (b, _) = album_with(&conn, "N", &run(1));
        if keeper_has_note {
            note(&conn, keeper, "mine", 10);
        }
        note(&conn, a, "first", 20);
        note(&conn, b, "second", 30);
        let before = (index_state(&conn), untouchable(&conn));

        let receipt = merge(&mut conn, keeper, &[a, b], 50);
        undo_merge_albums(&mut conn, &[receipt]).unwrap();

        assert_eq!((index_state(&conn), untouchable(&conn)), before);
    }
}

#[test]
fn a_note_edited_since_the_merge_survives_the_undo() {
    let mut conn = db::open_in_memory().unwrap();
    let (keeper, _) = album_with(&conn, "N", &run(1));
    let (twin, _) = album_with(&conn, "N", &run(1));
    note(&conn, twin, "theirs", 20);
    let receipt = merge(&mut conn, keeper, &[twin], 50);
    note(&conn, keeper, "edited", 60);

    undo_merge_albums(&mut conn, &[receipt]).unwrap();

    assert_eq!(note_of(&conn, keeper), Some(("edited".into(), 60)));
    assert_eq!(note_of(&conn, twin), Some(("theirs".into(), 20)));
}

#[test]
fn merge_all_over_three_groups_carries_and_undoes_each_note() {
    let mut conn = db::open_in_memory().unwrap();
    let mut requests = Vec::new();
    for g in 0..3 {
        let (keeper, _) = album_with(&conn, &format!("G{g}"), &run(1));
        let (twin, _) = album_with(&conn, &format!("G{g}"), &run(1));
        if g != 1 {
            note(&conn, keeper, "mine", 10);
        }
        note(&conn, twin, "theirs", 20);
        requests.push(request(keeper, &[twin]));
    }
    let before = (index_state(&conn), untouchable(&conn));
    let (plans, refused) = check_album_merges(&conn, &requests).unwrap();
    assert_eq!(refused, vec![]);

    let receipts = merge_albums(&mut conn, &plans, 50).unwrap();

    let bodies: Vec<_> = requests
        .iter()
        .map(|r| note_of(&conn, r.keeper_id).unwrap().0)
        .collect();
    assert_eq!(bodies, vec!["mine", "theirs", "mine"]);
    undo_merge_albums(&mut conn, &receipts).unwrap();
    assert_eq!((index_state(&conn), untouchable(&conn)), before);
}

#[test]
fn a_receipt_without_note_fields_reads_and_undoes() {
    let mut conn = db::open_in_memory().unwrap();
    let (keeper, _) = album_with(&conn, "N", &run(1));
    let (twin, _) = album_with(&conn, "N", &run(1));
    let receipt = merge(&mut conn, keeper, &[twin], 50);
    let mut json = serde_json::to_value(&receipt).unwrap();
    for key in ["keeper_note_before", "keeper_note_after", "removed_notes"] {
        json.as_object_mut().unwrap().remove(key);
    }
    let old: AlbumMergeReceipt = serde_json::from_value(json).unwrap();

    undo_merge_albums(&mut conn, &[old]).unwrap();

    assert!(db::get_album(&conn, twin).unwrap().is_some());
}

// ---- Preview ----

// Three albums with colliding, free and unset numbers across two discs, one playlist holding the
// second, and a cover on the third.
fn three_albums(conn: &Connection) -> Vec<i64> {
    let (a, _) = album_with(conn, "Trio", &[(1, Some(1)), (1, Some(2)), (1, Some(3))]);
    let (b, _) = album_with(
        conn,
        "Trio",
        &[(1, Some(2)), (1, Some(3)), (1, Some(4)), (1, None)],
    );
    let (c, _) = album_with(conn, "Trio", &[(1, Some(3)), (1, Some(5)), (2, Some(1))]);
    let list = playlist(conn);
    entry(conn, list, b, 0);
    let art = cover(conn, 1);
    conn.execute(
        "UPDATE albums SET cover_id = ?1 WHERE id = ?2",
        params![art, c],
    )
    .unwrap();
    vec![a, b, c]
}

// The (disc, number) of every moved member, sorted.
fn written_numbers(conn: &Connection, receipt: &AlbumMergeReceipt) -> Vec<(i64, i64)> {
    let mut written: Vec<(i64, i64)> = receipt
        .moved_members
        .iter()
        .map(|m| {
            let disc: i64 = conn
                .query_row(
                    "SELECT COALESCE(raw_disc_no, 1) FROM tracks WHERE id = ?1",
                    params![m.track_id],
                    |r| r.get(0),
                )
                .unwrap();
            (disc, m.track_no_after)
        })
        .collect();
    written.sort();
    written
}

#[test]
fn the_preview_numbers_equal_what_the_merge_writes_for_every_keeper() {
    for pick in 0..3 {
        let mut conn = db::open_in_memory().unwrap();
        let ids = three_albums(&conn);
        let group = request(ids[0], &ids[1..]);
        let preview = db::preview_album_merge(&conn, &group).unwrap();
        assert_eq!(preview.keeper_id, ids[0]);
        assert_eq!(preview.twin_ids, ids[1..].to_vec());
        assert_eq!(preview.by_keeper.len(), 3);
        let view = preview.by_keeper[pick].plan.clone().unwrap();
        assert_eq!(view.keeper_id, ids[pick]);
        assert!(preview.by_keeper[pick].refusal.is_none());

        let twins: Vec<i64> = ids.iter().copied().filter(|&id| id != ids[pick]).collect();
        let receipt = merge(&mut conn, ids[pick], &twins, 50);

        let mut previewed: Vec<(i64, i64)> = view
            .kept_numbers
            .iter()
            .map(|n| (n.disc, n.no))
            .chain(view.renumbered.iter().map(|n| (n.disc, n.to)))
            .collect();
        previewed.sort();
        assert_eq!(previewed, written_numbers(&conn, &receipt), "keeper {pick}");
        assert_eq!(view.moved, receipt.moved_members.len() as i64);
        let renumbered_from: Vec<Option<i64>> = receipt
            .moved_members
            .iter()
            .filter(|m| m.track_no_before != Some(m.track_no_after))
            .map(|m| m.track_no_before)
            .collect();
        let mut previewed_from: Vec<Option<i64>> = view.renumbered.iter().map(|n| n.from).collect();
        let mut written_from = renumbered_from;
        previewed_from.sort();
        written_from.sort();
        assert_eq!(previewed_from, written_from, "keeper {pick}");
        let members_now: i64 = conn
            .query_row(
                "SELECT COUNT(*) FROM album_tracks WHERE album_id = ?1",
                params![ids[pick]],
                |r| r.get(0),
            )
            .unwrap();
        assert_eq!(view.total_tracks, members_now);
        let moved_slots: i64 = view.entries.iter().map(|e| e.slots).sum();
        assert_eq!(moved_slots, receipt.moved_entries.len() as i64);
    }
}

#[test]
fn the_preview_reports_cover_playlists_and_refusals_and_writes_nothing() {
    let conn = db::open_in_memory().unwrap();
    let ids = three_albums(&conn);
    let single = album(&conn, "Trio", SINGLE_KIND);
    let before = index_state(&conn);

    let preview = db::preview_album_merge(&conn, &request(ids[0], &ids[1..])).unwrap();
    let by_b = preview.by_keeper[1].plan.clone().unwrap();
    assert_eq!(by_b.cover.kind, crate::dto::AlbumMergeCoverKind::Filled);
    assert_eq!(by_b.cover.from_album_id, Some(ids[2]));
    assert_eq!(by_b.keeper_playlists.len(), 1);
    assert!(by_b.entries.is_empty());
    let by_a = preview.by_keeper[0].plan.clone().unwrap();
    assert_eq!(by_a.entries.len(), 1);
    assert_eq!(by_a.entries[0].slots, 1);
    assert!(by_a.keeper_playlists.is_empty());

    let with_single = db::preview_album_merge(&conn, &request(ids[0], &[ids[1], single])).unwrap();
    assert_eq!(
        with_single.by_keeper[2].refusal.as_ref().unwrap().reason,
        AlbumMergeRefusalReason::KeeperSingle
    );
    assert_eq!(
        with_single.by_keeper[0].refusal.as_ref().unwrap().reason,
        AlbumMergeRefusalReason::TwinSingle
    );
    assert_eq!(index_state(&conn), before);
}

#[test]
fn the_cover_kind_serializes_camel_case() {
    use crate::dto::AlbumMergeCoverKind::*;
    let names: Vec<String> = [Keeper, KeeperOverOther, Filled, Members]
        .iter()
        .map(|k| {
            serde_json::to_value(k)
                .unwrap()
                .as_str()
                .unwrap()
                .to_string()
        })
        .collect();
    assert_eq!(names, ["keeper", "keeperOverOther", "filled", "members"]);
}

// ---- Scale ----

#[test]
fn a_500_group_merge_on_50k_is_timed() {
    let mut conn = db::open_in_memory().unwrap();
    db::restore_points::seed_50k(&mut conn);
    // Each even album up to 1000 becomes the twin of its odd neighbour.
    conn.execute(
        "UPDATE albums
         SET title = (SELECT a.title FROM albums a WHERE a.id = albums.id - 1),
             album_artist = (SELECT a.album_artist FROM albums a WHERE a.id = albums.id - 1)
         WHERE id <= 1000 AND id % 2 = 0",
        [],
    )
    .unwrap();
    let requests: Vec<AlbumMergeRequest> = (1..=1000)
        .step_by(2)
        .map(|odd| request(odd, &[odd + 1]))
        .collect();
    let before = index_state(&conn);

    let started = Instant::now();
    let (plans, refused) = check_album_merges(&conn, &requests).unwrap();
    let check_ms = started.elapsed().as_millis();
    assert_eq!((plans.len(), refused.len()), (500, 0));

    let started = Instant::now();
    let receipts = merge_albums(&mut conn, &plans, 50).unwrap();
    let merge_ms = started.elapsed().as_millis();
    assert_eq!(receipts.len(), 500);

    let started = Instant::now();
    undo_merge_albums(&mut conn, &receipts).unwrap();
    let undo_ms = started.elapsed().as_millis();

    eprintln!(
        "album merge of 500 groups on a 50k-track library: check {check_ms} ms, merge {merge_ms} ms, \
         undo {undo_ms} ms"
    );
    assert!(merge_ms < 2000, "the merge took {merge_ms} ms");
    assert_eq!(index_state(&conn), before);
}
