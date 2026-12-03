/*
 * The one place an album going away hands on what references it. Playlist album entries and pinned
 * album items both cascade on an album delete, so each becomes the album's tracks at its own place
 * before the album row goes, and a delete never loses them silently.
 */

// -- Library Imports --
use rusqlite::Connection;

// -- Local Imports --
use super::home_pins::dissolve_album_items_into;
use super::playlist_albums::{album_members, dissolve_entries_into};

/// Every album a playlist entry or a pinned album item references, with its members in album order as
/// they stand now. Read it before a change that can empty an album, while every member is in place.
pub(super) fn referenced_albums(conn: &Connection) -> rusqlite::Result<Vec<(i64, Vec<i64>)>> {
    let mut stmt = conn.prepare(
        "SELECT album_id FROM playlist_tracks WHERE album_id IS NOT NULL
         UNION
         SELECT album_id FROM home_pin_items WHERE album_id IS NOT NULL
         ORDER BY 1",
    )?;
    let album_ids = stmt
        .query_map([], |r| r.get::<_, i64>(0))?
        .collect::<rusqlite::Result<Vec<_>>>()?;
    album_ids
        .into_iter()
        .map(|id| Ok((id, album_members(conn, id)?)))
        .collect()
}

/// Turns every playlist entry and pinned item of `album_id` into `track_ids`, in that order: the
/// tracks its members live on as once the album is gone. The caller holds the transaction and deletes
/// the album after.
pub(super) fn dissolve_album_refs(
    conn: &Connection,
    album_id: i64,
    track_ids: &[i64],
) -> rusqlite::Result<()> {
    dissolve_entries_into(conn, album_id, track_ids)?;
    dissolve_album_items_into(conn, album_id, track_ids)?;
    Ok(())
}

#[cfg(test)]
mod tests;
