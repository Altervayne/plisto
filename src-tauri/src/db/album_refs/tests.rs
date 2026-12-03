use rusqlite::params;

use super::*;
use crate::db;
use crate::dto::{AlbumFields, TagAlbumPlan, TagAlbumTarget};

fn track(conn: &Connection, name: &str) -> i64 {
    conn.execute(
        "INSERT INTO tracks (source_path, filename, ext, size_bytes, mtime, has_embedded_cover, scanned_at)
         VALUES (?1, ?2, 'mp3', 10, 20, 0, 30)",
        params![format!("/m/{name}.mp3"), format!("{name}.mp3")],
    )
    .unwrap();
    conn.last_insert_rowid()
}

// An album holding `members` numbered in the given order.
fn album(conn: &Connection, members: &[i64]) -> i64 {
    conn.execute(
        "INSERT INTO albums (title, kind, created_at, updated_at) VALUES ('Record', 'album', 1, 1)",
        [],
    )
    .unwrap();
    let id = conn.last_insert_rowid();
    for (n, &track_id) in members.iter().enumerate() {
        conn.execute(
            "INSERT INTO album_tracks (album_id, track_id, track_no) VALUES (?1, ?2, ?3)",
            params![id, track_id, n as i64 + 1],
        )
        .unwrap();
    }
    id
}

// A playlist holding one album entry.
fn entered(conn: &Connection, album_id: i64) -> i64 {
    let id = db::create_playlist(conn, Some("Mix".into()), 1).unwrap().id;
    conn.execute(
        "INSERT INTO playlist_tracks (playlist_id, album_id, position) VALUES (?1, ?2, 1)",
        params![id, album_id],
    )
    .unwrap();
    id
}

// A box holding one album item.
fn pinned(conn: &mut Connection, album_id: i64) -> i64 {
    let pin = db::create_pin(conn, "Car", "player", 1).unwrap().id;
    db::add_pin_albums(conn, pin, &[album_id], 1).unwrap();
    pin
}

// A box's items as (track, album), in order.
fn items(conn: &Connection, pin_id: i64) -> Vec<(Option<i64>, Option<i64>)> {
    db::list_pins(conn)
        .unwrap()
        .1
        .into_iter()
        .filter(|i| i.pin_id == pin_id)
        .map(|i| (i.track_id, i.album_id))
        .collect()
}

fn tracks_of(conn: &Connection, playlist_id: i64) -> Vec<Option<i64>> {
    conn.prepare(
        "SELECT track_id FROM playlist_tracks WHERE playlist_id = ?1 ORDER BY position, id",
    )
    .unwrap()
    .query_map(params![playlist_id], |r| r.get(0))
    .unwrap()
    .collect::<rusqlite::Result<Vec<_>>>()
    .unwrap()
}

fn as_tracks(ids: &[i64]) -> Vec<(Option<i64>, Option<i64>)> {
    ids.iter().map(|&id| (Some(id), None)).collect()
}

#[test]
fn referenced_albums_reads_entries_and_pinned_items_once_each() {
    let mut conn = db::open_in_memory().unwrap();
    let (a, b, c) = (track(&conn, "a"), track(&conn, "b"), track(&conn, "c"));
    let listed = album(&conn, &[b, a]);
    let both = album(&conn, &[c]);
    let pinned_only = album(&conn, &[]);
    album(&conn, &[]);
    entered(&conn, listed);
    entered(&conn, both);
    pinned(&mut conn, both);
    pinned(&mut conn, pinned_only);

    assert_eq!(
        referenced_albums(&conn).unwrap(),
        vec![(listed, vec![b, a]), (both, vec![c]), (pinned_only, vec![])]
    );
}

#[test]
fn a_deleted_album_hands_every_member_to_its_entries_and_pinned_items() {
    let mut conn = db::open_in_memory().unwrap();
    let (m1, m2) = (track(&conn, "m1"), track(&conn, "m2"));
    let record = album(&conn, &[m1, m2]);
    let list = entered(&conn, record);
    let pin = pinned(&mut conn, record);

    db::delete_album(&mut conn, record).unwrap();

    assert_eq!(tracks_of(&conn, list), vec![Some(m1), Some(m2)]);
    assert_eq!(items(&conn, pin), as_tracks(&[m1, m2]));
}

#[test]
fn a_tag_batch_undo_turns_a_pinned_album_into_its_tracks() {
    let mut conn = db::open_in_memory().unwrap();
    let (m1, m2) = (track(&conn, "m1"), track(&conn, "m2"));
    let plan = TagAlbumPlan {
        track_ids: vec![m1, m2],
        target: TagAlbumTarget::New {
            fields: AlbumFields {
                title: Some("T".into()),
                album_artist: None,
                year: None,
                genre: None,
            },
        },
    };
    let receipt = db::create_albums_from_tags(&mut conn, &[plan], &[None], 10).unwrap();
    let created = receipt.created[0].id;
    let list = entered(&conn, created);
    let pin = pinned(&mut conn, created);

    db::revert_albums_from_tags(&mut conn, &receipt).unwrap();

    assert!(db::get_album(&conn, created).unwrap().is_none());
    assert_eq!(tracks_of(&conn, list), vec![Some(m1), Some(m2)]);
    assert_eq!(items(&conn, pin), as_tracks(&[m1, m2]));
}
