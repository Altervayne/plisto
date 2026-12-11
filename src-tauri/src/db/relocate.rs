/*
 * The relocate writer: points a root at the folder its files now live in, or folds a root that was
 * added at the new location back into the original one. Every user attachment hangs off a track id,
 * so a move is a path rewrite that keeps every id. Every track passes the root-prefix check before
 * the first write, and any failure rolls the whole transaction back. New keys are built in Rust with
 * normalize_path_key, so they equal what the next walk of the new folder produces.
 */

// -- Library Imports --
use std::collections::{BTreeMap, HashMap, HashSet};
use std::path::{Path, PathBuf};

use rusqlite::{params, Connection, OptionalExtension};
use serde::{Deserialize, Serialize};

// -- Local Imports --
use super::album_refs::{dissolve_album_refs, referenced_albums};
use super::cover_bindings::move_folder_kept_art;
use super::duplicates::member_count;
use super::file_writes::{has_journal_under, repoint_undo_rows};
use super::folder_moves::reid_folder_moves;
use super::relocate_fold::{fold_pairs, set_scan_values};
use super::{
    all_folder_cover_paths, delete_emptied_albums, get_setting, membership_album, set_setting,
};
use crate::normalize::normalize_path_key;
use crate::paths::relative_under;

// The settings key holding every moved root's earlier paths, as JSON.
const ROOT_MOVES: &str = "root_moves";
const MAX_EARLIER: usize = 4;
const MAX_ABSORBED: usize = 64;

/// Why a relocate was refused. Nothing is written in any case.
#[derive(Debug)]
pub enum RelocateError {
    Sql(rusqlite::Error),
    RootGone,
    // A track's stored path is not under its root's path, so its new path cannot be derived.
    OutOfPrefix { track_id: i64 },
    // A track still points at the absorbed root once its rows were carried over.
    AbsorbNotEmpty,
    SameRoot,
    // A root involved still has a write to a music file in flight.
    PendingWrites,
}

impl std::fmt::Display for RelocateError {
    fn fmt(&self, f: &mut std::fmt::Formatter<'_>) -> std::fmt::Result {
        match self {
            RelocateError::Sql(e) => write!(f, "{e}"),
            RelocateError::RootGone => write!(f, "the folder is no longer in the library"),
            RelocateError::OutOfPrefix { track_id } => {
                write!(f, "track {track_id} is stored outside its folder")
            }
            RelocateError::AbsorbNotEmpty => {
                write!(f, "tracks still point at the folder being merged")
            }
            RelocateError::SameRoot => write!(f, "a folder cannot merge into itself"),
            RelocateError::PendingWrites => write!(f, "unfinished writes"),
        }
    }
}

impl From<rusqlite::Error> for RelocateError {
    fn from(e: rusqlite::Error) -> Self {
        RelocateError::Sql(e)
    }
}

/// One track of a root as a relocate reads it: its folded key, real-case path (None on a legacy row),
/// size, and whether its file is flagged gone.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct RootTrackPath {
    pub id: i64,
    pub source_path: String,
    pub display_path: Option<String>,
    pub size_bytes: i64,
    pub missing: bool,
}

/// How a merge pairs two roots' tracks: `pairs` as (kept, absorbed) ids, the tracks found on one side
/// only, and how many albums the merge empties.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct MergePlan {
    pub pairs: Vec<(i64, i64)>,
    pub absorb_only: Vec<i64>,
    pub keep_only: Vec<i64>,
    pub albums_emptied: i64,
}

/// What a relocate wrote: tracks rewritten to the new folder, pairs folded together, absorbed-only
/// tracks carried onto the kept root, and albums deleted for having no member left.
#[derive(Debug, Clone, Copy, Default, PartialEq, Eq)]
pub struct RelocateReport {
    pub moved: i64,
    pub merged: i64,
    pub carried: i64,
    pub albums_emptied: i64,
}

/// A root's current path and the paths it held before, most recent first, plus the ids of the roots
/// merged into it, oldest first. A restore point that still names an absorbed id maps it to this root.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct RootMove {
    pub root_id: i64,
    pub path: String,
    pub earlier: Vec<String>,
    #[serde(default)]
    pub absorbed: Vec<i64>,
}

/// Every track of `root_id`, ordered by id. Read-only.
pub fn root_track_paths(conn: &Connection, root_id: i64) -> rusqlite::Result<Vec<RootTrackPath>> {
    let mut stmt = conn.prepare(
        "SELECT id, source_path, display_path, size_bytes, missing_at IS NOT NULL
         FROM tracks WHERE root_id = ?1 ORDER BY id",
    )?;
    let rows = stmt
        .query_map(params![root_id], |r| {
            Ok(RootTrackPath {
                id: r.get(0)?,
                source_path: r.get(1)?,
                display_path: r.get(2)?,
                size_bytes: r.get(3)?,
                missing: r.get(4)?,
            })
        })?
        .collect::<rusqlite::Result<Vec<_>>>()?;
    Ok(rows)
}

/// Points `root_id` at `new_path` in one transaction, keeping every track id: each track's key and
/// display path, the root row, its folder covers, its recorded earlier paths and its undo rows'
/// root path are rewritten. A case-only move leaves every key equal and changes display values only.
/// Refused while the root has a write in flight.
pub fn move_root(
    conn: &mut Connection,
    root_id: i64,
    new_path: &str,
) -> Result<RelocateReport, RelocateError> {
    let tx = conn.transaction()?;
    if has_journal_under(&tx, root_id, "")? {
        return Err(RelocateError::PendingWrites);
    }
    let (root, rows) = read_side(&tx, root_id)?;
    let new_root = Path::new(new_path);

    drop_location_issues(&tx, root_id)?;
    for row in &rows {
        rewrite_track(&tx, row, new_root)?;
    }
    tx.execute(
        "UPDATE roots SET path = ?1, root_key = ?2 WHERE id = ?3",
        params![new_path, normalize_path_key(new_path), root_id],
    )?;
    repoint_undo_rows(&tx, &[root_id], root_id, new_path)?;
    rebase_folder_covers(&tx, &root.key, new_root)?;
    record_move(&tx, root_id, &root.path, new_path, None)?;

    tx.commit()?;
    Ok(RelocateReport {
        moved: rows.len() as i64,
        ..RelocateReport::default()
    })
}

/// How folding `absorb_root` into `keep_root` would go. Tracks pair by equal folded path below their
/// roots. An absorbed track leaves its album when its kept twin is filed, and `albums_emptied`
/// counts the albums every member leaves. Read-only.
pub fn plan_merge(
    conn: &Connection,
    keep_root: i64,
    absorb_root: i64,
) -> Result<MergePlan, RelocateError> {
    let (_, keep) = read_side(conn, keep_root)?;
    let (_, absorb) = read_side(conn, absorb_root)?;
    Ok(plan_rows(conn, &keep, &absorb)?)
}

/// Folds `absorb_root` into `keep_root` in one transaction, after which the kept root lives at the
/// absorbed root's path. Each pair folds onto the kept track: its user data wins and the absorbed
/// track fills the gaps, plays, playlist slots and pinned items union onto it, and it takes the
/// absorbed track's scan columns. Absorbed-only tracks move to the kept root with their ids. Kept-only
/// tracks are rewritten to the new path. Albums left with no member are deleted and counted; a playlist
/// entry or pinned item of one becomes the kept tracks its members folded onto, in the album's order.
/// The absorbed root's recorded folder moves pass to the kept root, and so do both roots' undo rows
/// from music file writes. Refused while either root has a write in flight.
pub fn merge_root(
    conn: &mut Connection,
    keep_root: i64,
    absorb_root: i64,
    now: i64,
) -> Result<RelocateReport, RelocateError> {
    if keep_root == absorb_root {
        return Err(RelocateError::SameRoot);
    }
    let tx = conn.transaction()?;
    // The kept root changes place too, so a row in flight under either would point at the wrong file.
    if has_journal_under(&tx, keep_root, "")? || has_journal_under(&tx, absorb_root, "")? {
        return Err(RelocateError::PendingWrites);
    }
    let (keep, keep_rows) = read_side(&tx, keep_root)?;
    let (absorb, absorb_rows) = read_side(&tx, absorb_root)?;
    let plan = plan_rows(&tx, &keep_rows, &absorb_rows)?;
    // Read before the carry empties any album, while every member is still in its place.
    let referenced = referenced_albums(&tx)?;

    let scans = fold_pairs(&tx, &plan.pairs, now)?;

    // Re-stamp before the root row goes: deleting it cascades to every track still pointing at it.
    let carried = tx.execute(
        "UPDATE tracks SET root_id = ?1 WHERE root_id = ?2",
        params![keep.id, absorb.id],
    )? as i64;
    let left: i64 = tx.query_row(
        "SELECT COUNT(*) FROM tracks WHERE root_id = ?1",
        params![absorb.id],
        |r| r.get(0),
    )?;
    if left > 0 {
        return Err(RelocateError::AbsorbNotEmpty);
    }
    // Both roots change location, so their folder and stat findings go; the tracks' own rows follow them.
    drop_location_issues(&tx, keep.id)?;
    drop_location_issues(&tx, absorb.id)?;
    tx.execute(
        "UPDATE scan_issues SET root_id = ?1 WHERE root_id = ?2",
        params![keep.id, absorb.id],
    )?;
    // The kept root takes the absorbed root's path, so an absorbed row's rel_path stays valid as it is.
    repoint_undo_rows(&tx, &[keep.id, absorb.id], keep.id, &absorb.path)?;
    tx.execute("DELETE FROM roots WHERE id = ?1", params![absorb.id])?;
    tx.execute(
        "UPDATE roots SET path = ?1, root_key = ?2 WHERE id = ?3",
        params![absorb.path, absorb.key, keep.id],
    )?;

    for (o, values) in &scans {
        set_scan_values(&tx, *o, values)?;
    }
    let new_root = Path::new(&absorb.path);
    let paired: HashSet<i64> = plan.pairs.iter().map(|&(o, _)| o).collect();
    for row in keep_rows.iter().filter(|r| !paired.contains(&r.id)) {
        rewrite_track(&tx, row, new_root)?;
    }
    rebase_folder_covers(&tx, &keep.key, new_root)?;
    record_move(&tx, keep.id, &keep.path, &absorb.path, Some(absorb.id))?;
    reid_folder_moves(&tx, absorb.id, keep.id)?;
    // An album the carry emptied lives on as the kept tracks, so its playlist entries and
    // pinned items become them.
    let twin: HashMap<i64, i64> = plan.pairs.iter().map(|&(o, n)| (n, o)).collect();
    for (album_id, members) in &referenced {
        if member_count(&tx, *album_id)? == 0 {
            let kept: Vec<i64> = members
                .iter()
                .map(|id| twin.get(id).copied().unwrap_or(*id))
                .collect();
            dissolve_album_refs(&tx, *album_id, &kept)?;
        }
    }
    let albums_emptied = delete_emptied_albums(&tx)? as i64;

    tx.commit()?;
    Ok(RelocateReport {
        moved: plan.keep_only.len() as i64,
        merged: plan.pairs.len() as i64,
        carried,
        albums_emptied,
    })
}

/// Copies the whole database to `dest` through a sibling `.tmp` file, so an earlier copy is replaced
/// only once the new one is complete.
pub fn backup_to(conn: &Connection, dest: &Path) -> rusqlite::Result<()> {
    let tmp = dest.with_extension("tmp");
    // VACUUM INTO refuses an existing file, so a leftover from a failed run goes first.
    match std::fs::remove_file(&tmp) {
        Err(e) if e.kind() != std::io::ErrorKind::NotFound => return Err(io_failure(e)),
        _ => {}
    }
    conn.execute(
        "VACUUM INTO ?1",
        params![tmp.to_string_lossy().into_owned()],
    )?;
    std::fs::rename(&tmp, dest).map_err(io_failure)
}

/// Every root's recorded earlier paths, ordered by root id. An absent or unreadable value reads as
/// none.
pub fn root_moves(conn: &Connection) -> rusqlite::Result<Vec<RootMove>> {
    Ok(get_setting(conn, ROOT_MOVES)?
        .and_then(|raw| serde_json::from_str(&raw).ok())
        .unwrap_or_default())
}

/// Drops `root_id`'s recorded earlier paths, if it has any.
pub(super) fn forget_root_moves(conn: &Connection, root_id: i64) -> rusqlite::Result<()> {
    let mut moves = root_moves(conn)?;
    if take_move(&mut moves, root_id).is_some() {
        write_moves(conn, moves)?;
    }
    Ok(())
}

// ---- Reading and placing ----

struct RootRow {
    id: i64,
    path: String,
    key: String,
}

// One track's place under its root: the folded remainder of its key and the real-case remainder of
// its display path.
pub(super) struct RelRow {
    pub(super) id: i64,
    pub(super) rel_key: PathBuf,
    pub(super) rel_disp: PathBuf,
}

/// Reads a root and places each of its tracks under it. Refused when the root is gone or any track
/// sits outside its path.
fn read_side(conn: &Connection, root_id: i64) -> Result<(RootRow, Vec<RelRow>), RelocateError> {
    let found: Option<(String, Option<String>)> = conn
        .query_row(
            "SELECT path, root_key FROM roots WHERE id = ?1",
            params![root_id],
            |r| Ok((r.get(0)?, r.get(1)?)),
        )
        .optional()?;
    let (path, key) = found.ok_or(RelocateError::RootGone)?;
    // A root not yet keyed folds its path the way the load-time fill does.
    let key = key.unwrap_or_else(|| normalize_path_key(&path));
    let root = RootRow {
        id: root_id,
        path,
        key,
    };

    let rows = root_track_paths(conn, root_id)?
        .into_iter()
        .map(|row| {
            let disp = row.display_path.as_deref().unwrap_or(&row.source_path);
            let rel_key = relative_under(Path::new(&row.source_path), Path::new(&root.key));
            let rel_disp = relative_under(Path::new(disp), Path::new(&root.path));
            match (rel_key, rel_disp) {
                (Some(rel_key), Some(rel_disp)) => Ok(RelRow {
                    id: row.id,
                    rel_key,
                    rel_disp,
                }),
                _ => Err(RelocateError::OutOfPrefix { track_id: row.id }),
            }
        })
        .collect::<Result<Vec<_>, _>>()?;
    Ok((root, rows))
}

fn plan_rows(conn: &Connection, keep: &[RelRow], absorb: &[RelRow]) -> rusqlite::Result<MergePlan> {
    let by_key: HashMap<String, i64> = keep.iter().map(|r| (path_key(&r.rel_key), r.id)).collect();
    let mut pairs = Vec::new();
    let mut absorb_only = Vec::new();
    for n in absorb {
        match by_key.get(&path_key(&n.rel_key)) {
            Some(&o) => pairs.push((o, n.id)),
            None => absorb_only.push(n.id),
        }
    }
    pairs.sort_unstable();
    let paired: HashSet<i64> = pairs.iter().map(|&(o, _)| o).collect();
    let keep_only = keep
        .iter()
        .map(|r| r.id)
        .filter(|id| !paired.contains(id))
        .collect();
    let albums_emptied = predict_emptied(conn, &pairs)?;
    Ok(MergePlan {
        pairs,
        absorb_only,
        keep_only,
        albums_emptied,
    })
}

pub(super) fn predict_emptied(conn: &Connection, pairs: &[(i64, i64)]) -> rusqlite::Result<i64> {
    let mut leaving: BTreeMap<i64, i64> = BTreeMap::new();
    for &(o, n) in pairs {
        if let Some(album_id) = membership_album(conn, n)? {
            if membership_album(conn, o)?.is_some() {
                *leaving.entry(album_id).or_default() += 1;
            }
        }
    }
    let mut emptied = 0;
    for (&album_id, &count) in &leaving {
        if member_count(conn, album_id)? == count {
            emptied += 1;
        }
    }
    Ok(emptied)
}

// ---- Path rewrites ----

/// `rel` re-anchored at `root`. An empty remainder is the root itself, which `join` would suffix with
/// a separator.
pub(super) fn rebase(root: &Path, rel: &Path) -> PathBuf {
    if rel.as_os_str().is_empty() {
        root.to_path_buf()
    } else {
        root.join(rel)
    }
}

pub(super) fn path_key(path: &Path) -> String {
    normalize_path_key(&path.to_string_lossy())
}

pub(super) fn rewrite_track(conn: &Connection, row: &RelRow, new_root: &Path) -> rusqlite::Result<()> {
    let key = path_key(&rebase(new_root, &row.rel_key));
    let display = rebase(new_root, &row.rel_disp)
        .to_string_lossy()
        .into_owned();
    conn.execute(
        "UPDATE tracks SET source_path = ?1, display_path = ?2 WHERE id = ?3",
        params![key, display, row.id],
    )?;
    // The moved file keeps its size and mtime, so the next scan skips it and would never find its
    // tag failure again: the record has to move with the track.
    conn.execute(
        "UPDATE scan_issues SET path_key = ?1, path = ?2,
                root_id = (SELECT root_id FROM tracks WHERE id = ?3)
         WHERE track_id = ?3",
        params![key, display, row.id],
    )?;
    Ok(())
}

/// Deletes a root's `stat` and `folder` findings. They describe a location, and the rescan that follows a
/// relocate finds them again if they still hold.
fn drop_location_issues(conn: &Connection, root_id: i64) -> rusqlite::Result<()> {
    conn.execute(
        "DELETE FROM scan_issues WHERE root_id = ?1 AND kind IN ('stat', 'folder')",
        params![root_id],
    )?;
    Ok(())
}

/// Re-keys every folder cover under `old_key`, and its kept art, to the same folder under `new_root`. A
/// cover already bound at the new key gives way: the rewritten root's own choice wins.
fn rebase_folder_covers(conn: &Connection, old_key: &str, new_root: &Path) -> rusqlite::Result<()> {
    for folder in all_folder_cover_paths(conn)? {
        let Some(rel) = relative_under(Path::new(&folder), Path::new(old_key)) else {
            continue;
        };
        let new_key = path_key(&rebase(new_root, &rel));
        if new_key == folder {
            continue;
        }
        conn.execute(
            "DELETE FROM folder_covers WHERE folder_path = ?1",
            params![new_key],
        )?;
        conn.execute(
            "UPDATE folder_covers SET folder_path = ?1 WHERE folder_path = ?2",
            params![new_key, folder],
        )?;
        move_folder_kept_art(conn, &folder, &new_key)?;
    }
    Ok(())
}

// ---- Earlier paths ----

/// Records that `root_id` moved from `old_path` to `new_path`. Its earlier paths stay most recent
/// first, without repeats or the current path, capped at MAX_EARLIER. An `absorbed` root's history
/// joins this one and its own entry goes.
fn record_move(
    conn: &Connection,
    root_id: i64,
    old_path: &str,
    new_path: &str,
    absorbed: Option<i64>,
) -> rusqlite::Result<()> {
    let mut moves = root_moves(conn)?;
    let mut earlier = vec![old_path.to_string()];
    let mut absorbed_ids = Vec::new();
    if let Some(prior) = take_move(&mut moves, root_id) {
        earlier.extend(prior.earlier);
        absorbed_ids = prior.absorbed;
    }
    if let Some(id) = absorbed {
        if let Some(prior) = take_move(&mut moves, id) {
            earlier.extend(prior.earlier);
            absorbed_ids.extend(prior.absorbed);
        }
        absorbed_ids.push(id);
    }
    let mut seen = HashSet::new();
    earlier.retain(|p| p != new_path && seen.insert(p.clone()));
    earlier.truncate(MAX_EARLIER);
    // Oldest first, so the cap drops the oldest ids.
    let mut seen_ids = HashSet::new();
    absorbed_ids.retain(|id| *id != root_id && seen_ids.insert(*id));
    if absorbed_ids.len() > MAX_ABSORBED {
        absorbed_ids.drain(..absorbed_ids.len() - MAX_ABSORBED);
    }
    moves.push(RootMove {
        root_id,
        path: new_path.to_string(),
        earlier,
        absorbed: absorbed_ids,
    });
    write_moves(conn, moves)
}

fn take_move(moves: &mut Vec<RootMove>, root_id: i64) -> Option<RootMove> {
    let at = moves.iter().position(|m| m.root_id == root_id)?;
    Some(moves.remove(at))
}

fn write_moves(conn: &Connection, mut moves: Vec<RootMove>) -> rusqlite::Result<()> {
    moves.sort_by_key(|m| m.root_id);
    let json = serde_json::to_string(&moves)
        .map_err(|e| rusqlite::Error::ToSqlConversionFailure(Box::new(e)))?;
    set_setting(conn, ROOT_MOVES, &json)
}

fn io_failure(e: std::io::Error) -> rusqlite::Error {
    rusqlite::Error::SqliteFailure(
        rusqlite::ffi::Error::new(rusqlite::ffi::SQLITE_IOERR),
        Some(e.to_string()),
    )
}

#[cfg(test)]
mod tests {
    use super::super::relocate_fold::scan_values;
    use super::*;
    use crate::db;
    use crate::db::file_writes;
    use crate::dto::DismissedPair;
    use crate::normalize::folder_of;
    use rusqlite::types::Value;

    const OLD: &str = "/Music/Old";
    const NEW: &str = "/Volumes/Disk/Music";

    // The real-case path a walk of `root` yields for the file at `parts` below it.
    fn walk(root: &str, parts: &[&str]) -> String {
        parts
            .iter()
            .fold(PathBuf::from(root), |p, c| p.join(c))
            .to_string_lossy()
            .into_owned()
    }

    fn add_root(conn: &Connection, path: &str) -> i64 {
        db::insert_root(conn, &normalize_path_key(path), path, 1).unwrap()
    }

    // Inserts a track keyed the way a scan of `root` keys it.
    fn add_track(conn: &Connection, root_id: i64, root: &str, parts: &[&str], size: i64) -> i64 {
        let display = walk(root, parts);
        conn.execute(
            "INSERT INTO tracks (source_path, display_path, filename, ext, size_bytes, mtime,
                                 has_embedded_cover, scanned_at, root_id)
             VALUES (?1, ?2, ?3, 'mp3', ?4, 20, 0, 30, ?5)",
            params![
                normalize_path_key(&display),
                display,
                parts[parts.len() - 1],
                size,
                root_id
            ],
        )
        .unwrap();
        conn.last_insert_rowid()
    }

    fn add_cover(conn: &Connection, hash: &str) -> i64 {
        conn.execute(
            "INSERT INTO covers (content_hash, source_kind, width, height, byte_len, created_at)
             VALUES (?1, 'imported', 1, 1, 1, 1)",
            params![hash],
        )
        .unwrap();
        conn.last_insert_rowid()
    }

    // Binds a cover to the folder holding `track_id`, keyed as the app keys it.
    fn cover_folder_of(conn: &Connection, track_id: i64, cover_id: i64) -> String {
        let folder = folder_of(&paths_of(conn, track_id).0);
        db::set_folder_cover(conn, &folder, cover_id, 1).unwrap();
        folder
    }

    fn paths_of(conn: &Connection, track_id: i64) -> (String, Option<String>) {
        conn.query_row(
            "SELECT source_path, display_path FROM tracks WHERE id = ?1",
            params![track_id],
            |r| Ok((r.get(0)?, r.get(1)?)),
        )
        .unwrap()
    }

    // The folder key a walk of `root` gives the file at `parts`.
    fn walked_folder(root: &str, parts: &[&str]) -> String {
        folder_of(&normalize_path_key(&walk(root, parts)))
    }

    fn root_of(conn: &Connection, root_id: i64) -> Option<(String, String)> {
        conn.query_row(
            "SELECT path, root_key FROM roots WHERE id = ?1",
            params![root_id],
            |r| Ok((r.get(0)?, r.get(1)?)),
        )
        .optional()
        .unwrap()
    }

    fn folder_cover(conn: &Connection, folder: &str) -> Option<i64> {
        db::get_folder_cover(conn, folder).unwrap()
    }

    fn ids(conn: &Connection, sql: &str, id: i64) -> Vec<i64> {
        conn.prepare(sql)
            .unwrap()
            .query_map(params![id], |r| r.get(0))
            .unwrap()
            .collect::<rusqlite::Result<Vec<_>>>()
            .unwrap()
    }

    fn one(conn: &Connection, sql: &str, id: i64) -> i64 {
        conn.query_row(sql, params![id], |r| r.get(0)).unwrap()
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

    // Every table a relocate may write, dumped together for before/after comparison.
    fn whole_state(conn: &Connection) -> Vec<Vec<Vec<Value>>> {
        vec![
            dump(conn, "roots", "id"),
            dump(conn, "tracks", "id"),
            dump(conn, "folder_covers", "folder_path"),
            dump(conn, "settings", "key"),
            dump(conn, "albums", "id"),
            dump(conn, "album_tracks", "track_id"),
            dump(conn, "playlist_tracks", "id"),
            dump(conn, "plays", "id"),
            dump(conn, "track_edits", "track_id"),
            dump(conn, "track_genres", "track_id, genre_id"),
            dump(conn, "track_covers", "track_id"),
            dump(conn, "duplicate_dismissals", "track_lo, track_hi"),
            dump(conn, "track_ratings", "track_id"),
        ]
    }

    fn entry(conn: &Connection, root_id: i64) -> Option<RootMove> {
        root_moves(conn)
            .unwrap()
            .into_iter()
            .find(|m| m.root_id == root_id)
    }

    // ---- Move ----

    #[test]
    fn move_keeps_ids_and_rewrites_paths_root_and_folder_covers() {
        let mut conn = db::open_in_memory().unwrap();
        let root = add_root(&conn, OLD);
        let other = add_root(&conn, "/Other");
        let files: [&[&str]; 3] = [
            &["Top.mp3"],
            &["Album", "1.mp3"],
            &["Album", "Disc 2", "2.mp3"],
        ];
        let tracks: Vec<i64> = files
            .iter()
            .map(|parts| add_track(&conn, root, OLD, parts, 10))
            .collect();
        let stay = add_track(&conn, other, "/Other", &["x.mp3"], 10);
        let cover = add_cover(&conn, "c");
        let top_folder = cover_folder_of(&conn, tracks[0], cover);
        let album_folder = cover_folder_of(&conn, tracks[1], cover);
        let other_folder = cover_folder_of(&conn, stay, cover);
        let stay_before = paths_of(&conn, stay);

        let report = move_root(&mut conn, root, NEW).unwrap();

        assert_eq!(report.moved, 3);
        for (id, parts) in tracks.iter().zip(files) {
            let walked = walk(NEW, parts);
            assert_eq!(
                paths_of(&conn, *id),
                (normalize_path_key(&walked), Some(walked))
            );
        }
        assert_eq!(
            paths_of(&conn, stay),
            stay_before,
            "another root is untouched"
        );
        assert_eq!(
            root_of(&conn, root),
            Some((NEW.to_string(), normalize_path_key(NEW)))
        );

        assert_eq!(folder_cover(&conn, &top_folder), None);
        assert_eq!(folder_cover(&conn, &album_folder), None);
        assert_eq!(
            folder_cover(&conn, &walked_folder(NEW, files[0])),
            Some(cover),
            "a cover on the root folder itself follows it"
        );
        assert_eq!(
            folder_cover(&conn, &walked_folder(NEW, files[1])),
            Some(cover)
        );
        assert_eq!(folder_cover(&conn, &other_folder), Some(cover));
        assert_eq!(entry(&conn, root).unwrap().earlier, vec![OLD]);
    }

    #[test]
    fn move_carries_a_folder_kept_art_row_with_its_cover() {
        let mut conn = db::open_in_memory().unwrap();
        let root = add_root(&conn, OLD);
        let id = add_track(&conn, root, OLD, &["Album", "1.mp3"], 10);
        let own = add_cover(&conn, "own");
        let library = add_cover(&conn, "library");
        let folder = cover_folder_of(&conn, id, library);
        conn.execute(
            "INSERT INTO cover_kept_art (folder_path, cover_id, kept_at) VALUES (?1, ?2, 1)",
            params![folder, own],
        )
        .unwrap();

        move_root(&mut conn, root, NEW).unwrap();

        let moved = walked_folder(NEW, &["Album", "1.mp3"]);
        assert_eq!(folder_cover(&conn, &moved), Some(library));
        let kept: Vec<(String, i64)> = conn
            .prepare("SELECT folder_path, cover_id FROM cover_kept_art")
            .unwrap()
            .query_map([], |r| Ok((r.get(0)?, r.get(1)?)))
            .unwrap()
            .collect::<rusqlite::Result<_>>()
            .unwrap();
        assert_eq!(kept, vec![(moved, own)]);
    }

    #[cfg(windows)]
    #[test]
    fn a_case_only_move_changes_display_values_only() {
        let mut conn = db::open_in_memory().unwrap();
        let root = add_root(&conn, OLD);
        let id = add_track(&conn, root, OLD, &["Album", "1.mp3"], 10);
        let (key_before, _) = paths_of(&conn, id);
        let recased = "/MUSIC/old";

        move_root(&mut conn, root, recased).unwrap();

        assert_eq!(
            paths_of(&conn, id),
            (key_before, Some(walk(recased, &["Album", "1.mp3"])))
        );
        assert_eq!(
            root_of(&conn, root),
            Some((recased.to_string(), normalize_path_key(OLD)))
        );
    }

    #[test]
    fn an_out_of_prefix_row_aborts_with_every_table_unchanged() {
        let mut conn = db::open_in_memory().unwrap();
        let root = add_root(&conn, OLD);
        let other = add_root(&conn, NEW);
        let inside = add_track(&conn, root, OLD, &["Album", "1.mp3"], 10);
        let stray = add_track(&conn, root, "/Elsewhere", &["2.mp3"], 10);
        add_track(&conn, other, NEW, &["Album", "1.mp3"], 10);
        cover_folder_of(&conn, inside, add_cover(&conn, "c"));
        let before = whole_state(&conn);

        assert!(matches!(
            move_root(&mut conn, root, "/Music/New"),
            Err(RelocateError::OutOfPrefix { track_id }) if track_id == stray
        ));
        assert_eq!(whole_state(&conn), before);

        assert!(matches!(
            merge_root(&mut conn, root, other, 50),
            Err(RelocateError::OutOfPrefix { track_id }) if track_id == stray
        ));
        assert_eq!(whole_state(&conn), before);
    }

    #[test]
    fn a_gone_root_or_a_merge_into_itself_is_refused() {
        let mut conn = db::open_in_memory().unwrap();
        let root = add_root(&conn, OLD);
        assert!(matches!(
            move_root(&mut conn, 999, NEW),
            Err(RelocateError::RootGone)
        ));
        assert!(matches!(
            merge_root(&mut conn, root, 999, 50),
            Err(RelocateError::RootGone)
        ));
        assert!(matches!(
            merge_root(&mut conn, root, root, 50),
            Err(RelocateError::SameRoot)
        ));
    }

    // ---- Merge ----

    // Three pairs, one track only under the absorbed root and one only under the kept root.
    struct Fx {
        keep: i64,
        absorb: i64,
        o: [i64; 3],
        n: [i64; 3],
        keep_only: i64,
        absorb_only: i64,
        old_album: i64,
        new_album: i64,
        since_album: i64,
        playlist: i64,
        genres: [i64; 2],
        covers: [i64; 4],
    }

    fn album(conn: &mut Connection, title: &str, members: &[i64]) -> i64 {
        db::create_album(
            conn,
            Some(title.into()),
            None,
            None,
            None,
            None,
            members,
            db::ALBUM_KIND,
            5,
        )
        .unwrap()
        .id
    }

    fn merge_fixture(conn: &mut Connection) -> Fx {
        let keep = add_root(conn, OLD);
        let absorb = add_root(conn, NEW);
        let o = [
            add_track(conn, keep, OLD, &["A", "1.mp3"], 11),
            add_track(conn, keep, OLD, &["A", "2.mp3"], 12),
            add_track(conn, keep, OLD, &["B", "3.mp3"], 13),
        ];
        let keep_only = add_track(conn, keep, OLD, &["C", "old.mp3"], 14);
        let n = [
            add_track(conn, absorb, NEW, &["A", "1.mp3"], 21),
            add_track(conn, absorb, NEW, &["A", "2.mp3"], 22),
            add_track(conn, absorb, NEW, &["B", "3.mp3"], 23),
        ];
        let absorb_only = add_track(conn, absorb, NEW, &["D", "new.mp3"], 24);
        // The kept root went offline, so its files read as gone.
        conn.execute(
            "UPDATE tracks SET missing_at = 40 WHERE root_id = ?1",
            params![keep],
        )
        .unwrap();

        // o[0] is loose, o[1] and o[2] are filed, and n[1] and n[2] fill an album made since.
        let old_album = album(conn, "Old", &[o[1], o[2], keep_only]);
        let new_album = album(conn, "New", &[n[0], absorb_only]);
        let since_album = album(conn, "Since", &[n[1], n[2]]);

        conn.execute(
            "INSERT INTO playlists (created_at, updated_at) VALUES (1, 1)",
            [],
        )
        .unwrap();
        let playlist = conn.last_insert_rowid();
        for (pos, track) in [o[0], n[0], absorb_only].iter().enumerate() {
            conn.execute(
                "INSERT INTO playlist_tracks (playlist_id, track_id, position) VALUES (?1, ?2, ?3)",
                params![playlist, track, pos as i64 + 1],
            )
            .unwrap();
        }
        for (track, plays) in [(o[0], 2), (n[0], 3), (absorb_only, 1)] {
            for i in 0..plays {
                conn.execute(
                    "INSERT INTO plays (track_id, played_at, completed) VALUES (?1, ?2, 1)",
                    params![track, 100 + i],
                )
                .unwrap();
            }
        }

        conn.execute(
            "INSERT INTO track_edits (track_id, title, updated_at) VALUES (?1, 'Kept title', 1)",
            params![o[0]],
        )
        .unwrap();
        conn.execute(
            "INSERT INTO track_edits (track_id, title, artist, updated_at)
             VALUES (?1, 'New title', 'New artist', 2)",
            params![n[0]],
        )
        .unwrap();
        conn.execute(
            "INSERT INTO track_edits (track_id, year, updated_at) VALUES (?1, 1999, 3)",
            params![n[1]],
        )
        .unwrap();

        let genres = [
            db::create_genre(conn, "Rock", 1).unwrap().id,
            db::create_genre(conn, "Jazz", 1).unwrap().id,
        ];
        db::set_track_genres(conn, o[0], &[genres[0]]).unwrap();
        db::set_track_genres(conn, n[0], &[genres[1]]).unwrap();
        db::set_track_genres(conn, n[1], &[genres[1]]).unwrap();

        let covers = [
            add_cover(conn, "c0"),
            add_cover(conn, "c1"),
            add_cover(conn, "c2"),
            add_cover(conn, "c3"),
        ];
        db::set_track_cover(conn, &[o[0]], covers[0], 1).unwrap();
        db::set_track_cover(conn, &[n[0], n[2]], covers[1], 1).unwrap();
        // Folder A has a cover under both roots, C only under the kept one, D only under the
        // absorbed one.
        cover_folder_of(conn, o[0], covers[0]);
        cover_folder_of(conn, keep_only, covers[2]);
        cover_folder_of(conn, n[0], covers[1]);
        cover_folder_of(conn, absorb_only, covers[3]);

        db::dismiss_duplicates(conn, &[o[0], n[0]], 7).unwrap();
        db::dismiss_duplicates(conn, &[n[1], keep_only], 7).unwrap();
        db::dismiss_duplicates(conn, &[n[2], absorb_only], 7).unwrap();

        Fx {
            keep,
            absorb,
            o,
            n,
            keep_only,
            absorb_only,
            old_album,
            new_album,
            since_album,
            playlist,
            genres,
            covers,
        }
    }

    #[test]
    fn plan_merge_pairs_by_relative_path() {
        let mut conn = db::open_in_memory().unwrap();
        let fx = merge_fixture(&mut conn);

        let plan = plan_merge(&conn, fx.keep, fx.absorb).unwrap();

        assert_eq!(
            plan.pairs,
            vec![(fx.o[0], fx.n[0]), (fx.o[1], fx.n[1]), (fx.o[2], fx.n[2])]
        );
        assert_eq!(plan.absorb_only, vec![fx.absorb_only]);
        assert_eq!(plan.keep_only, vec![fx.keep_only]);
    }

    #[test]
    fn merge_unions_plays_and_slots_onto_the_kept_track() {
        let mut conn = db::open_in_memory().unwrap();
        let fx = merge_fixture(&mut conn);

        merge_root(&mut conn, fx.keep, fx.absorb, 50).unwrap();

        assert_eq!(
            one(
                &conn,
                "SELECT COUNT(*) FROM plays WHERE track_id = ?1",
                fx.o[0]
            ),
            5
        );
        assert_eq!(
            ids(
                &conn,
                "SELECT track_id FROM playlist_tracks WHERE playlist_id = ?1 ORDER BY position",
                fx.playlist
            ),
            vec![fx.o[0], fx.o[0], fx.absorb_only],
            "the playlist holds the kept track twice"
        );
    }

    #[test]
    fn merge_fills_edit_gaps_and_moves_genres_and_covers_only_into_an_empty_track() {
        let mut conn = db::open_in_memory().unwrap();
        let fx = merge_fixture(&mut conn);

        merge_root(&mut conn, fx.keep, fx.absorb, 50).unwrap();

        let edit = |id: i64| -> (Option<String>, Option<String>, Option<i64>) {
            conn.query_row(
                "SELECT title, artist, year FROM track_edits WHERE track_id = ?1",
                params![id],
                |r| Ok((r.get(0)?, r.get(1)?, r.get(2)?)),
            )
            .unwrap()
        };
        assert_eq!(
            edit(fx.o[0]),
            (Some("Kept title".into()), Some("New artist".into()), None)
        );
        assert_eq!(
            edit(fx.o[1]),
            (None, None, Some(1999)),
            "an unedited track takes the whole row"
        );

        let genres_of = |id| {
            ids(
                &conn,
                "SELECT genre_id FROM track_genres WHERE track_id = ?1",
                id,
            )
        };
        assert_eq!(genres_of(fx.o[0]), vec![fx.genres[0]]);
        assert_eq!(genres_of(fx.o[1]), vec![fx.genres[1]]);

        assert_eq!(
            db::get_track_cover_id(&conn, fx.o[0]).unwrap(),
            Some(fx.covers[0])
        );
        assert_eq!(
            db::get_track_cover_id(&conn, fx.o[2]).unwrap(),
            Some(fx.covers[1])
        );
    }

    #[test]
    fn merge_carries_a_visualizer_default_only_into_a_track_without_one() {
        let mut conn = db::open_in_memory().unwrap();
        let fx = merge_fixture(&mut conn);
        db::set_track_visualizer(&conn, fx.n[0], Some("ridge"), 5).unwrap();
        db::set_track_visualizer(&conn, fx.o[1], Some("glass"), 5).unwrap();
        db::set_track_visualizer(&conn, fx.n[1], Some("aurora"), 5).unwrap();

        merge_root(&mut conn, fx.keep, fx.absorb, 50).unwrap();

        let kind_of = |id: i64| -> Option<String> {
            conn.query_row(
                "SELECT kind FROM track_visualizers WHERE track_id = ?1",
                params![id],
                |r| r.get(0),
            )
            .optional()
            .unwrap()
        };
        assert_eq!(kind_of(fx.o[0]).as_deref(), Some("ridge"));
        assert_eq!(kind_of(fx.o[1]).as_deref(), Some("glass"));
        assert_eq!(kind_of(fx.o[2]), None);
    }

    #[test]
    fn merge_settles_membership_with_the_kept_track_winning() {
        let mut conn = db::open_in_memory().unwrap();
        let fx = merge_fixture(&mut conn);

        merge_root(&mut conn, fx.keep, fx.absorb, 50).unwrap();

        let album_of = |id| db::membership_album(&conn, id).unwrap();
        assert_eq!(
            album_of(fx.o[0]),
            Some(fx.new_album),
            "a loose track takes its twin's place"
        );
        assert_eq!(
            album_of(fx.o[1]),
            Some(fx.old_album),
            "a filed track keeps its album"
        );
        assert_eq!(album_of(fx.o[2]), Some(fx.old_album));
        assert!(db::get_album(&conn, fx.since_album).unwrap().is_none());
        assert_eq!(
            db::get_album(&conn, fx.new_album)
                .unwrap()
                .unwrap()
                .updated_at,
            50
        );
        assert_eq!(
            db::get_album(&conn, fx.old_album)
                .unwrap()
                .unwrap()
                .updated_at,
            5
        );
    }

    #[test]
    fn merge_empties_the_albums_plan_merge_predicts() {
        let mut conn = db::open_in_memory().unwrap();
        let fx = merge_fixture(&mut conn);
        let plan = plan_merge(&conn, fx.keep, fx.absorb).unwrap();

        let report = merge_root(&mut conn, fx.keep, fx.absorb, 50).unwrap();

        assert_eq!(plan.albums_emptied, 1);
        assert_eq!(report.albums_emptied, plan.albums_emptied);
        assert_eq!((report.moved, report.merged, report.carried), (1, 3, 1));
    }

    #[test]
    fn merge_leaves_an_entry_of_an_album_it_does_not_empty_live() {
        let mut conn = db::open_in_memory().unwrap();
        let fx = merge_fixture(&mut conn);
        // The kept album keeps its members; the loose kept twin joins the new album in n[0]'s place.
        for (album_id, position) in [(fx.old_album, 4), (fx.new_album, 5)] {
            conn.execute(
                "INSERT INTO playlist_tracks (playlist_id, album_id, keep_order, position)
                 VALUES (?1, ?2, 1, ?3)",
                params![fx.playlist, album_id, position],
            )
            .unwrap();
        }

        merge_root(&mut conn, fx.keep, fx.absorb, 50).unwrap();

        assert_eq!(
            ids(
                &conn,
                "SELECT album_id FROM playlist_tracks
                 WHERE playlist_id = ?1 AND album_id IS NOT NULL ORDER BY position",
                fx.playlist
            ),
            vec![fx.old_album, fx.new_album],
            "both entries stay entries"
        );
        assert_eq!(
            ids(
                &conn,
                "SELECT COUNT(*) FROM playlist_tracks WHERE playlist_id = ?1",
                fx.playlist
            ),
            vec![5]
        );
        let played: Vec<i64> = db::playlist_expanded(&conn, fx.playlist)
            .unwrap()
            .iter()
            .map(|r| r.track_id)
            .collect();
        assert_eq!(
            played,
            vec![
                fx.o[0],
                fx.o[0],
                fx.absorb_only,
                fx.o[1],
                fx.o[2],
                fx.keep_only,
                fx.o[0],
                fx.absorb_only,
            ]
        );
    }

    #[test]
    fn merge_turns_an_entry_of_an_emptied_album_into_the_kept_tracks_in_place() {
        let mut conn = db::open_in_memory().unwrap();
        let fx = merge_fixture(&mut conn);
        // The entry ties the first slot's position and sorts after it by id.
        conn.execute(
            "INSERT INTO playlist_tracks (playlist_id, album_id, keep_order, position)
             VALUES (?1, ?2, 1, 1)",
            params![fx.playlist, fx.since_album],
        )
        .unwrap();

        merge_root(&mut conn, fx.keep, fx.absorb, 50).unwrap();

        assert!(db::get_album(&conn, fx.since_album).unwrap().is_none());
        let slots: Vec<(i64, i64)> = conn
            .prepare(
                "SELECT track_id, position FROM playlist_tracks
                 WHERE playlist_id = ?1 ORDER BY position, id",
            )
            .unwrap()
            .query_map(params![fx.playlist], |r| Ok((r.get(0)?, r.get(1)?)))
            .unwrap()
            .collect::<rusqlite::Result<Vec<_>>>()
            .unwrap();
        assert_eq!(
            slots,
            vec![
                (fx.o[0], 1),
                (fx.o[1], 2),
                (fx.o[2], 3),
                (fx.o[0], 4),
                (fx.absorb_only, 5),
            ]
        );
    }

    // A box's items as (track, album, position), in order.
    fn pin_items(conn: &Connection, pin_id: i64) -> Vec<(Option<i64>, Option<i64>, i64)> {
        db::list_pins(conn)
            .unwrap()
            .1
            .into_iter()
            .filter(|i| i.pin_id == pin_id)
            .map(|i| (i.track_id, i.album_id, i.position))
            .collect()
    }

    #[test]
    fn merge_moves_pinned_items_and_turns_an_emptied_pinned_album_into_the_kept_tracks() {
        let mut conn = db::open_in_memory().unwrap();
        let fx = merge_fixture(&mut conn);
        let pin = db::create_pin(&conn, "Car", "player", 1).unwrap().id;
        db::add_pin_tracks(&mut conn, pin, &[fx.n[0]], 1).unwrap();
        db::add_pin_albums(&mut conn, pin, &[fx.since_album, fx.old_album], 1).unwrap();
        db::add_pin_tracks(&mut conn, pin, &[fx.absorb_only], 1).unwrap();

        merge_root(&mut conn, fx.keep, fx.absorb, 50).unwrap();

        assert!(db::get_album(&conn, fx.since_album).unwrap().is_none());
        assert_eq!(
            pin_items(&conn, pin),
            vec![
                (Some(fx.o[0]), None, 1),
                (Some(fx.o[1]), None, 2),
                (Some(fx.o[2]), None, 3),
                (None, Some(fx.old_album), 4),
                (Some(fx.absorb_only), None, 5),
            ],
            "no item is lost to the album cascade"
        );
    }

    #[test]
    fn merge_carries_dismissals_and_drops_the_twin_pair() {
        let mut conn = db::open_in_memory().unwrap();
        let fx = merge_fixture(&mut conn);

        merge_root(&mut conn, fx.keep, fx.absorb, 50).unwrap();

        let pair = |a: i64, b: i64| DismissedPair {
            track_lo: a.min(b),
            track_hi: a.max(b),
        };
        assert_eq!(
            db::list_duplicate_dismissals(&conn).unwrap(),
            vec![pair(fx.o[1], fx.keep_only), pair(fx.o[2], fx.absorb_only)]
        );
    }

    #[test]
    fn merge_restamps_absorbed_only_rows_and_hands_over_the_root_key() {
        let mut conn = db::open_in_memory().unwrap();
        let fx = merge_fixture(&mut conn);
        let absorbed_paths = paths_of(&conn, fx.absorb_only);

        merge_root(&mut conn, fx.keep, fx.absorb, 50).unwrap();

        assert_eq!(paths_of(&conn, fx.absorb_only), absorbed_paths);
        assert_eq!(
            one(
                &conn,
                "SELECT root_id FROM tracks WHERE id = ?1",
                fx.absorb_only
            ),
            fx.keep
        );
        assert_eq!(root_of(&conn, fx.absorb), None);
        assert_eq!(
            root_of(&conn, fx.keep),
            Some((NEW.to_string(), normalize_path_key(NEW)))
        );
        for n in fx.n {
            assert_eq!(
                one(&conn, "SELECT COUNT(*) FROM tracks WHERE id = ?1", n),
                0
            );
        }
        let walked = walk(NEW, &["C", "old.mp3"]);
        assert_eq!(
            paths_of(&conn, fx.keep_only),
            (normalize_path_key(&walked), Some(walked)),
            "a kept-only track is rewritten under the new path"
        );
    }

    #[test]
    fn merge_gives_a_paired_track_the_absorbed_scan_columns() {
        let mut conn = db::open_in_memory().unwrap();
        let fx = merge_fixture(&mut conn);
        conn.execute(
            "UPDATE tracks SET raw_title = 'Fresh', mtime = 77, duration_secs = 3.5 WHERE id = ?1",
            params![fx.n[0]],
        )
        .unwrap();
        let fresh = scan_values(&conn, fx.n[0]).unwrap();

        merge_root(&mut conn, fx.keep, fx.absorb, 50).unwrap();

        assert_eq!(scan_values(&conn, fx.o[0]).unwrap(), fresh);
        assert_eq!(
            one(
                &conn,
                "SELECT missing_at IS NULL FROM tracks WHERE id = ?1",
                fx.o[0]
            ),
            1,
            "the fresh read is present, so the kept track no longer reads as gone"
        );
    }

    // A track's three art-key columns.
    fn art_of(conn: &Connection, id: i64) -> (Option<String>, Option<i64>, Option<i64>) {
        conn.query_row(
            "SELECT art_hash, art_width, art_height FROM tracks WHERE id = ?1",
            params![id],
            |r| Ok((r.get(0)?, r.get(1)?, r.get(2)?)),
        )
        .unwrap()
    }

    #[test]
    fn merge_carries_the_absorbed_art_key_with_its_scan_columns() {
        let mut conn = db::open_in_memory().unwrap();
        let fx = merge_fixture(&mut conn);
        let set = "UPDATE tracks SET art_hash = ?2, art_width = ?3, art_height = ?4 WHERE id = ?1";
        // o[0] and n[0] both keyed: n's fresh read wins. o[1] keyed, n[1] read before the key existed:
        // the kept key belongs to stats that no longer stand, so it goes with them.
        conn.execute(set, params![fx.o[0], "old", 100, 100])
            .unwrap();
        conn.execute(set, params![fx.n[0], "new", 300, 200])
            .unwrap();
        conn.execute(set, params![fx.o[1], "kept", 50, 50]).unwrap();
        conn.execute(set, params![fx.absorb_only, "only", 70, 80])
            .unwrap();

        merge_root(&mut conn, fx.keep, fx.absorb, 50).unwrap();

        assert_eq!(
            art_of(&conn, fx.o[0]),
            (Some("new".into()), Some(300), Some(200)),
            "the absorbed key lands on the kept track"
        );
        assert_eq!(
            art_of(&conn, fx.o[1]),
            (None, None, None),
            "an unknown absorbed key reads unknown on the kept track"
        );
        assert_eq!(
            art_of(&conn, fx.absorb_only),
            (Some("only".into()), Some(70), Some(80)),
            "an absorbed-only track keeps its key"
        );
    }

    #[test]
    fn move_keeps_the_art_key() {
        let mut conn = db::open_in_memory().unwrap();
        let root = add_root(&conn, OLD);
        let id = add_track(&conn, root, OLD, &["A", "1.mp3"], 11);
        conn.execute(
            "UPDATE tracks SET art_hash = 'h', art_width = 9, art_height = 8 WHERE id = ?1",
            params![id],
        )
        .unwrap();

        move_root(&mut conn, root, NEW).unwrap();

        assert_eq!(art_of(&conn, id), (Some("h".into()), Some(9), Some(8)));
    }

    type LyricsCols = (Option<String>, Option<String>, Option<i64>, Option<i64>);

    fn lyrics_of(conn: &Connection, id: i64) -> LyricsCols {
        conn.query_row(
            "SELECT lyrics_tags, lyrics_sidecar, lyrics_sidecar_size, lyrics_sidecar_mtime
             FROM tracks WHERE id = ?1",
            params![id],
            |r| Ok((r.get(0)?, r.get(1)?, r.get(2)?, r.get(3)?)),
        )
        .unwrap()
    }

    fn set_lyrics(conn: &Connection, id: i64, tags: &str, sidecar: Option<&str>, size: i64) {
        conn.execute(
            "UPDATE tracks SET lyrics_tags = ?2, lyrics_sidecar = ?3,
                               lyrics_sidecar_size = ?4, lyrics_sidecar_mtime = ?5
             WHERE id = ?1",
            params![id, tags, sidecar, sidecar.map(|_| size), sidecar.map(|_| 40)],
        )
        .unwrap();
    }

    #[test]
    fn move_keeps_the_lyrics_columns() {
        let mut conn = db::open_in_memory().unwrap();
        let root = add_root(&conn, OLD);
        let id = add_track(&conn, root, OLD, &["A", "1.mp3"], 11);
        set_lyrics(&conn, id, "plain", Some("synced"), 5);

        move_root(&mut conn, root, NEW).unwrap();

        assert_eq!(
            lyrics_of(&conn, id),
            (Some("plain".into()), Some("synced".into()), Some(5), Some(40))
        );
    }

    #[test]
    fn merge_hands_the_absorbed_lyrics_columns_to_the_kept_track() {
        let mut conn = db::open_in_memory().unwrap();
        let fx = merge_fixture(&mut conn);
        set_lyrics(&conn, fx.o[0], "none", Some("plain"), 3);
        set_lyrics(&conn, fx.n[0], "synced", Some("words"), 7);
        set_lyrics(&conn, fx.o[1], "plain", Some("plain"), 4);
        set_lyrics(&conn, fx.n[1], "none", None, 0);
        set_lyrics(&conn, fx.absorb_only, "words", Some("synced"), 9);

        merge_root(&mut conn, fx.keep, fx.absorb, 50).unwrap();

        assert_eq!(
            lyrics_of(&conn, fx.o[0]),
            (Some("synced".into()), Some("words".into()), Some(7), Some(40)),
            "the absorbed row is the fresh read of the same file"
        );
        assert_eq!(
            lyrics_of(&conn, fx.o[1]),
            (Some("none".into()), None, None, None),
            "an absorbed track without a sidecar clears the kept one's"
        );
        assert_eq!(
            lyrics_of(&conn, fx.absorb_only),
            (Some("words".into()), Some("synced".into()), Some(9), Some(40))
        );
    }

    // A track's measured loudness group and tag ReplayGain, in column order.
    #[allow(clippy::type_complexity)]
    fn gain_dump(
        conn: &Connection,
        id: i64,
    ) -> (
        Option<f64>,
        Option<f64>,
        Option<i64>,
        Option<i64>,
        Option<f64>,
        Option<i64>,
    ) {
        conn.query_row(
            "SELECT loudness_lufs, loudness_peak, loudness_size, loudness_mtime, rg_track_gain,
                    gain_tags_read
             FROM tracks WHERE id = ?1",
            params![id],
            |r| {
                Ok((
                    r.get(0)?,
                    r.get(1)?,
                    r.get(2)?,
                    r.get(3)?,
                    r.get(4)?,
                    r.get(5)?,
                ))
            },
        )
        .unwrap()
    }

    #[test]
    fn merge_carries_the_loudness_group_only_from_a_stamped_absorbed_track() {
        let mut conn = db::open_in_memory().unwrap();
        let fx = merge_fixture(&mut conn);
        let set = "UPDATE tracks SET loudness_lufs = ?2, loudness_peak = ?3, loudness_size = ?4,
                                      loudness_mtime = ?5, rg_track_gain = ?6, gain_tags_read = 1
                   WHERE id = ?1";
        let none = None::<f64>;
        // o[0] and n[0]: both measured, n's wins. o[1] measured, n[1] never stamped: o keeps its own.
        // o[2] measured, n[2] tried with no value (stamp, NULL lufs): the stamp is a result too.
        conn.execute(set, params![fx.o[0], -20.0, 0.5, 11, 20, -1.0])
            .unwrap();
        conn.execute(set, params![fx.n[0], -9.0, 0.9, 21, 20, -2.5])
            .unwrap();
        conn.execute(set, params![fx.o[1], -15.0, 0.4, 12, 20, -3.0])
            .unwrap();
        conn.execute(set, params![fx.o[2], -14.0, 0.3, 13, 20, -4.0])
            .unwrap();
        conn.execute(set, params![fx.n[2], none, none, 23, 20, -5.0])
            .unwrap();

        merge_root(&mut conn, fx.keep, fx.absorb, 50).unwrap();

        assert_eq!(
            gain_dump(&conn, fx.o[0]),
            (
                Some(-9.0),
                Some(0.9),
                Some(21),
                Some(20),
                Some(-2.5),
                Some(1)
            ),
            "the absorbed group and tag gain land on the kept track"
        );
        let kept = gain_dump(&conn, fx.o[1]);
        assert_eq!(
            (kept.0, kept.1, kept.2, kept.3),
            (Some(-15.0), Some(0.4), Some(12), Some(20)),
            "an unstamped absorbed track leaves the kept group alone"
        );
        assert_eq!(
            kept.4, None,
            "the absorbed scan columns still carry, here a NULL"
        );
        assert_eq!(
            gain_dump(&conn, fx.o[2]),
            (None, None, Some(23), Some(20), Some(-5.0), Some(1)),
            "a stamp with no value replaces the kept measurement"
        );
    }

    #[test]
    fn merge_folder_covers_keep_the_kept_choice_on_collision() {
        let mut conn = db::open_in_memory().unwrap();
        let fx = merge_fixture(&mut conn);

        merge_root(&mut conn, fx.keep, fx.absorb, 50).unwrap();

        assert_eq!(
            folder_cover(&conn, &walked_folder(NEW, &["A", "1.mp3"])),
            Some(fx.covers[0])
        );
        assert_eq!(
            folder_cover(&conn, &walked_folder(NEW, &["C", "old.mp3"])),
            Some(fx.covers[2])
        );
        assert_eq!(
            folder_cover(&conn, &walked_folder(NEW, &["D", "new.mp3"])),
            Some(fx.covers[3]),
            "an absorbed-only cover stays"
        );
        assert_eq!(dump(&conn, "folder_covers", "folder_path").len(), 3);
    }

    // ---- Scan issues ----

    // Records an issue row the way a pass would: a `tags` row is bound to its track.
    fn add_issue(conn: &Connection, root_id: i64, track_id: Option<i64>, kind: &str, key: &str) {
        conn.execute(
            "INSERT INTO scan_issues
                (path_key, path, root_id, track_id, kind, reason, detail, first_seen, last_seen)
             VALUES (?1, ?1, ?2, ?3, ?4, 'other', 'boom', 1, 1)",
            params![key, root_id, track_id, kind],
        )
        .unwrap();
    }

    // Every issue as (path_key, root_id, track_id, kind), ordered by key.
    fn issues(conn: &Connection) -> Vec<(String, i64, Option<i64>, String)> {
        conn.prepare("SELECT path_key, root_id, track_id, kind FROM scan_issues ORDER BY path_key")
            .unwrap()
            .query_map([], |r| Ok((r.get(0)?, r.get(1)?, r.get(2)?, r.get(3)?)))
            .unwrap()
            .collect::<rusqlite::Result<_>>()
            .unwrap()
    }

    #[test]
    fn move_carries_the_tags_row_and_drops_location_rows() {
        let mut conn = db::open_in_memory().unwrap();
        let root = add_root(&conn, OLD);
        let other = add_root(&conn, "/Other");
        let id = add_track(&conn, root, OLD, &["Album", "1.mp3"], 10);
        let stay = add_track(&conn, other, "/Other", &["x.mp3"], 10);
        let (old_key, _) = paths_of(&conn, id);
        add_issue(&conn, root, Some(id), "tags", &old_key);
        add_issue(&conn, root, None, "stat", "/music/old/stat.mp3");
        add_issue(&conn, root, None, "folder", "/music/old/locked");
        let (stay_key, _) = paths_of(&conn, stay);
        add_issue(&conn, other, Some(stay), "tags", &stay_key);
        add_issue(&conn, other, None, "stat", "/other/stat.mp3");

        move_root(&mut conn, root, NEW).unwrap();

        let walked = walk(NEW, &["Album", "1.mp3"]);
        let mut expected = vec![
            (normalize_path_key(&walked), root, Some(id), "tags".to_string()),
            (stay_key, other, Some(stay), "tags".to_string()),
            ("/other/stat.mp3".to_string(), other, None, "stat".to_string()),
        ];
        expected.sort();
        assert_eq!(issues(&conn), expected);
        let shown: String = conn
            .query_row(
                "SELECT path FROM scan_issues WHERE track_id = ?1",
                params![id],
                |r| r.get(0),
            )
            .unwrap();
        assert_eq!(shown, walked, "the shown path follows the track");
    }

    #[test]
    fn merge_settles_issue_rows_with_the_tracks() {
        let mut conn = db::open_in_memory().unwrap();
        let fx = merge_fixture(&mut conn);
        let key = |id: i64| paths_of(&conn, id).0;
        // o[0]: stale record, twin n[0] clean. o[1]: stale record, twin n[1] failing now.
        add_issue(&conn, fx.keep, Some(fx.o[0]), "tags", &key(fx.o[0]));
        add_issue(&conn, fx.keep, Some(fx.o[1]), "tags", &key(fx.o[1]));
        add_issue(&conn, fx.absorb, Some(fx.n[1]), "tags", &key(fx.n[1]));
        add_issue(&conn, fx.keep, Some(fx.keep_only), "tags", &key(fx.keep_only));
        add_issue(&conn, fx.absorb, Some(fx.absorb_only), "tags", &key(fx.absorb_only));
        add_issue(&conn, fx.keep, None, "stat", "/music/old/stat.mp3");
        add_issue(&conn, fx.absorb, None, "folder", "/volumes/disk/music/locked");
        let n1_key = key(fx.n[1]);
        let only_key = key(fx.absorb_only);
        let moved = normalize_path_key(&walk(NEW, &["C", "old.mp3"]));

        merge_root(&mut conn, fx.keep, fx.absorb, 50).unwrap();

        let mut expected = vec![
            (n1_key, fx.keep, Some(fx.o[1]), "tags".to_string()),
            (only_key, fx.keep, Some(fx.absorb_only), "tags".to_string()),
            (moved, fx.keep, Some(fx.keep_only), "tags".to_string()),
        ];
        expected.sort();
        assert_eq!(
            issues(&conn),
            expected,
            "twin records follow the kept track, the kept-only record is re-keyed, an absorbed-only record is re-rooted, and location rows are dropped"
        );
    }

    // ---- Earlier paths ----

    #[test]
    fn root_moves_record_cap_and_chain() {
        let mut conn = db::open_in_memory().unwrap();
        let root = add_root(&conn, "/A");
        add_track(&conn, root, "/A", &["1.mp3"], 10);

        move_root(&mut conn, root, "/B").unwrap();
        move_root(&mut conn, root, "/C").unwrap();
        assert_eq!(
            entry(&conn, root),
            Some(RootMove {
                root_id: root,
                path: "/C".into(),
                earlier: vec!["/B".into(), "/A".into()],
                absorbed: vec![],
            })
        );

        for path in ["/D", "/E", "/F", "/G"] {
            move_root(&mut conn, root, path).unwrap();
        }
        assert_eq!(
            entry(&conn, root).unwrap().earlier,
            vec!["/F", "/E", "/D", "/C"],
            "capped, most recent first"
        );

        move_root(&mut conn, root, "/E").unwrap();
        assert_eq!(
            entry(&conn, root).unwrap().earlier,
            vec!["/G", "/F", "/D", "/C"],
            "the current path is never also an earlier one"
        );
    }

    #[test]
    fn merge_unions_the_absorbed_history() {
        let mut conn = db::open_in_memory().unwrap();
        let fx = merge_fixture(&mut conn);
        let prior = [
            RootMove {
                root_id: fx.keep,
                path: OLD.into(),
                earlier: vec!["/Music/Older".into()],
                absorbed: vec![],
            },
            RootMove {
                root_id: fx.absorb,
                path: NEW.into(),
                earlier: vec!["/Music/Ancient".into()],
                absorbed: vec![],
            },
        ];
        set_setting(&conn, ROOT_MOVES, &serde_json::to_string(&prior).unwrap()).unwrap();

        merge_root(&mut conn, fx.keep, fx.absorb, 50).unwrap();

        assert_eq!(
            root_moves(&conn).unwrap(),
            vec![RootMove {
                root_id: fx.keep,
                path: NEW.into(),
                earlier: vec![OLD.into(), "/Music/Older".into(), "/Music/Ancient".into()],
                absorbed: vec![fx.absorb],
            }]
        );
    }

    #[test]
    fn merge_records_the_absorbed_id_and_chains() {
        let mut conn = db::open_in_memory().unwrap();
        let a = add_root(&conn, "/A");
        let b = add_root(&conn, "/B");
        let c = add_root(&conn, "/C");
        add_track(&conn, a, "/A", &["a.mp3"], 10);
        add_track(&conn, b, "/B", &["b.mp3"], 10);
        add_track(&conn, c, "/C", &["c.mp3"], 10);

        merge_root(&mut conn, b, a, 50).unwrap();
        assert_eq!(entry(&conn, b).unwrap().absorbed, vec![a]);

        merge_root(&mut conn, c, b, 51).unwrap();
        assert_eq!(entry(&conn, b), None);
        assert_eq!(entry(&conn, c).unwrap().absorbed, vec![a, b]);
    }

    #[test]
    fn a_root_move_saved_without_absorbed_still_reads() {
        let conn = db::open_in_memory().unwrap();
        let raw = r#"[{"root_id":3,"path":"/New","earlier":["/Old"]}]"#;
        set_setting(&conn, ROOT_MOVES, raw).unwrap();
        assert_eq!(
            root_moves(&conn).unwrap(),
            vec![RootMove {
                root_id: 3,
                path: "/New".into(),
                earlier: vec!["/Old".into()],
                absorbed: vec![],
            }]
        );
    }

    #[test]
    fn remove_root_drops_its_root_moves_entry() {
        let mut conn = db::open_in_memory().unwrap();
        let a = add_root(&conn, "/A");
        let b = add_root(&conn, "/B");
        move_root(&mut conn, a, "/A2").unwrap();
        move_root(&mut conn, b, "/B2").unwrap();

        db::remove_root(&mut conn, a).unwrap();

        assert_eq!(entry(&conn, a), None);
        assert!(entry(&conn, b).is_some(), "another root keeps its entry");
    }

    #[test]
    fn an_absent_or_garbled_root_moves_value_reads_as_none() {
        let conn = db::open_in_memory().unwrap();
        assert_eq!(root_moves(&conn).unwrap(), vec![]);
        set_setting(&conn, ROOT_MOVES, "{not json").unwrap();
        assert_eq!(root_moves(&conn).unwrap(), vec![]);
    }

    // ---- Backup ----

    #[test]
    fn backup_to_writes_a_readable_copy_and_replaces_the_previous_one() {
        let dir = std::env::temp_dir().join(format!(
            "plisto_relocate_backup_{}_{}",
            std::process::id(),
            std::time::SystemTime::now()
                .duration_since(std::time::UNIX_EPOCH)
                .unwrap()
                .as_nanos()
        ));
        std::fs::create_dir_all(&dir).unwrap();
        let dest = dir.join("plisto.relocate-backup.sqlite");
        let conn = db::open_in_memory().unwrap();
        let roots_in = |path: &Path| -> Vec<String> {
            let copy = Connection::open(path).unwrap();
            let mut stmt = copy.prepare("SELECT path FROM roots ORDER BY id").unwrap();
            let rows = stmt
                .query_map([], |r| r.get(0))
                .unwrap()
                .collect::<rusqlite::Result<Vec<_>>>()
                .unwrap();
            rows
        };

        add_root(&conn, "/A");
        backup_to(&conn, &dest).unwrap();
        assert_eq!(roots_in(&dest), vec!["/A"]);

        add_root(&conn, "/B");
        backup_to(&conn, &dest).unwrap();
        assert_eq!(roots_in(&dest), vec!["/A", "/B"]);
        assert!(
            !dest.with_extension("tmp").exists(),
            "no temp file is left behind"
        );

        let _ = std::fs::remove_dir_all(&dir);
    }

    // ---- Writes to music files ----

    fn journal_row(op: &str, batch_id: i64, root_id: i64, rel: &str) -> file_writes::JournalRow {
        file_writes::JournalRow {
            op_id: op.to_string(),
            batch_id,
            kind: "trim".to_string(),
            root_id,
            rel_path: rel.to_string(),
            rel_key: String::new(),
            temp_name: format!("t-{op}"),
            backup_name: format!("b-{op}"),
            pre_size: 1,
            pre_mtime: 1,
            phase: "journaled".to_string(),
            undo_json: None,
            target_undo_id: None,
            created_at: 1,
        }
    }

    // A finished trim of a file under the root, left as a kept backup; returns the undo row's id.
    fn kept_trim(conn: &Connection, root_id: i64, root_path: &str, rel: &str) -> i64 {
        let batch = file_writes::begin_batch(conn, "trim", None, 1).unwrap();
        file_writes::insert_journal(conn, &journal_row(rel, batch, root_id, rel)).unwrap();
        let draft = file_writes::UndoDraft {
            root_id: Some(root_id),
            root_path: root_path.to_string(),
            rel_path: rel.to_string(),
            backup_name: Some(format!("b-{rel}")),
            backup_size: Some(5),
            ..file_writes::UndoDraft::default()
        };
        let json = serde_json::to_string(&draft).unwrap();
        file_writes::set_phase(conn, rel, "replaced", Some(&json)).unwrap();
        file_writes::finish_file(conn, rel, 2).unwrap().undo_id
    }

    fn undo_place(conn: &Connection, id: i64) -> (Option<i64>, String, String) {
        let row = file_writes::undo_row(conn, id).unwrap().unwrap();
        (row.root_id, row.root_path, row.rel_path)
    }

    #[test]
    fn a_merge_hands_the_absorbed_roots_kept_backups_to_the_kept_root() {
        let mut conn = db::open_in_memory().unwrap();
        let keep = add_root(&conn, OLD);
        let absorb = add_root(&conn, NEW);
        let from_keep = kept_trim(&conn, keep, OLD, "k.opus");
        let from_absorb = kept_trim(&conn, absorb, NEW, "a.opus");

        merge_root(&mut conn, keep, absorb, 50).unwrap();

        // The kept root now lives at the absorbed root's path, so both rows read from there.
        assert_eq!(
            undo_place(&conn, from_absorb),
            (Some(keep), NEW.to_string(), "a.opus".to_string())
        );
        assert_eq!(
            undo_place(&conn, from_keep),
            (Some(keep), NEW.to_string(), "k.opus".to_string())
        );
    }

    #[test]
    fn a_merge_is_refused_while_either_root_has_a_write_in_flight() {
        for busy in [0, 1] {
            let mut conn = db::open_in_memory().unwrap();
            let keep = add_root(&conn, OLD);
            let absorb = add_root(&conn, NEW);
            let batch = file_writes::begin_batch(&conn, "trim", None, 1).unwrap();
            let root = [keep, absorb][busy];
            file_writes::insert_journal(&conn, &journal_row("a", batch, root, "a.opus")).unwrap();

            assert!(matches!(
                merge_root(&mut conn, keep, absorb, 50),
                Err(RelocateError::PendingWrites)
            ));
            assert!(root_of(&conn, absorb).is_some(), "nothing was written");
        }
    }

    #[test]
    fn a_move_refreshes_the_kept_backups_root_path_and_is_refused_with_a_row_in_flight() {
        let mut conn = db::open_in_memory().unwrap();
        let root = add_root(&conn, OLD);
        let id = kept_trim(&conn, root, OLD, "k.opus");

        move_root(&mut conn, root, NEW).unwrap();
        assert_eq!(
            undo_place(&conn, id),
            (Some(root), NEW.to_string(), "k.opus".to_string())
        );

        let batch = file_writes::begin_batch(&conn, "trim", None, 1).unwrap();
        file_writes::insert_journal(&conn, &journal_row("a", batch, root, "a.opus")).unwrap();
        assert!(matches!(
            move_root(&mut conn, root, OLD),
            Err(RelocateError::PendingWrites)
        ));
        assert_eq!(root_of(&conn, root).unwrap().0, NEW);
    }

    // ---- Ratings and first-seen stamps ----

    // Writes a rating row as given; a heart is `heart_at`.
    fn rate(conn: &Connection, track_id: i64, stars: Option<i64>, heart_at: Option<i64>) {
        conn.execute(
            "INSERT INTO track_ratings (track_id, stars, favourite, favourite_at, updated_at)
             VALUES (?1, ?2, ?3, ?4, 1)",
            params![track_id, stars, heart_at.is_some(), heart_at],
        )
        .unwrap();
    }

    fn rating_of(conn: &Connection, id: i64) -> Option<(Option<i64>, Option<i64>)> {
        conn.query_row(
            "SELECT stars, favourite_at FROM track_ratings WHERE track_id = ?1",
            params![id],
            |r| Ok((r.get(0)?, r.get(1)?)),
        )
        .optional()
        .unwrap()
    }

    #[test]
    fn merge_carries_a_rating_row_only_into_a_track_without_one() {
        let mut conn = db::open_in_memory().unwrap();
        let fx = merge_fixture(&mut conn);
        // Both rated: the kept row wins whole, heart and all. Absorbed only: it moves. Kept only: it stays.
        rate(&conn, fx.o[0], Some(2), None);
        rate(&conn, fx.n[0], Some(5), Some(9));
        rate(&conn, fx.n[1], Some(4), None);
        rate(&conn, fx.o[2], Some(1), Some(3));
        conn.execute(
            "UPDATE tracks SET raw_rating = ?2 WHERE id = ?1",
            params![fx.o[0], 2],
        )
        .unwrap();
        conn.execute(
            "UPDATE tracks SET raw_rating = ?2 WHERE id = ?1",
            params![fx.n[0], 4],
        )
        .unwrap();

        merge_root(&mut conn, fx.keep, fx.absorb, 50).unwrap();

        assert_eq!(rating_of(&conn, fx.o[0]), Some((Some(2), None)));
        assert_eq!(rating_of(&conn, fx.o[1]), Some((Some(4), None)));
        assert_eq!(rating_of(&conn, fx.o[2]), Some((Some(1), Some(3))));
        assert_eq!(dump(&conn, "track_ratings", "track_id").len(), 3);
        assert_eq!(
            one(
                &conn,
                "SELECT raw_rating FROM tracks WHERE id = ?1",
                fx.o[0]
            ),
            4,
            "the file rating rides the scan columns"
        );
    }

    #[test]
    fn merge_keeps_the_earlier_first_seen_stamp_of_a_pair_and_none_is_earliest() {
        let mut conn = db::open_in_memory().unwrap();
        let fx = merge_fixture(&mut conn);
        let stamp = "UPDATE tracks SET added_at = ?2 WHERE id = ?1";
        conn.execute(stamp, params![fx.o[0], 100]).unwrap();
        conn.execute(stamp, params![fx.n[0], 50]).unwrap();
        conn.execute(stamp, params![fx.n[1], 70]).unwrap();
        conn.execute(stamp, params![fx.o[2], 60]).unwrap();

        merge_root(&mut conn, fx.keep, fx.absorb, 50).unwrap();

        let added = |id: i64| -> Option<i64> {
            conn.query_row(
                "SELECT added_at FROM tracks WHERE id = ?1",
                params![id],
                |r| r.get(0),
            )
            .unwrap()
        };
        assert_eq!(
            [added(fx.o[0]), added(fx.o[1]), added(fx.o[2])],
            [Some(50), None, None],
            "a track seen before stamps were kept stays unstamped"
        );
    }
}
