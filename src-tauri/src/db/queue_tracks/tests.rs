/*
 * Queue row resolution over an in-memory database: track gains, album gains and album positions.
 */

use super::*;
use crate::db::open_in_memory;

// A track stamped size 1000, mtime 2000, measured at `lufs` when given, on `disc`.
fn track(conn: &Connection, name: &str, lufs: Option<f64>, disc: Option<i64>) -> i64 {
    conn.execute(
        "INSERT INTO tracks (source_path, filename, ext, size_bytes, mtime, has_embedded_cover,
             scanned_at, duration_secs, raw_disc_no, loudness_lufs, loudness_size, loudness_mtime)
         VALUES (?1, ?1, 'mp3', 1000, 2000, 0, 1, 200.0, ?2, ?3, ?4, 2000)",
        rusqlite::params![name, disc, lufs, lufs.map(|_| 1000)],
    )
    .unwrap();
    conn.last_insert_rowid()
}

// An album of `kind` holding `members` as (track id, track number).
fn album(conn: &Connection, kind: &str, members: &[(i64, i64)]) -> i64 {
    conn.execute(
        "INSERT INTO albums (kind, created_at, updated_at) VALUES (?1, 1, 1)",
        [kind],
    )
    .unwrap();
    let id = conn.last_insert_rowid();
    for (track, no) in members {
        conn.execute(
            "INSERT INTO album_tracks (album_id, track_id, track_no) VALUES (?1, ?2, ?3)",
            [id, *track, *no],
        )
        .unwrap();
    }
    id
}

fn resolve(conn: &Connection, ids: &[i64]) -> HashMap<i64, QueueRow> {
    let rows = load_queue_tracks(conn, ids).unwrap();
    rows.into_iter().map(|r| (r.id, r)).collect()
}

#[test]
fn queue_tracks_resolve_a_levelling_gain() {
    let conn = open_in_memory().unwrap();
    let none = track(&conn, "/m/none.mp3", None, None);
    let tagged = track(&conn, "/m/tagged.mp3", None, None);
    let opus = track(&conn, "/m/opus.OPUS", None, None);
    conn.execute("UPDATE tracks SET ext = 'OPUS' WHERE id = ?1", [opus])
        .unwrap();
    let fresh = track(&conn, "/m/fresh.mp3", Some(-24.0), None);
    let stale = track(&conn, "/m/stale.mp3", Some(-24.0), None);
    conn.execute(
        "UPDATE tracks SET rg_track_gain = -4.0 WHERE id = ?1",
        [tagged],
    )
    .unwrap();
    conn.execute(
        "UPDATE tracks SET rg_track_gain = -3.0 WHERE id = ?1",
        [opus],
    )
    .unwrap();
    conn.execute(
        "UPDATE tracks SET loudness_peak = 0.9 WHERE id = ?1",
        [fresh],
    )
    .unwrap();
    conn.execute(
        "UPDATE tracks SET loudness_peak = 0.1, loudness_size = 999 WHERE id = ?1",
        [stale],
    )
    .unwrap();

    let rows = resolve(&conn, &[none, tagged, opus, fresh, stale, 9999]);
    assert_eq!(rows.len(), 5, "an absent id does not come back");
    assert_eq!(rows[&none].gain_db, 0.0);
    assert_eq!(rows[&tagged].gain_db, -4.0);
    assert_eq!(
        rows[&opus].gain_db, 2.0,
        "Opus R128 gain gets the +5 dB offset"
    );
    // -18 - (-24) = 6 dB, capped by peak 0.9 to about 0.915 dB.
    let fresh_db = rows[&fresh].gain_db;
    assert!((fresh_db - 0.9151).abs() < 1e-3, "{fresh_db}");
    assert_eq!(rows[&stale].gain_db, 0.0, "a stale stamp is ignored");
}

#[test]
fn album_rows_carry_album_gain_id_and_position() {
    let conn = open_in_memory().unwrap();
    let d2 = track(&conn, "/m/d2t1.mp3", Some(-20.0), Some(2));
    let d1b = track(&conn, "/m/d1t2.mp3", Some(-20.0), Some(1));
    let d1a = track(&conn, "/m/d1t1.mp3", Some(-20.0), None);
    let id = album(&conn, "album", &[(d2, 1), (d1b, 2), (d1a, 1)]);
    let rows = resolve(&conn, &[d2, d1b, d1a]);
    let pos = |t: i64| rows[&t].album.map(|a| (a.id, a.pos));
    assert_eq!(pos(d1a), Some((id, 0)));
    assert_eq!(pos(d1b), Some((id, 1)));
    assert_eq!(pos(d2), Some((id, 2)), "disc 2 follows disc 1");
    assert_eq!(rows[&d1a].album_gain_db, Some(2.0));
    assert_eq!(rows[&d1a].gain_db, 2.0);
}

#[test]
fn an_unmeasured_member_drops_album_gain_for_the_whole_album() {
    let conn = open_in_memory().unwrap();
    let a = track(&conn, "/m/a.mp3", Some(-20.0), None);
    let b = track(&conn, "/m/b.mp3", None, None);
    album(&conn, "album", &[(a, 1), (b, 2)]);
    // Only the measured row is queued; its unqueued sibling still blocks the album gain.
    let rows = resolve(&conn, &[a]);
    assert_eq!(rows[&a].album_gain_db, None);
    assert!(rows[&a].album.is_some());
}

#[test]
fn a_stale_stamp_counts_as_unmeasured() {
    let conn = open_in_memory().unwrap();
    let a = track(&conn, "/m/a.mp3", Some(-20.0), None);
    let b = track(&conn, "/m/b.mp3", Some(-20.0), None);
    conn.execute("UPDATE tracks SET size_bytes = 999 WHERE id = ?1", [b])
        .unwrap();
    album(&conn, "album", &[(a, 1), (b, 2)]);
    let rows = resolve(&conn, &[a, b]);
    assert_eq!(rows[&a].album_gain_db, None);
    assert_eq!(rows[&b].gain_db, 0.0);
}

#[test]
fn a_single_uses_track_gain_only() {
    let conn = open_in_memory().unwrap();
    let t = track(&conn, "/m/s.mp3", Some(-20.0), None);
    conn.execute("UPDATE tracks SET rg_album_gain = -6.0 WHERE id = ?1", [t])
        .unwrap();
    album(&conn, "single", &[(t, 1)]);
    let row = &resolve(&conn, &[t])[&t];
    assert_eq!((row.album_gain_db, row.album), (None, None));
    assert_eq!(row.gain_db, 2.0);
}

#[test]
fn an_unfiled_track_has_no_album() {
    let conn = open_in_memory().unwrap();
    let t = track(&conn, "/m/loose.mp3", Some(-20.0), None);
    conn.execute("UPDATE tracks SET rg_album_gain = -6.0 WHERE id = ?1", [t])
        .unwrap();
    let rows = resolve(&conn, &[t, 9999]);
    assert_eq!(rows.len(), 1, "an absent id does not come back");
    assert_eq!((rows[&t].album_gain_db, rows[&t].album), (None, None));
}

#[test]
fn a_tag_album_gain_wins_on_its_row() {
    let conn = open_in_memory().unwrap();
    let a = track(&conn, "/m/a.mp3", Some(-20.0), None);
    let b = track(&conn, "/m/b.mp3", None, None);
    conn.execute("UPDATE tracks SET rg_album_gain = -6.0 WHERE id = ?1", [a])
        .unwrap();
    album(&conn, "album", &[(a, 1), (b, 2)]);
    let rows = resolve(&conn, &[a, b]);
    assert_eq!(rows[&a].album_gain_db, Some(-6.0));
    assert_eq!(rows[&b].album_gain_db, None);
}

// Prints the resolve time of a whole-library queue; run with --ignored.
#[test]
#[ignore]
fn times_a_whole_library_resolve() {
    let conn = open_in_memory().unwrap();
    let mut ids = Vec::new();
    for n in 0..20_000 {
        ids.push(track(&conn, &format!("/m/{n}.mp3"), Some(-20.0), None));
    }
    for chunk in ids.chunks(10) {
        let members: Vec<(i64, i64)> = chunk.iter().zip(1..).map(|(t, n)| (*t, n)).collect();
        album(&conn, "album", &members);
    }
    let start = std::time::Instant::now();
    let rows = load_queue_tracks(&conn, &ids).unwrap();
    eprintln!("resolved {} rows in {:?}", rows.len(), start.elapsed());
}
