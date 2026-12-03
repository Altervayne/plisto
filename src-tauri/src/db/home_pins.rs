/*
 * Pinned Home boxes: `home_pins` rows and their ordered track and album items. A box holds each item
 * once, so every add and copy skips what the box already has, and an id naming no box, track or album
 * is skipped. A single is held as a track item of its one member. Every write leaves the box's
 * positions 1..K in (position, id) order and bumps its `updated_at`. These writes are not on the
 * organize undo stack: an add returns the new item ids and a removal the rows it took, which is all an
 * undo needs.
 */

// -- Library Imports --
use std::collections::{BTreeMap, HashSet};

use rusqlite::{ffi, params, Connection, OptionalExtension};

// -- Local Imports --
use super::playlist_albums::album_members;
use super::{album_kind, ALBUM_KIND, SINGLE_KIND};

// -- Type Imports --
use crate::dto::{PinCopyResult, PinItemRow, PinRow};

/// The longest label a box keeps, in characters.
const LABEL_MAX_CHARS: usize = 40;

const MODES: [&str; 3] = ["player", "organizer", "both"];

/// What an item points at, after a single has been resolved to its member.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Hash)]
enum Item {
    Track(i64),
    Album(i64),
}

/// Every box in id order, and every item in (box, position, id) order.
pub fn list_pins(conn: &Connection) -> rusqlite::Result<(Vec<PinRow>, Vec<PinItemRow>)> {
    let pins = conn
        .prepare("SELECT id, label, mode, created_at, updated_at FROM home_pins ORDER BY id")?
        .query_map([], pin_from_sql)?
        .collect::<rusqlite::Result<Vec<_>>>()?;
    let items = conn
        .prepare(
            "SELECT id, pin_id, track_id, album_id, position FROM home_pin_items
             ORDER BY pin_id, position, id",
        )?
        .query_map([], item_from_sql)?
        .collect::<rusqlite::Result<Vec<_>>>()?;
    Ok((pins, items))
}

/// Creates an empty box and returns its row. Refuses an empty label or an unknown mode.
pub fn create_pin(
    conn: &Connection,
    label: &str,
    mode: &str,
    now: i64,
) -> rusqlite::Result<PinRow> {
    let id = insert_pin(conn, label, mode, now)?;
    get_pin(conn, id)?.ok_or(rusqlite::Error::QueryReturnedNoRows)
}

/// Creates a box holding a playlist's entries in playlist order, in one transaction: track slots
/// become track items, album entries album items, and a repeat is skipped. Refuses a playlist with no
/// entries or no row.
pub fn create_pin_from_playlist(
    conn: &mut Connection,
    label: &str,
    mode: &str,
    playlist_id: i64,
    now: i64,
) -> rusqlite::Result<PinRow> {
    let tx = conn.transaction()?;
    let entries = playlist_items(&tx, playlist_id)?;
    if entries.is_empty() {
        return Err(refused("the playlist has nothing to copy"));
    }
    let id = insert_pin(&tx, label, mode, now)?;
    add_items(&tx, id, &entries)?;
    let row = get_pin(&tx, id)?.ok_or(rusqlite::Error::QueryReturnedNoRows)?;
    tx.commit()?;
    Ok(row)
}

/// Renames a box and bumps its `updated_at`. Refuses an empty label; an unknown id matches nothing.
pub fn rename_pin(conn: &Connection, pin_id: i64, label: &str, now: i64) -> rusqlite::Result<()> {
    let label = checked_label(label)?;
    conn.execute(
        "UPDATE home_pins SET label = ?1, updated_at = ?2 WHERE id = ?3",
        params![label, now, pin_id],
    )?;
    Ok(())
}

/// Deletes a box. Its items cascade away.
pub fn delete_pin(conn: &Connection, pin_id: i64) -> rusqlite::Result<()> {
    conn.execute("DELETE FROM home_pins WHERE id = ?1", params![pin_id])?;
    Ok(())
}

/// Appends tracks to a box in the given order and returns the new item ids.
pub fn add_pin_tracks(
    conn: &mut Connection,
    pin_id: i64,
    track_ids: &[i64],
    now: i64,
) -> rusqlite::Result<Vec<i64>> {
    let items: Vec<Item> = track_ids.iter().map(|&id| Item::Track(id)).collect();
    add_and_touch(conn, pin_id, &items, now).map(|(added, _)| added)
}

/// Appends albums to a box in the given order and returns the new item ids. A single lands as a track
/// item of its member.
pub fn add_pin_albums(
    conn: &mut Connection,
    pin_id: i64,
    album_ids: &[i64],
    now: i64,
) -> rusqlite::Result<Vec<i64>> {
    let items: Vec<Item> = album_ids.iter().map(|&id| Item::Album(id)).collect();
    add_and_touch(conn, pin_id, &items, now).map(|(added, _)| added)
}

/// Appends a playlist's entries to a box in playlist order. `skipped` counts the entries the box
/// already held, repeats within the playlist included.
pub fn add_playlist_to_pin(
    conn: &mut Connection,
    pin_id: i64,
    playlist_id: i64,
    now: i64,
) -> rusqlite::Result<PinCopyResult> {
    let entries = playlist_items(conn, playlist_id)?;
    let (added, skipped) = add_and_touch(conn, pin_id, &entries, now)?;
    Ok(PinCopyResult { added, skipped })
}

/// Removes items by id, in one transaction, and returns the rows as they stood before, positions
/// included, for `restore_pin_items`.
pub fn remove_pin_items(
    conn: &mut Connection,
    item_ids: &[i64],
    now: i64,
) -> rusqlite::Result<Vec<PinItemRow>> {
    let tx = conn.transaction()?;
    // A cascade can leave gaps in a box's positions. Closing them first makes each returned position
    // the item's rank, which is what the restore puts it back at.
    let mut pins: HashSet<i64> = HashSet::new();
    for &id in item_ids {
        let pin_id: Option<i64> = tx
            .query_row(
                "SELECT pin_id FROM home_pin_items WHERE id = ?1",
                params![id],
                |r| r.get(0),
            )
            .optional()?;
        pins.extend(pin_id);
    }
    for &pin_id in &pins {
        renumber(&tx, pin_id)?;
    }
    let mut removed: Vec<PinItemRow> = Vec::new();
    for &id in item_ids {
        if removed.iter().any(|r| r.id == id) {
            continue;
        }
        let row = tx
            .query_row(
                "SELECT id, pin_id, track_id, album_id, position FROM home_pin_items WHERE id = ?1",
                params![id],
                item_from_sql,
            )
            .optional()?;
        if let Some(row) = row {
            removed.push(row);
        }
    }
    for row in &removed {
        tx.execute("DELETE FROM home_pin_items WHERE id = ?1", params![row.id])?;
    }
    for pin_id in pins {
        renumber(&tx, pin_id)?;
        touch(&tx, pin_id, now)?;
    }
    tx.commit()?;
    Ok(removed)
}

/// Puts removed rows back at their positions, under their ids when still free, in one transaction. A
/// row whose box, track or album is gone, or whose target the box holds again, is skipped.
pub fn restore_pin_items(
    conn: &mut Connection,
    rows: &[PinItemRow],
    now: i64,
) -> rusqlite::Result<()> {
    let tx = conn.transaction()?;
    let mut by_pin: BTreeMap<i64, Vec<&PinItemRow>> = BTreeMap::new();
    for row in rows {
        by_pin.entry(row.pin_id).or_default().push(row);
    }
    for (pin_id, mut back) in by_pin {
        if !pin_exists(&tx, pin_id)? {
            continue;
        }
        back.sort_by_key(|r| (r.position, r.id));
        let held = held_items(&tx, pin_id)?;
        let current = ordered_ids(&tx, pin_id)?;
        let mut placed: Vec<(i64, Option<i64>)> = Vec::with_capacity(back.len());
        for row in back {
            let item = match (row.track_id, row.album_id) {
                (Some(track_id), None) => Some(Item::Track(track_id)),
                (None, Some(album_id)) => Some(Item::Album(album_id)),
                _ => None,
            };
            let Some(item) = item else {
                placed.push((row.position, None));
                continue;
            };
            if held.contains(&item) || !target_exists(&tx, item)? {
                placed.push((row.position, None));
                continue;
            }
            let free = tx
                .query_row(
                    "SELECT 1 FROM home_pin_items WHERE id = ?1",
                    params![row.id],
                    |_| Ok(()),
                )
                .optional()?
                .is_none();
            tx.execute(
                "INSERT INTO home_pin_items (id, pin_id, track_id, album_id, position)
                 VALUES (?1, ?2, ?3, ?4, 0)",
                params![free.then_some(row.id), pin_id, row.track_id, row.album_id],
            )?;
            placed.push((row.position, Some(tx.last_insert_rowid())));
        }
        write_order(&tx, &merge_back(&current, &placed))?;
        touch(&tx, pin_id, now)?;
    }
    tx.commit()
}

/// Rewrites a box's order to `item_ids`. Ids not in the box are skipped, and items the list leaves out
/// follow it in their current order.
pub fn reorder_pin(
    conn: &mut Connection,
    pin_id: i64,
    item_ids: &[i64],
    now: i64,
) -> rusqlite::Result<()> {
    let tx = conn.transaction()?;
    if !pin_exists(&tx, pin_id)? {
        return Ok(());
    }
    let current = ordered_ids(&tx, pin_id)?;
    let mut order: Vec<i64> = Vec::with_capacity(current.len());
    for id in item_ids.iter().chain(&current) {
        if current.contains(id) && !order.contains(id) {
            order.push(*id);
        }
    }
    write_order(&tx, &order)?;
    touch(&tx, pin_id, now)?;
    tx.commit()
}

/// Replaces every item of `album_id` by track items of `track_ids`, in that order and at the item's
/// place, skipping a track its box already holds, and renumbers the box. Returns how many items were
/// dissolved. Never bumps `updated_at`: a dissolve follows a library change, not an edit of the box.
pub(super) fn dissolve_album_items_into(
    conn: &Connection,
    album_id: i64,
    track_ids: &[i64],
) -> rusqlite::Result<usize> {
    let mut dissolved = 0;
    // One item at a time: a merge can leave the same album twice in one box.
    while let Some((item_id, pin_id)) = conn
        .query_row(
            "SELECT id, pin_id FROM home_pin_items WHERE album_id = ?1 ORDER BY id LIMIT 1",
            params![album_id],
            |r| Ok((r.get::<_, i64>(0)?, r.get::<_, i64>(1)?)),
        )
        .optional()?
    {
        let mut held = held_items(conn, pin_id)?;
        let order = ordered_ids(conn, pin_id)?;
        let mut inserted = Vec::with_capacity(track_ids.len());
        for &track_id in track_ids {
            if !held.insert(Item::Track(track_id)) {
                continue;
            }
            conn.execute(
                "INSERT INTO home_pin_items (pin_id, track_id, position) VALUES (?1, ?2, 0)",
                params![pin_id, track_id],
            )?;
            inserted.push(conn.last_insert_rowid());
        }
        conn.execute("DELETE FROM home_pin_items WHERE id = ?1", params![item_id])?;
        let placed: Vec<i64> = order
            .iter()
            .flat_map(|&id| {
                if id == item_id {
                    inserted.clone()
                } else {
                    vec![id]
                }
            })
            .collect();
        write_order(conn, &placed)?;
        dissolved += 1;
    }
    Ok(dissolved)
}

/// A label trimmed and cut to `LABEL_MAX_CHARS` characters, or None when nothing is left.
fn pin_label(raw: &str) -> Option<String> {
    let cut: String = raw.trim().chars().take(LABEL_MAX_CHARS).collect();
    let label = cut.trim_end();
    (!label.is_empty()).then(|| label.to_string())
}

fn checked_label(raw: &str) -> rusqlite::Result<String> {
    pin_label(raw).ok_or_else(|| refused("a pinned box needs a name"))
}

fn refused(detail: &str) -> rusqlite::Error {
    rusqlite::Error::SqliteFailure(
        ffi::Error::new(ffi::SQLITE_CONSTRAINT),
        Some(detail.to_string()),
    )
}

fn insert_pin(conn: &Connection, label: &str, mode: &str, now: i64) -> rusqlite::Result<i64> {
    let label = checked_label(label)?;
    if !MODES.contains(&mode) {
        return Err(refused("unknown pinned box mode"));
    }
    conn.execute(
        "INSERT INTO home_pins (label, mode, created_at, updated_at) VALUES (?1, ?2, ?3, ?3)",
        params![label, mode, now],
    )?;
    Ok(conn.last_insert_rowid())
}

fn get_pin(conn: &Connection, pin_id: i64) -> rusqlite::Result<Option<PinRow>> {
    conn.query_row(
        "SELECT id, label, mode, created_at, updated_at FROM home_pins WHERE id = ?1",
        params![pin_id],
        pin_from_sql,
    )
    .optional()
}

fn pin_exists(conn: &Connection, pin_id: i64) -> rusqlite::Result<bool> {
    Ok(get_pin(conn, pin_id)?.is_some())
}

// Adds `items` to the box and bumps it, in one transaction. An unknown box writes nothing.
fn add_and_touch(
    conn: &mut Connection,
    pin_id: i64,
    items: &[Item],
    now: i64,
) -> rusqlite::Result<(Vec<i64>, i64)> {
    let tx = conn.transaction()?;
    if !pin_exists(&tx, pin_id)? {
        return Ok((Vec::new(), 0));
    }
    let outcome = add_items(&tx, pin_id, items)?;
    touch(&tx, pin_id, now)?;
    tx.commit()?;
    Ok(outcome)
}

// Appends each item after the box's last position, skipping one the box holds or that names nothing.
// Returns the new item ids and how many were skipped.
fn add_items(conn: &Connection, pin_id: i64, items: &[Item]) -> rusqlite::Result<(Vec<i64>, i64)> {
    let mut held = held_items(conn, pin_id)?;
    let mut next: i64 = conn.query_row(
        "SELECT COALESCE(MAX(position), 0) FROM home_pin_items WHERE pin_id = ?1",
        params![pin_id],
        |r| r.get(0),
    )?;
    let mut added = Vec::new();
    let mut skipped = 0;
    for &item in items {
        let Some(item) = resolve(conn, item)? else {
            skipped += 1;
            continue;
        };
        if !held.insert(item) {
            skipped += 1;
            continue;
        }
        let (track_id, album_id) = match item {
            Item::Track(id) => (Some(id), None),
            Item::Album(id) => (None, Some(id)),
        };
        next += 1;
        conn.execute(
            "INSERT INTO home_pin_items (pin_id, track_id, album_id, position) VALUES (?1, ?2, ?3, ?4)",
            params![pin_id, track_id, album_id, next],
        )?;
        added.push(conn.last_insert_rowid());
    }
    renumber(conn, pin_id)?;
    Ok((added, skipped))
}

// The item a box stores for `item`: a track as itself, an album as itself, a single as its member.
// None when it names no row.
fn resolve(conn: &Connection, item: Item) -> rusqlite::Result<Option<Item>> {
    match item {
        Item::Track(_) => Ok(target_exists(conn, item)?.then_some(item)),
        Item::Album(album_id) => match album_kind(conn, album_id)?.as_deref() {
            Some(ALBUM_KIND) => Ok(Some(item)),
            Some(SINGLE_KIND) => Ok(album_members(conn, album_id)?
                .first()
                .map(|&t| Item::Track(t))),
            _ => Ok(None),
        },
    }
}

fn target_exists(conn: &Connection, item: Item) -> rusqlite::Result<bool> {
    let (sql, id) = match item {
        Item::Track(id) => ("SELECT 1 FROM tracks WHERE id = ?1", id),
        Item::Album(id) => ("SELECT 1 FROM albums WHERE id = ?1", id),
    };
    Ok(conn
        .query_row(sql, params![id], |_| Ok(()))
        .optional()?
        .is_some())
}

// A playlist's slots and album entries in playlist order.
fn playlist_items(conn: &Connection, playlist_id: i64) -> rusqlite::Result<Vec<Item>> {
    conn.prepare(
        "SELECT track_id, album_id FROM playlist_tracks WHERE playlist_id = ?1 ORDER BY position, id",
    )?
    .query_map(params![playlist_id], |r| {
        Ok(match r.get::<_, Option<i64>>(0)? {
            Some(track_id) => Item::Track(track_id),
            None => Item::Album(r.get(1)?),
        })
    })?
    .collect()
}

fn held_items(conn: &Connection, pin_id: i64) -> rusqlite::Result<HashSet<Item>> {
    conn.prepare("SELECT track_id, album_id FROM home_pin_items WHERE pin_id = ?1")?
        .query_map(params![pin_id], |r| {
            Ok(match r.get::<_, Option<i64>>(0)? {
                Some(track_id) => Item::Track(track_id),
                None => Item::Album(r.get(1)?),
            })
        })?
        .collect()
}

fn ordered_ids(conn: &Connection, pin_id: i64) -> rusqlite::Result<Vec<i64>> {
    conn.prepare("SELECT id FROM home_pin_items WHERE pin_id = ?1 ORDER BY position, id")?
        .query_map(params![pin_id], |r| r.get(0))?
        .collect()
}

// Interleaves restored items, as (former position, id) sorted by position, into the box's current
// order, so each lands back at the position it held. A skipped row (no id) still holds its slot, so
// the rows after it keep their places among the current items.
fn merge_back(current: &[i64], placed: &[(i64, Option<i64>)]) -> Vec<i64> {
    let mut order = Vec::with_capacity(current.len() + placed.len());
    let mut slot: i64 = 1;
    let mut rest = current.iter();
    let mut back = placed.iter().peekable();
    loop {
        if let Some(&&(position, id)) = back.peek() {
            if position <= slot {
                order.extend(id);
                back.next();
                slot += 1;
                continue;
            }
        }
        match rest.next() {
            Some(&id) => order.push(id),
            None => {
                order.extend(back.filter_map(|&(_, id)| id));
                return order;
            }
        }
        slot += 1;
    }
}

fn renumber(conn: &Connection, pin_id: i64) -> rusqlite::Result<()> {
    write_order(conn, &ordered_ids(conn, pin_id)?)
}

fn write_order(conn: &Connection, ids: &[i64]) -> rusqlite::Result<()> {
    let mut stmt = conn.prepare("UPDATE home_pin_items SET position = ?1 WHERE id = ?2")?;
    for (i, id) in ids.iter().enumerate() {
        stmt.execute(params![i as i64 + 1, id])?;
    }
    Ok(())
}

fn touch(conn: &Connection, pin_id: i64, now: i64) -> rusqlite::Result<()> {
    conn.execute(
        "UPDATE home_pins SET updated_at = ?1 WHERE id = ?2",
        params![now, pin_id],
    )?;
    Ok(())
}

fn pin_from_sql(r: &rusqlite::Row<'_>) -> rusqlite::Result<PinRow> {
    Ok(PinRow {
        id: r.get(0)?,
        label: r.get(1)?,
        mode: r.get(2)?,
        created_at: r.get(3)?,
        updated_at: r.get(4)?,
    })
}

fn item_from_sql(r: &rusqlite::Row<'_>) -> rusqlite::Result<PinItemRow> {
    Ok(PinItemRow {
        id: r.get(0)?,
        pin_id: r.get(1)?,
        track_id: r.get(2)?,
        album_id: r.get(3)?,
        position: r.get(4)?,
    })
}

#[cfg(test)]
mod tests;
