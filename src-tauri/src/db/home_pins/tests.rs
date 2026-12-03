use rusqlite::params;

use super::*;
use crate::db;

fn track(conn: &Connection, name: &str) -> i64 {
    conn.execute(
        "INSERT INTO tracks (source_path, filename, ext, size_bytes, mtime, has_embedded_cover, scanned_at)
         VALUES (?1, ?2, 'mp3', 10, 20, 0, 30)",
        params![format!("/m/{name}.mp3"), format!("{name}.mp3")],
    )
    .unwrap();
    conn.last_insert_rowid()
}

// An album of `kind` holding `members` numbered in the given order.
fn album(conn: &Connection, kind: &str, members: &[i64]) -> i64 {
    conn.execute(
        "INSERT INTO albums (title, kind, created_at, updated_at) VALUES ('Record', ?1, 1, 1)",
        params![kind],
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

// One playlist holding `slots` in order: a track slot or an album entry each.
fn playlist(conn: &Connection, slots: &[(Option<i64>, Option<i64>)]) -> i64 {
    let id = db::create_playlist(conn, Some("Mix".into()), 1).unwrap().id;
    for (n, &(track_id, album_id)) in slots.iter().enumerate() {
        conn.execute(
            "INSERT INTO playlist_tracks (playlist_id, track_id, album_id, position) VALUES (?1, ?2, ?3, ?4)",
            params![id, track_id, album_id, n as i64 + 1],
        )
        .unwrap();
    }
    id
}

// A box's items as (track, album, position), in order.
fn items(conn: &Connection, pin_id: i64) -> Vec<(Option<i64>, Option<i64>, i64)> {
    list_pins(conn)
        .unwrap()
        .1
        .into_iter()
        .filter(|i| i.pin_id == pin_id)
        .map(|i| (i.track_id, i.album_id, i.position))
        .collect()
}

fn item_rows(conn: &Connection, pin_id: i64) -> Vec<PinItemRow> {
    list_pins(conn)
        .unwrap()
        .1
        .into_iter()
        .filter(|i| i.pin_id == pin_id)
        .collect()
}

fn updated_at(conn: &Connection, pin_id: i64) -> i64 {
    get_pin(conn, pin_id).unwrap().unwrap().updated_at
}

#[test]
fn a_label_is_trimmed_cut_to_40_characters_and_never_empty() {
    let conn = db::open_in_memory().unwrap();
    let pin = create_pin(&conn, "  Car  ", "player", 5).unwrap();
    assert_eq!(
        (
            pin.label.as_str(),
            pin.mode.as_str(),
            pin.created_at,
            pin.updated_at
        ),
        ("Car", "player", 5, 5)
    );

    // 45 two-byte characters: the cut counts characters, not bytes.
    let long = "\u{e9}".repeat(45);
    let pin = create_pin(&conn, &long, "both", 5).unwrap();
    assert_eq!(pin.label, "\u{e9}".repeat(40));
    assert_eq!(
        pin_label(&format!("{} x", "a".repeat(39))),
        Some("a".repeat(39))
    );

    assert!(create_pin(&conn, "   ", "player", 5).is_err());
    assert!(create_pin(&conn, "Car", "radio", 5).is_err());
    assert!(rename_pin(&conn, pin.id, "\t", 6).is_err());
    assert_eq!(
        get_pin(&conn, pin.id).unwrap().unwrap().label,
        "\u{e9}".repeat(40)
    );

    rename_pin(&conn, pin.id, " Road trip ", 7).unwrap();
    let renamed = get_pin(&conn, pin.id).unwrap().unwrap();
    assert_eq!(
        (renamed.label.as_str(), renamed.updated_at),
        ("Road trip", 7)
    );
}

#[test]
fn a_deleted_top_id_is_never_reused() {
    let conn = db::open_in_memory().unwrap();
    create_pin(&conn, "One", "player", 1).unwrap();
    let top = create_pin(&conn, "Two", "player", 1).unwrap().id;
    delete_pin(&conn, top).unwrap();
    let next = create_pin(&conn, "Three", "player", 1).unwrap().id;
    assert!(next > top, "{next} reuses {top}");
}

#[test]
fn adds_skip_what_is_held_or_unknown_and_a_single_lands_as_its_track() {
    let mut conn = db::open_in_memory().unwrap();
    let (a, b, c, s) = (
        track(&conn, "a"),
        track(&conn, "b"),
        track(&conn, "c"),
        track(&conn, "s"),
    );
    let record = album(&conn, "album", &[b, c]);
    let single = album(&conn, "single", &[s]);
    let pin = create_pin(&conn, "Car", "player", 1).unwrap().id;

    let added = add_pin_tracks(&mut conn, pin, &[a, 999, a], 2).unwrap();
    assert_eq!(added.len(), 1);
    assert_eq!(
        add_pin_tracks(&mut conn, pin, &[a], 3).unwrap(),
        Vec::<i64>::new()
    );

    let added = add_pin_albums(&mut conn, pin, &[record, 999, single, record], 4).unwrap();
    assert_eq!(added.len(), 2);
    assert_eq!(
        items(&conn, pin),
        vec![
            (Some(a), None, 1),
            (None, Some(record), 2),
            (Some(s), None, 3)
        ]
    );
    assert_eq!(
        add_pin_tracks(&mut conn, pin, &[s], 5).unwrap(),
        Vec::<i64>::new()
    );
    assert_eq!(updated_at(&conn, pin), 5);

    assert_eq!(
        add_pin_tracks(&mut conn, 999, &[b], 6).unwrap(),
        Vec::<i64>::new()
    );
    let total: i64 = conn
        .query_row("SELECT COUNT(*) FROM home_pin_items", [], |r| r.get(0))
        .unwrap();
    assert_eq!(total, 3, "an unknown box writes nothing");
}

#[test]
fn a_box_from_a_playlist_keeps_its_order_and_skips_repeats() {
    let mut conn = db::open_in_memory().unwrap();
    let (a, b, c) = (track(&conn, "a"), track(&conn, "b"), track(&conn, "c"));
    let record = album(&conn, "album", &[b, c]);
    let mix = playlist(
        &conn,
        &[
            (Some(a), None),
            (None, Some(record)),
            (Some(c), None),
            (Some(a), None),
            (None, Some(record)),
        ],
    );

    let pin = create_pin_from_playlist(&mut conn, "Mix", "organizer", mix, 9).unwrap();
    assert_eq!(
        (pin.label.as_str(), pin.mode.as_str()),
        ("Mix", "organizer")
    );
    assert_eq!(
        items(&conn, pin.id),
        vec![
            (Some(a), None, 1),
            (None, Some(record), 2),
            (Some(c), None, 3)
        ]
    );

    // Copying it again into the same box adds nothing and counts every entry as skipped.
    let copy = add_playlist_to_pin(&mut conn, pin.id, mix, 10).unwrap();
    assert_eq!(
        copy,
        PinCopyResult {
            added: vec![],
            skipped: 5
        }
    );

    let other = create_pin(&conn, "Other", "player", 1).unwrap().id;
    add_pin_tracks(&mut conn, other, &[c], 1).unwrap();
    let copy = add_playlist_to_pin(&mut conn, other, mix, 11).unwrap();
    assert_eq!((copy.added.len(), copy.skipped), (2, 3));
    assert_eq!(
        items(&conn, other),
        vec![
            (Some(c), None, 1),
            (Some(a), None, 2),
            (None, Some(record), 3)
        ]
    );

    let empty = playlist(&conn, &[]);
    let pins_before = list_pins(&conn).unwrap().0.len();
    assert!(create_pin_from_playlist(&mut conn, "Empty", "player", empty, 1).is_err());
    assert!(create_pin_from_playlist(&mut conn, "Gone", "player", 999, 1).is_err());
    assert_eq!(
        list_pins(&conn).unwrap().0.len(),
        pins_before,
        "a refused copy creates no box"
    );
}

#[test]
fn removed_rows_are_restored_exactly() {
    let mut conn = db::open_in_memory().unwrap();
    let ids: Vec<i64> = (0..5).map(|n| track(&conn, &format!("t{n}"))).collect();
    let record = album(&conn, "album", &[]);
    let pin = create_pin(&conn, "Car", "player", 1).unwrap().id;
    add_pin_tracks(&mut conn, pin, &ids, 1).unwrap();
    add_pin_albums(&mut conn, pin, &[record], 1).unwrap();
    let before = item_rows(&conn, pin);

    let taken = vec![before[0].id, before[2].id, before[5].id, 999];
    let removed = remove_pin_items(&mut conn, &taken, 2).unwrap();
    assert_eq!(
        removed,
        vec![before[0].clone(), before[2].clone(), before[5].clone()]
    );
    assert_eq!(
        items(&conn, pin),
        vec![
            (Some(ids[1]), None, 1),
            (Some(ids[3]), None, 2),
            (Some(ids[4]), None, 3)
        ]
    );
    assert_eq!(updated_at(&conn, pin), 2);

    restore_pin_items(&mut conn, &removed, 3).unwrap();
    assert_eq!(item_rows(&conn, pin), before);
    assert_eq!(updated_at(&conn, pin), 3);

    // A row whose track has gone since is skipped; the rest still land in place.
    let removed = remove_pin_items(&mut conn, &[before[1].id, before[3].id], 4).unwrap();
    conn.execute("DELETE FROM tracks WHERE id = ?1", params![ids[1]])
        .unwrap();
    restore_pin_items(&mut conn, &removed, 5).unwrap();
    let after: Vec<i64> = item_rows(&conn, pin).iter().map(|r| r.id).collect();
    assert_eq!(
        after,
        vec![
            before[0].id,
            before[2].id,
            before[3].id,
            before[4].id,
            before[5].id
        ]
    );
}

#[test]
fn reorder_follows_the_list_and_keeps_what_it_leaves_out() {
    let mut conn = db::open_in_memory().unwrap();
    let ids: Vec<i64> = (0..4).map(|n| track(&conn, &format!("t{n}"))).collect();
    let pin = create_pin(&conn, "Car", "player", 1).unwrap().id;
    let items_ids = add_pin_tracks(&mut conn, pin, &ids, 1).unwrap();

    reorder_pin(
        &mut conn,
        pin,
        &[items_ids[3], 999, items_ids[1], items_ids[3]],
        6,
    )
    .unwrap();
    let order: Vec<(i64, i64)> = item_rows(&conn, pin)
        .iter()
        .map(|r| (r.id, r.position))
        .collect();
    assert_eq!(
        order,
        vec![
            (items_ids[3], 1),
            (items_ids[1], 2),
            (items_ids[0], 3),
            (items_ids[2], 4)
        ]
    );
    assert_eq!(updated_at(&conn, pin), 6);
}

#[test]
fn deleting_a_box_cascades_its_items() {
    let mut conn = db::open_in_memory().unwrap();
    let a = track(&conn, "a");
    let keep = create_pin(&conn, "Keep", "player", 1).unwrap().id;
    let gone = create_pin(&conn, "Gone", "player", 1).unwrap().id;
    add_pin_tracks(&mut conn, keep, &[a], 1).unwrap();
    add_pin_tracks(&mut conn, gone, &[a], 1).unwrap();

    delete_pin(&conn, gone).unwrap();
    let (pins, items) = list_pins(&conn).unwrap();
    assert_eq!(pins.iter().map(|p| p.id).collect::<Vec<_>>(), vec![keep]);
    assert_eq!(
        items.iter().map(|i| i.pin_id).collect::<Vec<_>>(),
        vec![keep]
    );
}

#[test]
fn a_purged_track_cascades_its_item_and_a_deleted_album_becomes_its_tracks() {
    let mut conn = db::open_in_memory().unwrap();
    let (a, b, c) = (track(&conn, "a"), track(&conn, "b"), track(&conn, "c"));
    let record = album(&conn, "album", &[c]);
    let pin = create_pin(&conn, "Car", "player", 1).unwrap().id;
    add_pin_tracks(&mut conn, pin, &[a, b], 1).unwrap();
    add_pin_albums(&mut conn, pin, &[record], 1).unwrap();

    conn.execute(
        "UPDATE tracks SET missing_at = 50 WHERE id = ?1",
        params![a],
    )
    .unwrap();
    db::remove_missing_tracks(&mut conn, &[a]).unwrap();
    assert_eq!(
        items(&conn, pin),
        vec![(Some(b), None, 2), (None, Some(record), 3)]
    );
    db::delete_album(&mut conn, record).unwrap();

    assert_eq!(
        items(&conn, pin),
        vec![(Some(b), None, 1), (Some(c), None, 2)]
    );
}

#[test]
fn a_deleted_album_dissolves_in_place_skipping_members_the_box_holds() {
    let mut conn = db::open_in_memory().unwrap();
    let (a, m1, m2, m3, z) = (
        track(&conn, "a"),
        track(&conn, "m1"),
        track(&conn, "m2"),
        track(&conn, "m3"),
        track(&conn, "z"),
    );
    let record = album(&conn, "album", &[m1, m2, m3]);
    let car = create_pin(&conn, "Car", "player", 1).unwrap().id;
    let gym = create_pin(&conn, "Gym", "player", 1).unwrap().id;
    // Car holds a gap left by a cascade, and already holds m2.
    let car_items = add_pin_tracks(&mut conn, car, &[a, z], 1).unwrap();
    add_pin_albums(&mut conn, car, &[record], 1).unwrap();
    add_pin_tracks(&mut conn, car, &[m2], 1).unwrap();
    conn.execute(
        "UPDATE home_pin_items SET position = position * 3 WHERE pin_id = ?1",
        params![car],
    )
    .unwrap();
    conn.execute(
        "DELETE FROM home_pin_items WHERE id = ?1",
        params![car_items[1]],
    )
    .unwrap();
    add_pin_albums(&mut conn, gym, &[record], 1).unwrap();
    let stamps = (updated_at(&conn, car), updated_at(&conn, gym));

    db::delete_album(&mut conn, record).unwrap();

    assert_eq!(
        items(&conn, car),
        vec![
            (Some(a), None, 1),
            (Some(m1), None, 2),
            (Some(m3), None, 3),
            (Some(m2), None, 4)
        ]
    );
    assert_eq!(
        items(&conn, gym),
        vec![
            (Some(m1), None, 1),
            (Some(m2), None, 2),
            (Some(m3), None, 3)
        ]
    );
    assert_eq!(
        (updated_at(&conn, car), updated_at(&conn, gym)),
        stamps,
        "a library change leaves the boxes' stamps"
    );
}

#[test]
fn the_same_album_twice_in_one_box_dissolves_once() {
    let mut conn = db::open_in_memory().unwrap();
    let (m1, m2) = (track(&conn, "m1"), track(&conn, "m2"));
    let record = album(&conn, "album", &[m1, m2]);
    let pin = create_pin(&conn, "Car", "player", 1).unwrap().id;
    // A merge can point two items at one album.
    for position in [1, 2] {
        conn.execute(
            "INSERT INTO home_pin_items (pin_id, album_id, position) VALUES (?1, ?2, ?3)",
            params![pin, record, position],
        )
        .unwrap();
    }

    db::delete_album(&mut conn, record).unwrap();

    assert_eq!(
        items(&conn, pin),
        vec![(Some(m1), None, 1), (Some(m2), None, 2)]
    );
}

#[test]
fn undo_after_a_cascade_gap_puts_the_item_back_in_place() {
    let mut conn = db::open_in_memory().unwrap();
    let ids: Vec<i64> = ["a", "b", "c", "d"]
        .iter()
        .map(|n| track(&conn, n))
        .collect();
    let pin = create_pin(&conn, "Car", "player", 1).unwrap().id;
    add_pin_tracks(&mut conn, pin, &ids, 1).unwrap();
    conn.execute("DELETE FROM tracks WHERE id = ?1", params![ids[1]])
        .unwrap();
    let c = item_rows(&conn, pin)[1].id;

    let removed = remove_pin_items(&mut conn, &[c], 2).unwrap();
    restore_pin_items(&mut conn, &removed, 3).unwrap();

    let order: Vec<Option<i64>> = items(&conn, pin).iter().map(|i| i.0).collect();
    assert_eq!(order, vec![Some(ids[0]), Some(ids[2]), Some(ids[3])]);
}

#[test]
fn a_deleted_top_item_id_is_never_reused() {
    let mut conn = db::open_in_memory().unwrap();
    let (a, b) = (track(&conn, "a"), track(&conn, "b"));
    let pin = create_pin(&conn, "Car", "player", 1).unwrap().id;
    let top = add_pin_tracks(&mut conn, pin, &[a], 1).unwrap()[0];
    remove_pin_items(&mut conn, &[top], 2).unwrap();
    let next = add_pin_tracks(&mut conn, pin, &[b], 3).unwrap()[0];
    assert!(next > top, "{next} reuses {top}");
}
