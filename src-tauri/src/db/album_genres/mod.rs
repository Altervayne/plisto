/*
 * The writes behind an album's tick view: one save of a genre list per changed track, and the replay of
 * its receipt for undo and redo. Each runs in one transaction and writes nothing when the library no
 * longer matches what it was built from.
 */

// -- Library Imports --
use std::collections::HashMap;

use rusqlite::{params, Connection, OptionalExtension};

// -- Local Imports --
use super::{get_or_create_genre, write_track_genres, WriteError};
use crate::dto::{NewGenre, TrackGenreChange, TrackGenreList};

#[cfg(test)]
mod tests;

fn exists(conn: &Connection, sql: &str, args: impl rusqlite::Params) -> rusqlite::Result<bool> {
    Ok(conn.query_row(sql, args, |_| Ok(())).optional()?.is_some())
}

fn current_genres(conn: &Connection, track_id: i64) -> rusqlite::Result<Vec<i64>> {
    let mut stmt =
        conn.prepare("SELECT genre_id FROM track_genres WHERE track_id = ?1 ORDER BY position")?;
    let ids = stmt.query_map(params![track_id], |r| r.get(0))?.collect();
    ids
}

fn genre_exists(conn: &Connection, id: i64) -> rusqlite::Result<bool> {
    exists(conn, "SELECT 1 FROM genres WHERE id = ?1", params![id])
}

/// Writes the wanted genres of each listed member of the album. A negative id names an entry of
/// `new_genres`, created here only when a track asks for it. A genre a track keeps holds its place and
/// an added one goes last. Returns the tracks that changed, each with its list before and after.
pub fn save_album_genres(
    conn: &Connection,
    album_id: i64,
    tracks: &[TrackGenreList],
    new_genres: &[NewGenre],
    now: i64,
) -> Result<Vec<TrackGenreChange>, WriteError> {
    let tx = conn.unchecked_transaction()?;
    let mut created: HashMap<i64, i64> = HashMap::new();
    let mut changes = Vec::new();

    for track in tracks {
        let member = exists(
            &tx,
            "SELECT 1 FROM album_tracks WHERE album_id = ?1 AND track_id = ?2",
            params![album_id, track.track_id],
        )?;
        if !member {
            return Err(WriteError::StaleProposal);
        }

        let mut wanted: Vec<i64> = Vec::new();
        for &asked in &track.genre_ids {
            let id = if asked >= 0 {
                if !genre_exists(&tx, asked)? {
                    return Err(WriteError::StaleProposal);
                }
                asked
            } else if let Some(&id) = created.get(&asked) {
                id
            } else {
                let new = new_genres
                    .iter()
                    .find(|g| g.key == asked)
                    .ok_or(WriteError::StaleProposal)?;
                let name = new.name.trim();
                if name.is_empty() {
                    return Err(WriteError::BlankGenre);
                }
                let id = get_or_create_genre(&tx, name, now)?;
                created.insert(asked, id);
                id
            };
            if !wanted.contains(&id) {
                wanted.push(id);
            }
        }

        let before = current_genres(&tx, track.track_id)?;
        let kept = before.iter().filter(|id| wanted.contains(id));
        let added = wanted.iter().filter(|id| !before.contains(id));
        let after: Vec<i64> = kept.chain(added).copied().collect();
        if after != before {
            write_track_genres(&tx, track.track_id, &after)?;
            changes.push(TrackGenreChange { track_id: track.track_id, before, after });
        }
    }

    tx.commit()?;
    Ok(changes)
}

/// Puts one side of a save back: `after` when `redo`, else `before`. Every track must still hold exactly
/// the other side and every genre written must still exist, or nothing is written.
pub fn replay_album_genres(
    conn: &Connection,
    changes: &[TrackGenreChange],
    redo: bool,
) -> Result<(), WriteError> {
    let tx = conn.unchecked_transaction()?;
    for change in changes {
        let (held, write) = if redo {
            (&change.before, &change.after)
        } else {
            (&change.after, &change.before)
        };
        let present = exists(&tx, "SELECT 1 FROM tracks WHERE id = ?1", params![change.track_id])?;
        if !present || current_genres(&tx, change.track_id)? != *held {
            return Err(WriteError::StaleProposal);
        }
        for &id in write {
            if !genre_exists(&tx, id)? {
                return Err(WriteError::StaleProposal);
            }
        }
        write_track_genres(&tx, change.track_id, write)?;
    }
    tx.commit()?;
    Ok(())
}
