/*
 * Restoring a point: the library's organization is replaced by the point's, never merged, in the tables
 * the point holds; a table its format predates, such as ratings in a format-1 point, is left as it is,
 * save the album twin dismissals, which cascade away with the albums they name. Pinned boxes the point
 * predates keep their album items across that cascade, and album notes it predates stay on the albums
 * it brings back. The point is read and checked whole into memory
 * first, with no library lock needed, and every apply rebuilds its plan inside its own write
 * transaction rather than trusting an earlier dry run. Before the write, a point of the library as it
 * is goes into the restore ring; that point is the undo, and when it cannot be saved nothing is
 * written. The point being restored is in memory by then, so the ring's prune may remove it.
 */

// -- Library Imports --
use std::collections::{HashMap, HashSet};
use std::path::Path;

use rusqlite::types::Value;
use rusqlite::{params_from_iter, Connection, Transaction, TransactionBehavior};

// -- Local Imports --
use super::collapse::{rebuild, Rebuilt};
use super::format::{DataTable, Reason};
use super::load::{column_index, int, load, PointData};
use super::matching::{match_tracks, LiveRoot, LiveTrack};
use super::take::{take, PointError, Taken};
use crate::db::home_pins::dissolve_album_items_into;
use crate::db::playlist_albums::album_members;
use crate::db::{folder_moves, root_moves};
use crate::dto::RestoreSummary;

/// Why a restore did not happen. Every variant leaves the library as it was.
#[derive(Debug)]
pub enum RestoreError {
    /// Written by a later format.
    Newer { format: i64 },
    /// The file is missing, cut short, or does not open as a point.
    Unreadable(String),
    /// The file opens, but its rows disagree with its own record.
    Integrity(String),
    /// The point of the library as it is could not be saved.
    BeforePoint(String),
    Failed(String),
}

impl RestoreError {
    /// The refusal's name in boot.log; None for a failure.
    pub fn refusal(&self) -> Option<&'static str> {
        match self {
            RestoreError::Newer { .. } => Some("newer"),
            RestoreError::Unreadable(_) => Some("unreadable"),
            RestoreError::Integrity(_) => Some("integrity"),
            RestoreError::BeforePoint(_) => Some("before_point"),
            RestoreError::Failed(_) => None,
        }
    }
}

impl std::fmt::Display for RestoreError {
    fn fmt(&self, f: &mut std::fmt::Formatter<'_>) -> std::fmt::Result {
        match self {
            RestoreError::Newer { format } => {
                write!(f, "the restore point was written by a newer version (format {format})")
            }
            RestoreError::Unreadable(e)
            | RestoreError::Integrity(e)
            | RestoreError::BeforePoint(e)
            | RestoreError::Failed(e) => write!(f, "{e}"),
        }
    }
}

impl From<rusqlite::Error> for RestoreError {
    fn from(e: rusqlite::Error) -> Self {
        RestoreError::Failed(e.to_string())
    }
}

/// A written restore.
#[derive(Debug)]
pub struct Applied {
    pub summary: RestoreSummary,
    /// The point saved just before the write; None when the library held nothing to save.
    pub before: Option<Taken>,
}

/// A point read and checked into memory, ready to plan or apply. Reading needs no library lock, and
/// the file may go once this is loaded.
pub struct LoadedPoint {
    data: PointData,
    file: Option<String>,
}

impl LoadedPoint {
    /// True when the point holds ratings, so restoring it replaces them; a format-1 point leaves them.
    pub fn holds_ratings(&self) -> bool {
        self.data.held("track_ratings").is_some()
    }
}

/// Reads and checks the point at `point`. Refused when it is newer, unreadable or inconsistent.
pub fn load_point(point: &Path) -> Result<LoadedPoint, RestoreError> {
    Ok(LoadedPoint {
        data: load(point)?,
        file: point.file_name().and_then(|n| n.to_str()).map(str::to_string),
    })
}

/// What restoring `point` would do to the library on `conn`. Writes nothing.
pub fn plan_restore(conn: &Connection, point: &LoadedPoint) -> Result<RestoreSummary, RestoreError> {
    let tx = Transaction::new_unchecked(conn, TransactionBehavior::Deferred)?;
    let summary = plan(&tx, &point.data)?.summary;
    tx.rollback()?;
    Ok(summary)
}

/// Replaces the organization on `conn` with `point`. A point of the library as it is is saved into
/// `dir` first, and `saved` hears how that went before anything is written; when it fails, the
/// restore is refused. `conn` must have no open transaction.
pub fn apply_restore(
    conn: &mut Connection,
    point: &LoadedPoint,
    dir: &Path,
    now_ms: i64,
    saved: impl FnOnce(&Result<Option<Taken>, PointError>),
) -> Result<Applied, RestoreError> {
    let taken = take(conn, dir, Reason::Restore, point.file.as_deref(), now_ms);
    saved(&taken);
    let before = taken.map_err(|e| RestoreError::BeforePoint(e.error))?;

    let tx = conn.transaction_with_behavior(TransactionBehavior::Immediate)?;
    let Rebuilt { tables, summary } = plan(&tx, &point.data)?;
    write(&tx, &tables)?;
    check_foreign_keys(&tx, &tables)?;
    tx.commit()?;
    Ok(Applied { summary, before })
}

// Matches the point against the library and rebuilds its rows.
fn plan(conn: &Connection, data: &PointData) -> rusqlite::Result<Rebuilt> {
    let live_roots: Vec<LiveRoot> = conn
        .prepare("SELECT id, path FROM roots")?
        .query_map([], |r| {
            Ok(LiveRoot {
                id: r.get(0)?,
                path: r.get(1)?,
            })
        })?
        .collect::<rusqlite::Result<_>>()?;
    let live_tracks: Vec<LiveTrack> = conn
        .prepare("SELECT id, root_id, source_path FROM tracks")?
        .query_map([], |r| {
            Ok(LiveTrack {
                id: r.get(0)?,
                root_id: r.get(1)?,
                key: r.get(2)?,
            })
        })?
        .collect::<rusqlite::Result<_>>()?;
    let live_covers: HashMap<String, i64> = conn
        .prepare("SELECT content_hash, id FROM covers")?
        .query_map([], |r| Ok((r.get(0)?, r.get(1)?)))?
        .collect::<rusqlite::Result<_>>()?;
    let moves = root_moves(conn)?;
    let located = folder_moves(conn)?;

    let map = match_tracks(&data.roots, &data.tracks, &live_roots, &live_tracks, &moves, &located);
    let mut rebuilt = rebuild(data, &map, &live_covers);

    // Tracks the point holds nothing for lose their per-track rows to the replace.
    let mut carrying_sql = String::from(
        "SELECT track_id FROM track_edits UNION SELECT track_id FROM track_genres
         UNION SELECT track_id FROM track_covers UNION SELECT track_id FROM track_visualizers",
    );
    if data.held("track_ratings").is_some() {
        carrying_sql.push_str(" UNION SELECT track_id FROM track_ratings");
    }
    let carrying: HashSet<i64> = conn
        .prepare(&carrying_sql)?
        .query_map([], |r| r.get(0))?
        .collect::<rusqlite::Result<_>>()?;
    let restored: HashSet<i64> = map.matched.values().copied().collect();
    rebuilt.summary.cleared_tracks = carrying.difference(&restored).count() as i64;
    if data.held("home_pin_items").is_none() {
        let (dissolved, dropped) = pinned_album_fates(conn, &rebuilt.tables)?;
        rebuilt.summary.dissolved_pin_items = dissolved;
        rebuilt.summary.dropped_pin_items = dropped;
    }
    if data.held("album_notes").is_none() {
        let live: i64 = conn.query_row("SELECT COUNT(*) FROM album_notes", [], |r| r.get(0))?;
        rebuilt.summary.dropped_notes = live - held_notes(conn, &rebuilt.tables)?.len() as i64;
    }
    Ok(rebuilt)
}

// Empties the captured tables, dependents first, then inserts the rebuilt rows parents first. A point
// that predates the album twin dismissals leaves them out, so the albums delete cascades them away. One
// that predates the pinned boxes or the album notes leaves them too, but puts their album items and the
// notes of the albums it brings back in after the albums.
fn write(conn: &Connection, tables: &[(&DataTable, Vec<Vec<Value>>)]) -> rusqlite::Result<()> {
    let holds = |name: &str| tables.iter().any(|(t, _)| t.name == name);
    let pinned = if holds("home_pin_items") {
        Vec::new()
    } else {
        hold_pinned_albums(conn, tables)?
    };
    let notes = if holds("album_notes") {
        Vec::new()
    } else {
        held_notes(conn, tables)?
    };
    for (table, _) in tables.iter().rev() {
        conn.execute(&format!("DELETE FROM {}", table.name), [])?;
    }
    for (table, rows) in tables {
        let marks: Vec<String> = (1..=table.columns.len()).map(|i| format!("?{i}")).collect();
        let mut insert = conn.prepare(&format!(
            "INSERT INTO {} ({}) VALUES ({})",
            table.name,
            table.columns.join(", "),
            marks.join(", ")
        ))?;
        for row in rows {
            insert.execute(params_from_iter(row))?;
        }
    }
    let mut insert = conn.prepare(
        "INSERT INTO home_pin_items (id, pin_id, album_id, position) VALUES (?1, ?2, ?3, ?4)",
    )?;
    for item in pinned {
        insert.execute(item)?;
    }
    let mut insert =
        conn.prepare("INSERT INTO album_notes (album_id, body, updated_at) VALUES (?1, ?2, ?3)")?;
    for note in notes {
        insert.execute(note)?;
    }
    Ok(())
}

// The live album notes, as (album id, body, stamp), of the albums the restore brings back, read before
// the albums delete cascades them away.
fn held_notes(
    conn: &Connection,
    tables: &[(&DataTable, Vec<Vec<Value>>)],
) -> rusqlite::Result<Vec<(i64, String, i64)>> {
    let restored = restored_albums(tables);
    let notes: Vec<(i64, String, i64, Value)> = conn
        .prepare(
            "SELECT n.album_id, n.body, n.updated_at, a.created_at
             FROM album_notes n JOIN albums a ON a.id = n.album_id ORDER BY n.album_id",
        )?
        .query_map([], |r| Ok((r.get(0)?, r.get(1)?, r.get(2)?, r.get(3)?)))?
        .collect::<rusqlite::Result<_>>()?;
    Ok(notes
        .into_iter()
        .filter(|(album, _, _, created_at)| restored.get(album) == Some(&created_at))
        .map(|(album, body, at, _)| (album, body, at))
        .collect())
}

// The albums the restore writes, by id, with their creation time. Album ids are reused, so a live album
// counts as brought back only when the point holds its id with the same creation time.
fn restored_albums<'a>(tables: &'a [(&DataTable, Vec<Vec<Value>>)]) -> HashMap<i64, &'a Value> {
    let (albums, rows) = tables
        .iter()
        .find(|(t, _)| t.name == "albums")
        .expect("every point holds albums");
    let (id, created) = (column_index(albums, "id"), column_index(albums, "created_at"));
    rows.iter()
        .filter_map(|r| int(&r[id]).map(|a| (a, &r[created])))
        .collect()
}

// The live pinned album items as [id, pin id, album id, position], read before the albums delete
// cascades them away so the write can put them back. An item whose album the restore does not bring
// back first becomes that album's tracks at its place, as an album delete does; an album with no
// member leaves nothing.
fn hold_pinned_albums(
    conn: &Connection,
    tables: &[(&DataTable, Vec<Vec<Value>>)],
) -> rusqlite::Result<Vec<[i64; 4]>> {
    for (album, members) in unheld_pinned_albums(conn, tables)? {
        dissolve_album_items_into(conn, album, &members)?;
    }
    conn.prepare(
        "SELECT id, pin_id, album_id, position FROM home_pin_items WHERE album_id IS NOT NULL
         ORDER BY id",
    )?
    .query_map([], |r| Ok([r.get(0)?, r.get(1)?, r.get(2)?, r.get(3)?]))?
    .collect()
}

// The live pinned albums the restore does not bring back, with their members now.
fn unheld_pinned_albums(
    conn: &Connection,
    tables: &[(&DataTable, Vec<Vec<Value>>)],
) -> rusqlite::Result<Vec<(i64, Vec<i64>)>> {
    let restored = restored_albums(tables);
    let pinned: Vec<(i64, Value)> = conn
        .prepare(
            "SELECT DISTINCT a.id, a.created_at FROM home_pin_items i JOIN albums a ON a.id = i.album_id
             ORDER BY 1",
        )?
        .query_map([], |r| Ok((r.get(0)?, r.get(1)?)))?
        .collect::<rusqlite::Result<_>>()?;
    pinned
        .into_iter()
        .filter(|(album, created_at)| restored.get(album) != Some(&created_at))
        .map(|(album, _)| Ok((album, album_members(conn, album)?)))
        .collect()
}

// What an older point's restore does to the live pinned album items: how many become their album's
// tracks, and how many go with an album that has no member.
fn pinned_album_fates(
    conn: &Connection,
    tables: &[(&DataTable, Vec<Vec<Value>>)],
) -> rusqlite::Result<(i64, i64)> {
    let (mut dissolved, mut dropped) = (0, 0);
    for (album, members) in unheld_pinned_albums(conn, tables)? {
        let items: i64 = conn.query_row(
            "SELECT COUNT(*) FROM home_pin_items WHERE album_id = ?1",
            [album],
            |r| r.get(0),
        )?;
        if members.is_empty() {
            dropped += items;
        } else {
            dissolved += items;
        }
    }
    Ok((dissolved, dropped))
}

fn check_foreign_keys(
    conn: &Connection,
    tables: &[(&DataTable, Vec<Vec<Value>>)],
) -> Result<(), RestoreError> {
    for (table, _) in tables {
        let mut stmt = conn.prepare(&format!("PRAGMA foreign_key_check({})", table.name))?;
        if stmt.query([])?.next()?.is_some() {
            return Err(RestoreError::Failed(format!(
                "a restored {} row names a missing row",
                table.name
            )));
        }
    }
    Ok(())
}
