/*
 * The SQLite layer: opening a connection with the right pragmas, running migrations, and the
 * one write path into `tracks`. WAL plus a busy timeout is what lets a separate read
 * connection serve queries while a scan writes. Every row that lands here comes from
 * normalize.rs; no SQL builds a TrackRecord field by hand.
 */

// -- Module Declarations --
pub(crate) mod album_merge;
mod album_notes;
mod album_refs;
#[cfg(test)]
mod album_merge_tests;
mod album_numbering;
mod album_twin_dismissals;
mod auto_covers;
mod cover_bindings;
mod duplicates;
mod export_ledger;
pub(crate) mod file_writes;
mod folder_moves;
mod home_pins;
mod listening;
mod locate_folder;
mod migrations;
mod playlist_albums;
mod queue_tracks;
mod rating_events;
mod ratings;
mod relocate;
mod relocate_fold;
pub(crate) mod restore_points;
pub(crate) mod scan_issues;
// Read by the stamp commands, which are not built yet; tests cover it.
#[allow(dead_code)]
pub(crate) mod stamp_diff;
mod tag_albums;
mod visualizer_defaults;
pub(crate) mod year_review;
#[cfg(test)]
mod year_review_tests;

pub use album_merge::{
    check_album_merges, merge_albums, preview_album_merge, undo_merge_albums,
};
pub use album_notes::{album_note, set_album_note};
pub use album_twin_dismissals::{
    dismiss_album_twins, list_album_twin_dismissals, undismiss_album_twins,
};
pub use auto_covers::{
    album_auto_title, auto_cover_items, coverless_candidates, covered_folders, index_stamp,
    track_album, track_auto_title, AutoCoverItems, CoverlessCandidate,
};
pub use cover_bindings::{
    cover_binding, insert_library_cover, library_cover_id, set_cover_binding, valid_library_id,
    LibraryCoverMeta,
};
pub use duplicates::{
    dismiss_duplicates, list_duplicate_dismissals, merge_duplicates, merge_rating_rows,
    undismiss_duplicates, undo_merge_duplicates,
};
pub use export_ledger::{
    clear_export_ledger, export_ledger, export_ledger_last, record_export_files,
};
pub use playlist_albums::{
    add_albums_to_playlist, expanded_queue, playlist_expanded, set_entry_keep_order,
    unpack_album_entry, ALBUM_MEMBER_KEY,
};
pub use folder_moves::{folder_moves, FolderMove};
pub use home_pins::{
    add_pin_albums, add_pin_tracks, add_playlist_to_pin, create_pin, create_pin_from_playlist,
    delete_pin, list_pins, remove_pin_items, rename_pin, reorder_pin, restore_pin_items,
};
pub use listening::insert_skip;
pub use locate_folder::{
    locate_folder, locate_targets, plan_locate_folder, LocateFolderError, LocateFolderPlan,
    LocateTarget,
};
pub use migrations::{CopyOutcome, MigrationReport};
pub use queue_tracks::{load_queue_tracks, QueueRow};
pub use ratings::{resolved_stars, restore_ratings, set_favourite, set_stars, track_rating};
pub use relocate::{
    backup_to, merge_root, move_root, plan_merge, root_moves, root_track_paths, RelocateReport,
    RootMove, RootTrackPath,
};
pub use tag_albums::{create_albums_from_tags, reapply_albums_from_tags, revert_albums_from_tags};
pub use visualizer_defaults::{
    list_visualizer_defaults, set_album_visualizer, set_track_visualizer,
};

// -- Library Imports --
use std::collections::HashMap;
use std::path::Path;
use std::sync::atomic::{AtomicUsize, Ordering};
use std::time::Duration;

use rusqlite::{params, Connection, OptionalExtension};

// -- Local Imports --
use album_numbering::{disc_highest, next_on_disc, number_per_disc, read_incoming};

// -- Type Imports --
use crate::audio::PlayReport;
use crate::dto::{
    AlbumRow, AlbumTrackRow, GenreRow, HistoryRow, PlayEvent, PlaylistAlbumEntryRow, PlaylistRow,
    PlaylistSnapshot, PlaylistTrackRow, PurgeSummary, Root, RootRemovalImpact, TrackDisplay,
    TrackEdit, TrackPlacement,
};
use crate::model::{ArtKey, CoverRecord, SidecarLyrics, TrackRecord};
use crate::normalize::{clean_text, normalize_genre_key, normalize_path_key};

/// Opens (or creates) the database at `path`, applies the pragmas and brings the schema
/// current. This is the connection the app owns in managed state.
pub fn open_db(path: &Path) -> rusqlite::Result<Connection> {
    open_db_reporting(path).map(|(conn, _)| conn)
}

/// `open_db`, also returning what the migration did, including the pre-bump copy.
pub fn open_db_reporting(path: &Path) -> rusqlite::Result<(Connection, MigrationReport)> {
    let conn = Connection::open(path)?;
    apply_pragmas(&conn)?;
    let report = migrations::migrate(&conn)?;
    Ok((conn, report))
}

/// A throwaway in-memory database with the same pragmas and schema, for tests only.
#[cfg(test)]
pub fn open_in_memory() -> rusqlite::Result<Connection> {
    let conn = Connection::open_in_memory()?;
    apply_pragmas(&conn)?;
    migrations::migrate(&conn)?;
    Ok(conn)
}

/// How long a write waits on another connection's lock before it fails.
const BUSY_TIMEOUT: Duration = Duration::from_millis(5000);

/// WAL so a reader and the scan writer do not block each other; NORMAL sync as the safe pair
/// for WAL; foreign keys on; a busy timeout so a brief lock retries instead of erroring.
fn apply_pragmas(conn: &Connection) -> rusqlite::Result<()> {
    // The pair fold cycles through more cached statements per pair than the default 16, and the cache
    // is least-recently-used, so at the default every lookup would miss.
    conn.set_prepared_statement_cache_capacity(64);
    conn.execute_batch(
        "PRAGMA journal_mode = WAL;
         PRAGMA synchronous = NORMAL;
         PRAGMA foreign_keys = ON;",
    )?;
    conn.busy_timeout(BUSY_TIMEOUT)
}

/// Runs `work` with the busy timeout off, so a write that would wait on another connection's lock
/// fails at once. For writes that can be dropped and are worth less than the wait.
pub fn without_busy_wait<T>(
    conn: &Connection,
    work: impl FnOnce(&Connection) -> T,
) -> rusqlite::Result<T> {
    conn.busy_timeout(Duration::ZERO)?;
    let out = work(conn);
    conn.busy_timeout(BUSY_TIMEOUT)?;
    Ok(out)
}

/// How many app writes want the write lock right now. A scan writer that never runs dry would
/// otherwise reopen its transaction before a waiting write's busy handler wakes, so it gives way
/// between transactions while this is non-zero.
static WRITES_WAITING: AtomicUsize = AtomicUsize::new(0);

/// Marks one app write as wanting the write lock until it drops.
pub struct WaitingWrite(());

impl Drop for WaitingWrite {
    fn drop(&mut self) {
        WRITES_WAITING.fetch_sub(1, Ordering::SeqCst);
    }
}

/// Counts the caller as an app write waiting for the write lock; hold the result across the write.
pub fn wait_to_write() -> WaitingWrite {
    WRITES_WAITING.fetch_add(1, Ordering::SeqCst);
    WaitingWrite(())
}

/// How many app writes are waiting for the write lock.
pub fn writes_waiting() -> usize {
    WRITES_WAITING.load(Ordering::SeqCst)
}

/// Inserts a track, or updates the existing row when `source_path` already exists. Keying on
/// the UNIQUE path means a re-scan updates in place under the same `id` rather than
/// duplicating; every column but the key and `id` is refreshed from the incoming record.
/// `root_id` stamps the track's origin root and is re-stamped on every pass, so a re-scan keeps
/// the association current. The tag ReplayGain and art-key columns refresh with the scan columns; the
/// measured `loudness_*` columns are never written here, and `added_at` is stamped on insert only. Returns
/// the row's id, inserted or updated.
pub fn upsert_track(
    conn: &Connection,
    rec: &TrackRecord,
    root_id: Option<i64>,
) -> rusqlite::Result<i64> {
    let art = rec.cover_art.as_ref();
    let side = rec.lyrics_sidecar.as_ref();
    conn.query_row(
        "INSERT INTO tracks (
            source_path, display_path, filename, ext, size_bytes, mtime, duration_secs,
            raw_title, raw_artist, raw_album, raw_album_artist,
            raw_track_no, raw_disc_no, raw_year, raw_genre, has_embedded_cover, scanned_at, root_id,
            rg_track_gain, rg_track_peak, rg_album_gain, rg_album_peak, gain_tags_read,
            art_hash, art_width, art_height, raw_genres,
            lyrics_tags, lyrics_sidecar, lyrics_sidecar_size, lyrics_sidecar_mtime, added_at, raw_rating
         ) VALUES (
            ?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9, ?10, ?11, ?12, ?13, ?14, ?15, ?16, ?17, ?18,
            ?19, ?20, ?21, ?22, 1, ?23, ?24, ?25, ?26, ?27, ?28, ?29, ?30, ?17, ?31
         )
         ON CONFLICT(source_path) DO UPDATE SET
            display_path = excluded.display_path,
            filename = excluded.filename,
            ext = excluded.ext,
            size_bytes = excluded.size_bytes,
            mtime = excluded.mtime,
            duration_secs = excluded.duration_secs,
            raw_title = excluded.raw_title,
            raw_artist = excluded.raw_artist,
            raw_album = excluded.raw_album,
            raw_album_artist = excluded.raw_album_artist,
            raw_track_no = excluded.raw_track_no,
            raw_disc_no = excluded.raw_disc_no,
            raw_year = excluded.raw_year,
            raw_genre = excluded.raw_genre,
            has_embedded_cover = excluded.has_embedded_cover,
            scanned_at = excluded.scanned_at,
            root_id = excluded.root_id,
            rg_track_gain = excluded.rg_track_gain,
            rg_track_peak = excluded.rg_track_peak,
            rg_album_gain = excluded.rg_album_gain,
            rg_album_peak = excluded.rg_album_peak,
            gain_tags_read = 1,
            art_hash = excluded.art_hash,
            art_width = excluded.art_width,
            art_height = excluded.art_height,
            raw_genres = excluded.raw_genres,
            lyrics_tags = excluded.lyrics_tags,
            lyrics_sidecar = excluded.lyrics_sidecar,
            lyrics_sidecar_size = excluded.lyrics_sidecar_size,
            lyrics_sidecar_mtime = excluded.lyrics_sidecar_mtime,
            raw_rating = excluded.raw_rating
         RETURNING id",
        params![
            rec.source_path,
            rec.display_path,
            rec.filename,
            rec.ext,
            rec.size_bytes,
            rec.mtime,
            rec.duration_secs,
            rec.raw_title,
            rec.raw_artist,
            rec.raw_album,
            rec.raw_album_artist,
            rec.raw_track_no,
            rec.raw_disc_no,
            rec.raw_year,
            rec.raw_genre,
            rec.has_embedded_cover,
            rec.scanned_at,
            root_id,
            rec.rg_track_gain,
            rec.rg_track_peak,
            rec.rg_album_gain,
            rec.rg_album_peak,
            art.map(|a| &a.hash),
            art.map(|a| a.width),
            art.map(|a| a.height),
            rec.raw_genres,
            rec.lyrics_tags,
            side.map(|s| s.kind.as_str()),
            side.map(|s| s.size),
            side.map(|s| s.mtime),
            rec.raw_rating,
        ],
        |r| r.get(0),
    )
}

/// Rewrites only the sidecar columns of the track at `source_path`, for a pass that found its `.lrc`
/// changed while the audio was not. None clears them. Returns the row's id, None when there is no row.
pub fn set_track_sidecar(
    conn: &Connection,
    source_path: &str,
    side: Option<&SidecarLyrics>,
) -> rusqlite::Result<Option<i64>> {
    conn.query_row(
        "UPDATE tracks SET lyrics_sidecar = ?2, lyrics_sidecar_size = ?3, lyrics_sidecar_mtime = ?4
         WHERE source_path = ?1 RETURNING id",
        params![
            source_path,
            side.map(|s| s.kind.as_str()),
            side.map(|s| s.size),
            side.map(|s| s.mtime),
        ],
        |r| r.get(0),
    )
    .optional()
}

/// Inserts a cover into the content-addressed manifest, or returns the existing row's id when
/// its `content_hash` is already present. Identical art from any source collapses to one row,
/// so the caller can upsert freely and rely on the returned id.
pub fn upsert_cover(conn: &Connection, rec: &CoverRecord) -> rusqlite::Result<i64> {
    conn.execute(
        "INSERT INTO covers (
            content_hash, source_kind, origin_path, width, height, byte_len, created_at
         ) VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7)
         ON CONFLICT(content_hash) DO NOTHING",
        params![
            rec.content_hash,
            rec.source_kind,
            rec.origin_path,
            rec.width,
            rec.height,
            rec.byte_len,
            rec.created_at,
        ],
    )?;
    conn.query_row(
        "SELECT id FROM covers WHERE content_hash = ?1",
        params![rec.content_hash],
        |r| r.get(0),
    )
}

/// The cover a user has bound to `folder_path`, or None when they have set none. The resolved
/// thumbnail for a track prefers this over embedded or adjacent art.
pub fn get_folder_cover(conn: &Connection, folder_path: &str) -> rusqlite::Result<Option<i64>> {
    conn.query_row(
        "SELECT cover_id FROM folder_covers WHERE folder_path = ?1",
        params![folder_path],
        |r| r.get(0),
    )
    .map(Some)
    .or_else(|e| match e {
        rusqlite::Error::QueryReturnedNoRows => Ok(None),
        other => Err(other),
    })
}

/// Binds `cover_id` to `folder_path`, replacing any prior choice and dropping its kept art. A
/// discrete user action, not part of a scan.
pub fn set_folder_cover(
    conn: &Connection,
    folder_path: &str,
    cover_id: i64,
    set_at: i64,
) -> rusqlite::Result<()> {
    cover_bindings::drop_kept_art(conn, "folder_path", &folder_path)?;
    conn.execute(
        "INSERT INTO folder_covers (folder_path, cover_id, set_at)
         VALUES (?1, ?2, ?3)
         ON CONFLICT(folder_path) DO UPDATE SET
            cover_id = excluded.cover_id,
            set_at = excluded.set_at",
        params![folder_path, cover_id, set_at],
    )?;
    Ok(())
}

/// Removes the user's cover choice for `folder_path`, if any. A no-op when none is set. After
/// this, the folder's tracks resolve to embedded or adjacent art again.
pub fn remove_folder_cover(conn: &Connection, folder_path: &str) -> rusqlite::Result<()> {
    cover_bindings::drop_kept_art(conn, "folder_path", &folder_path)?;
    conn.execute(
        "DELETE FROM folder_covers WHERE folder_path = ?1",
        params![folder_path],
    )?;
    Ok(())
}

/// The cover a user has assigned to one track, or None when they have set none. A per-track cover
/// is the top-priority source: it wins over the folder cover and the keep-own path alike, on both
/// display and export.
pub fn get_track_cover_id(conn: &Connection, track_id: i64) -> rusqlite::Result<Option<i64>> {
    conn.query_row(
        "SELECT cover_id FROM track_covers WHERE track_id = ?1",
        params![track_id],
        |r| r.get(0),
    )
    .map(Some)
    .or_else(|e| match e {
        rusqlite::Error::QueryReturnedNoRows => Ok(None),
        other => Err(other),
    })
}

/// Assigns `cover_id` to each of `track_ids`, replacing any prior choice per track, in one
/// transaction. The upsert keys on the track alone so a re-assign swaps the cover in place rather
/// than appending. A discrete user action, not part of a scan; mirrors set_track_keep_own_cover's
/// per-track write shape.
pub fn set_track_cover(
    conn: &mut Connection,
    track_ids: &[i64],
    cover_id: i64,
    created_at: i64,
) -> rusqlite::Result<()> {
    let tx = conn.transaction()?;
    for &track_id in track_ids {
        cover_bindings::drop_kept_art(&tx, "track_id", &track_id)?;
        tx.execute(
            "INSERT INTO track_covers (track_id, cover_id, created_at)
             VALUES (?1, ?2, ?3)
             ON CONFLICT(track_id) DO UPDATE SET
                cover_id = excluded.cover_id,
                created_at = excluded.created_at",
            params![track_id, cover_id, created_at],
        )?;
    }
    tx.commit()
}

/// Removes the assigned cover from each of `track_ids`, in one transaction. A track without one is
/// silently skipped. After this, the track resolves through the folder/keep-own logic again.
pub fn remove_track_cover(conn: &mut Connection, track_ids: &[i64]) -> rusqlite::Result<()> {
    let tx = conn.transaction()?;
    for &track_id in track_ids {
        cover_bindings::drop_kept_art(&tx, "track_id", &track_id)?;
        tx.execute(
            "DELETE FROM track_covers WHERE track_id = ?1",
            params![track_id],
        )?;
    }
    tx.commit()
}

/// What the cover commands read for one track: its stored source path (for its folder and its own
/// art), the tri-state embedded-art flag, the file stamp the row was read at, and the stored key of
/// its embedded art, None while unknown.
pub struct TrackCoverInputs {
    pub source_path: String,
    pub has_embedded_cover: Option<bool>,
    pub size_bytes: i64,
    pub mtime: i64,
    pub embedded_art: Option<ArtKey>,
}

/// The cover inputs of one track, or None when no row has that id.
pub fn get_track_cover_inputs(
    conn: &Connection,
    track_id: i64,
) -> rusqlite::Result<Option<TrackCoverInputs>> {
    conn.query_row(
        "SELECT source_path, has_embedded_cover, size_bytes, mtime, art_hash, art_width, art_height
         FROM tracks WHERE id = ?1",
        params![track_id],
        |r| {
            let key: (Option<String>, Option<i64>, Option<i64>) = (r.get(4)?, r.get(5)?, r.get(6)?);
            Ok(TrackCoverInputs {
                source_path: r.get(0)?,
                has_embedded_cover: r.get(1)?,
                size_bytes: r.get(2)?,
                mtime: r.get(3)?,
                embedded_art: match key {
                    (Some(hash), Some(width), Some(height)) => Some(ArtKey {
                        hash,
                        width,
                        height,
                    }),
                    _ => None,
                },
            })
        },
    )
    .map(Some)
    .or_else(|e| match e {
        rusqlite::Error::QueryReturnedNoRows => Ok(None),
        other => Err(other),
    })
}

/// Stores the embedded art key of a row whose key is unknown, read from the file at the row's
/// `size_bytes` and `mtime`. Writes the three art columns and nothing else, so neither the scan's
/// change detection nor the export fingerprint moves. False when the row moved past that stamp, lost
/// its embedded art, or already carries a key, in which case nothing is written.
pub fn write_embedded_art_key(
    conn: &Connection,
    track_id: i64,
    size_bytes: i64,
    mtime: i64,
    key: &ArtKey,
) -> rusqlite::Result<bool> {
    let changed = conn.execute(
        "UPDATE tracks SET art_hash = ?4, art_width = ?5, art_height = ?6
         WHERE id = ?1 AND size_bytes = ?2 AND mtime = ?3 AND has_embedded_cover = 1
           AND art_hash IS NULL",
        params![track_id, size_bytes, mtime, key.hash, key.width, key.height],
    )?;
    Ok(changed == 1)
}

/// The full-res store key for a cover: its content hash (the on-disk blob name) and the original
/// byte length (a cheap integrity pre-check before hashing). None when the id is absent.
pub fn get_cover_blob_key(
    conn: &Connection,
    cover_id: i64,
) -> rusqlite::Result<Option<(String, i64)>> {
    conn.query_row(
        "SELECT content_hash, byte_len FROM covers WHERE id = ?1",
        params![cover_id],
        |r| Ok((r.get(0)?, r.get(1)?)),
    )
    .map(Some)
    .or_else(|e| match e {
        rusqlite::Error::QueryReturnedNoRows => Ok(None),
        other => Err(other),
    })
}

/// Every imported cover that could carry a durable full-res blob: its content hash and origin
/// path. Embedded and adjacent art never reach the manifest, so this is the imported set; the
/// origin filter drops a row whose pick path was never recorded. Feeds the one-time backfill.
pub fn imported_full_res_origins(conn: &Connection) -> rusqlite::Result<Vec<(String, String)>> {
    let mut stmt = conn.prepare(
        "SELECT content_hash, origin_path FROM covers
         WHERE source_kind = 'imported' AND origin_path IS NOT NULL",
    )?;
    let rows = stmt
        .query_map([], |r| Ok((r.get(0)?, r.get(1)?)))?
        .collect::<rusqlite::Result<Vec<_>>>()?;
    Ok(rows)
}

/// The manifest fields a resolved folder cover needs: its content hash (the on-disk thumbnail
/// key), source kind, and pixel dimensions. None when the id is absent.
pub fn get_cover(
    conn: &Connection,
    cover_id: i64,
) -> rusqlite::Result<Option<(String, String, i64, i64)>> {
    conn.query_row(
        "SELECT content_hash, source_kind, width, height FROM covers WHERE id = ?1",
        params![cover_id],
        |r| Ok((r.get(0)?, r.get(1)?, r.get(2)?, r.get(3)?)),
    )
    .map(Some)
    .or_else(|e| match e {
        rusqlite::Error::QueryReturnedNoRows => Ok(None),
        other => Err(other),
    })
}

/// One track's folder-reconciliation state for the image sweep: its stored (folded) source path,
/// the tri-state embedded-art flag, whether it carries a per-track cover, and the album it belongs
/// to. The sweep groups these by folder to decide which folders still need a cover.
pub struct FolderTrackState {
    pub source_path: String,
    pub has_embedded_cover: Option<bool>,
    pub has_track_cover: bool,
    pub album_id: Option<i64>,
}

/// Every present track's cover-reconciliation state, one row per non-missing track: its folded
/// source path, embedded-art flag, whether a per-track cover is bound, and its album membership (a
/// track belongs to at most one). The image sweep folds each source path to its folder and rolls
/// these up per folder to compute the needs-cover signal against the real resolver. Read-only.
pub fn load_folder_track_states(conn: &Connection) -> rusqlite::Result<Vec<FolderTrackState>> {
    let mut stmt = conn.prepare(
        "SELECT t.source_path, t.has_embedded_cover, (tc.track_id IS NOT NULL), at.album_id
         FROM tracks t
         LEFT JOIN track_covers tc ON tc.track_id = t.id
         LEFT JOIN album_tracks at ON at.track_id = t.id
         WHERE t.missing_at IS NULL",
    )?;
    let rows = stmt
        .query_map([], |r| {
            Ok(FolderTrackState {
                source_path: r.get(0)?,
                has_embedded_cover: r.get(1)?,
                has_track_cover: r.get(2)?,
                album_id: r.get(3)?,
            })
        })?
        .collect::<rusqlite::Result<Vec<_>>>()?;
    Ok(rows)
}

/// Every folder path that carries a bound cover. The image sweep drops a folder's need the moment
/// its folded key is in this set. Read-only.
pub fn all_folder_cover_paths(conn: &Connection) -> rusqlite::Result<Vec<String>> {
    let mut stmt = conn.prepare("SELECT folder_path FROM folder_covers")?;
    let rows = stmt
        .query_map([], |r| r.get(0))?
        .collect::<rusqlite::Result<Vec<_>>>()?;
    Ok(rows)
}

// ---- Settings and workspace ----

/// The value stored under `key`, or None when the key is absent. A client pref falls back to its
/// own default when this is None.
pub fn get_setting(conn: &Connection, key: &str) -> rusqlite::Result<Option<String>> {
    conn.query_row(
        "SELECT value FROM settings WHERE key = ?1",
        params![key],
        |r| r.get(0),
    )
    .map(Some)
    .or_else(|e| match e {
        rusqlite::Error::QueryReturnedNoRows => Ok(None),
        other => Err(other),
    })
}

/// Stores `value` under `key`, replacing any prior value. The kv store behind every client pref,
/// so a new pref is a new key rather than a schema change.
pub fn set_setting(conn: &Connection, key: &str, value: &str) -> rusqlite::Result<()> {
    conn.execute(
        "INSERT INTO settings (key, value)
         VALUES (?1, ?2)
         ON CONFLICT(key) DO UPDATE SET value = excluded.value",
        params![key, value],
    )?;
    Ok(())
}

// ---- Roots ----

/// Inserts a root and returns its new id. `root_key` is the folded identity (UNIQUE), `path` the
/// real-case walk anchor. The caller computes `root_key` with normalize_path_key so folding stays
/// ASCII-parity-safe.
pub fn insert_root(
    conn: &Connection,
    root_key: &str,
    path: &str,
    added_at: i64,
) -> rusqlite::Result<i64> {
    conn.execute(
        "INSERT INTO roots (root_key, path, added_at) VALUES (?1, ?2, ?3)",
        params![root_key, path, added_at],
    )?;
    Ok(conn.last_insert_rowid())
}

/// The (id, real-case path) of the root with this folded key, or None when none matches. Backs the
/// idempotent get-or-create so a re-add of the same folder reuses its row.
pub fn get_root_by_key(
    conn: &Connection,
    root_key: &str,
) -> rusqlite::Result<Option<(i64, String)>> {
    conn.query_row(
        "SELECT id, path FROM roots WHERE root_key = ?1",
        params![root_key],
        |r| Ok((r.get(0)?, r.get(1)?)),
    )
    .map(Some)
    .or_else(|e| match e {
        rusqlite::Error::QueryReturnedNoRows => Ok(None),
        other => Err(other),
    })
}

/// The root for `path`, creating it when absent. Returns its (id, real-case path). Idempotent: a
/// folder already in the library returns its existing row. The single-root scan entry leans on
/// this so a re-scan of the same path never duplicates a root.
pub fn get_or_create_root(
    conn: &Connection,
    path: &str,
    added_at: i64,
) -> rusqlite::Result<(i64, String)> {
    let key = normalize_path_key(path);
    if let Some(found) = get_root_by_key(conn, &key)? {
        return Ok(found);
    }
    let id = insert_root(conn, &key, path, added_at)?;
    Ok((id, path.to_string()))
}

/// Every root with its live track and gone-track counts, ordered by id. The counts are a LEFT JOIN
/// so a root with no indexed tracks still returns a row with zero counts.
pub fn list_roots(conn: &Connection) -> rusqlite::Result<Vec<Root>> {
    let mut stmt = conn.prepare(
        "SELECT r.id, r.path, COUNT(t.id) AS track_count,
                SUM(t.missing_at IS NOT NULL) AS missing_count
         FROM roots r
         LEFT JOIN tracks t ON t.root_id = r.id
         GROUP BY r.id
         ORDER BY r.id",
    )?;
    let rows = stmt
        .query_map([], |r| {
            Ok(Root {
                id: r.get(0)?,
                path: r.get(1)?,
                track_count: r.get(2)?,
                missing_count: r.get(3)?,
            })
        })?
        .collect::<rusqlite::Result<Vec<_>>>()?;
    Ok(rows)
}

/// The (id, real-case path) of one root, or None when the id is absent. The walk anchor for a
/// single-root rescan.
pub fn root_target(conn: &Connection, root_id: i64) -> rusqlite::Result<Option<(i64, String)>> {
    conn.query_row(
        "SELECT id, path FROM roots WHERE id = ?1",
        params![root_id],
        |r| Ok((r.get(0)?, r.get(1)?)),
    )
    .map(Some)
    .or_else(|e| match e {
        rusqlite::Error::QueryReturnedNoRows => Ok(None),
        other => Err(other),
    })
}

/// Every root as (id, real-case path), ordered by id. The walk set for a rescan-all.
pub fn root_targets(conn: &Connection) -> rusqlite::Result<Vec<(i64, String)>> {
    let mut stmt = conn.prepare("SELECT id, path FROM roots ORDER BY id")?;
    let rows = stmt
        .query_map([], |r| Ok((r.get(0)?, r.get(1)?)))?
        .collect::<rusqlite::Result<Vec<_>>>()?;
    Ok(rows)
}

/// Every root's real-case path, ordered by id. The overlap guard and the export destination check
/// compare a candidate against all of these.
pub fn all_root_paths(conn: &Connection) -> rusqlite::Result<Vec<String>> {
    let mut stmt = conn.prepare("SELECT path FROM roots ORDER BY id")?;
    let rows = stmt
        .query_map([], |r| r.get(0))?
        .collect::<rusqlite::Result<Vec<_>>>()?;
    Ok(rows)
}

/// The first root's real-case path, or None when the library is empty. The interim single-folder
/// reader until the frontend reads the whole root list.
pub fn first_root_path(conn: &Connection) -> rusqlite::Result<Option<String>> {
    conn.query_row("SELECT path FROM roots ORDER BY id LIMIT 1", [], |r| {
        r.get(0)
    })
    .map(Some)
    .or_else(|e| match e {
        rusqlite::Error::QueryReturnedNoRows => Ok(None),
        other => Err(other),
    })
}

/// Fills the folded `root_key` of any root that still has NULL, from its real-case path. The
/// migration seeds the first root's path in SQL but leaves its key NULL, because SQL lower() is
/// ASCII-only and would break fold-parity on non-ASCII paths; this runs the real normalize on
/// load. Idempotent: a root whose key is already set is skipped.
pub fn fill_root_keys(conn: &Connection) -> rusqlite::Result<()> {
    let pending: Vec<(i64, String)> = {
        let mut stmt = conn.prepare("SELECT id, path FROM roots WHERE root_key IS NULL")?;
        let rows = stmt
            .query_map([], |r| Ok((r.get(0)?, r.get(1)?)))?
            .collect::<rusqlite::Result<Vec<_>>>()?;
        rows
    };
    for (id, path) in pending {
        conn.execute(
            "UPDATE roots SET root_key = ?1 WHERE id = ?2",
            params![normalize_path_key(&path), id],
        )?;
    }
    Ok(())
}

/// Removes a root and everything that hung off it, in one transaction. Deleting the root CASCADEs
/// to its tracks (root_id FK), and each dropped track CASCADEs to its album membership (track_id
/// FK). Any album or single gutted to zero members by that cascade is then deleted, restoring the
/// "every container holds at least one member" invariant. The root's recorded earlier paths, folder
/// moves and journal rows go too; its undo rows stay, with no root.
pub fn remove_root(conn: &mut Connection, root_id: i64) -> rusqlite::Result<()> {
    let tx = conn.transaction()?;
    tx.execute("DELETE FROM roots WHERE id = ?1", params![root_id])?;
    delete_emptied_albums(&tx)?;
    relocate::forget_root_moves(&tx, root_id)?;
    folder_moves::forget_folder_moves(&tx, root_id)?;
    file_writes::forget_root_writes(&tx, root_id)?;
    tx.commit()
}

/// Purges the gone tracks in `track_ids`, in one transaction, and returns the tally. The DELETE is
/// guarded by `missing_at IS NOT NULL`, so a present track passed by id is never dropped - only a row
/// the scan already flagged gone can go. Each dropped track CASCADEs to its album membership, genres,
/// edits, assigned cover, playlist slots and plays; the shared `covers` rows and blobs are content-
/// addressed and never touched. Any album or single gutted to zero members is then swept, the same
/// emptied-container cleanup remove_root runs. Empty `track_ids` is a no-op returning a zero tally, and a
/// second call over the same ids drops nothing - the guard makes it idempotent.
pub fn remove_missing_tracks(
    conn: &mut Connection,
    track_ids: &[i64],
) -> rusqlite::Result<PurgeSummary> {
    if track_ids.is_empty() {
        return Ok(PurgeSummary {
            removed: 0,
            albums_emptied: 0,
        });
    }
    let placeholders = vec!["?"; track_ids.len()].join(", ");
    let sql = format!(
        "DELETE FROM tracks WHERE id IN ({placeholders}) AND missing_at IS NOT NULL"
    );
    let tx = conn.transaction()?;
    let removed = tx.execute(&sql, rusqlite::params_from_iter(track_ids.iter()))? as i64;
    let albums_emptied = delete_emptied_albums(&tx)? as i64;
    tx.commit()?;
    Ok(PurgeSummary {
        removed,
        albums_emptied,
    })
}

/// Deletes every album or single left with no members. The emptied-container cleanup a cascade
/// needs so it never leaves a zero-track shell.
fn delete_emptied_albums(conn: &Connection) -> rusqlite::Result<usize> {
    conn.execute(
        "DELETE FROM albums
         WHERE NOT EXISTS (SELECT 1 FROM album_tracks WHERE album_tracks.album_id = albums.id)",
        [],
    )
}

/// The blast radius of removing `root_id`, for the counted confirm: how many indexed tracks the root
/// holds; how many albums are built partly from it (>=1 member under it and >=1 not - they shrink);
/// how many are built entirely from it (every member under it - they get deleted); how many playlist
/// slots go, its tracks' slots and the album entries of the deleted albums; and how many plays its
/// tracks carry. Read-only.
pub fn root_removal_impact(conn: &Connection, root_id: i64) -> rusqlite::Result<RootRemovalImpact> {
    let tracks: i64 = conn.query_row(
        "SELECT COUNT(*) FROM tracks WHERE root_id = ?1",
        params![root_id],
        |r| r.get(0),
    )?;

    // Albums with at least one member under this root and at least one member not under it.
    let losing: i64 = conn.query_row(
        "SELECT COUNT(*) FROM albums a
         WHERE EXISTS (
             SELECT 1 FROM album_tracks at JOIN tracks t ON t.id = at.track_id
             WHERE at.album_id = a.id AND t.root_id = ?1)
           AND EXISTS (
             SELECT 1 FROM album_tracks at JOIN tracks t ON t.id = at.track_id
             WHERE at.album_id = a.id AND t.root_id IS NOT ?1)",
        params![root_id],
        |r| r.get(0),
    )?;

    // Albums with at least one member under this root and none outside it.
    let emptied: i64 = conn.query_row(
        "SELECT COUNT(*) FROM albums a
         WHERE EXISTS (
             SELECT 1 FROM album_tracks at JOIN tracks t ON t.id = at.track_id
             WHERE at.album_id = a.id AND t.root_id = ?1)
           AND NOT EXISTS (
             SELECT 1 FROM album_tracks at JOIN tracks t ON t.id = at.track_id
             WHERE at.album_id = a.id AND t.root_id IS NOT ?1)",
        params![root_id],
        |r| r.get(0),
    )?;

    // Track slots of its tracks, plus album entries whose album the removal empties.
    let playlist_entries: i64 = conn.query_row(
        "SELECT (SELECT COUNT(*) FROM playlist_tracks pt JOIN tracks t ON t.id = pt.track_id
                 WHERE t.root_id = ?1)
              + (SELECT COUNT(*) FROM playlist_tracks pt
                 WHERE EXISTS (
                     SELECT 1 FROM album_tracks at JOIN tracks t ON t.id = at.track_id
                     WHERE at.album_id = pt.album_id AND t.root_id = ?1)
                   AND NOT EXISTS (
                     SELECT 1 FROM album_tracks at JOIN tracks t ON t.id = at.track_id
                     WHERE at.album_id = pt.album_id AND t.root_id IS NOT ?1))",
        params![root_id],
        |r| r.get(0),
    )?;
    let plays: i64 = conn.query_row(
        "SELECT COUNT(*) FROM plays p JOIN tracks t ON t.id = p.track_id WHERE t.root_id = ?1",
        params![root_id],
        |r| r.get(0),
    )?;

    Ok(RootRemovalImpact {
        tracks,
        albums_losing_members: losing,
        albums_emptied: emptied,
        playlist_entries,
        plays,
    })
}

// ---- Genre vocabulary ----

// The one-time marker that the album-genre vocabulary seed has run. Its presence in `settings`
// short-circuits the backfill on every later launch, so the seed happens exactly once.
const GENRE_BACKFILL_DONE: &str = "genre_backfill_done";

/// The genre row for `name`, creating it when absent, returning its id. Keyed on the folded
/// `name_key` (UNIQUE), so two spellings that fold together share one row and the first real-case
/// `name` seen wins as the display form. Mirrors get_or_create_root's fold-first identity; the key
/// is computed with normalize_genre_key so folding stays Unicode-correct, not ASCII-only SQL lower().
pub(crate) fn get_or_create_genre(
    conn: &Connection,
    name: &str,
    created_at: i64,
) -> rusqlite::Result<i64> {
    let key = normalize_genre_key(name);
    if let Some(id) = get_genre_by_key(conn, &key)? {
        return Ok(id);
    }
    conn.execute(
        "INSERT INTO genres (name, name_key, created_at) VALUES (?1, ?2, ?3)",
        params![name, key, created_at],
    )?;
    Ok(conn.last_insert_rowid())
}

/// The id of the genre with this folded key, or None when none matches. Backs the idempotent
/// get-or-create so a fold-equal spelling reuses its row.
fn get_genre_by_key(conn: &Connection, name_key: &str) -> rusqlite::Result<Option<i64>> {
    conn.query_row(
        "SELECT id FROM genres WHERE name_key = ?1",
        params![name_key],
        |r| r.get(0),
    )
    .map(Some)
    .or_else(|e| match e {
        rusqlite::Error::QueryReturnedNoRows => Ok(None),
        other => Err(other),
    })
}

/// Seeds the genre vocabulary from the pre-existing album-level `albums.genre` values, once, so
/// export output is unchanged after the per-track edit layer lands: every album genre becomes a real
/// per-track genre on each of that album's members, at position 1. Runs Rust-side on load rather than
/// in the migration because folding each genre to its identity key needs the real Unicode case-fold,
/// which SQL lower() cannot do - the same reason root_key is filled here. Only `albums.genre` seeds
/// the vocabulary; the junky `raw_genre` tags are deliberately left out so the curated list stays
/// clean. Guarded idempotent by a settings marker, so a second launch is a no-op; the whole seed runs
/// in one transaction under the single writer during hydration, so no partial state is ever visible.
pub fn backfill_genres_from_albums(conn: &mut Connection, now: i64) -> rusqlite::Result<()> {
    if get_setting(conn, GENRE_BACKFILL_DONE)?.is_some() {
        return Ok(());
    }

    let tx = conn.transaction()?;
    {
        // Each album carrying a real, non-blank genre: its display text drives the vocabulary.
        let albums: Vec<(i64, String)> = {
            let mut stmt = tx.prepare(
                "SELECT id, genre FROM albums WHERE genre IS NOT NULL AND TRIM(genre) <> ''",
            )?;
            let rows = stmt
                .query_map([], |r| Ok((r.get(0)?, r.get(1)?)))?
                .collect::<rusqlite::Result<Vec<_>>>()?;
            rows
        };

        for (album_id, genre) in albums {
            let genre_id = get_or_create_genre(&tx, &genre, now)?;
            let members: Vec<i64> = {
                let mut stmt =
                    tx.prepare("SELECT track_id FROM album_tracks WHERE album_id = ?1")?;
                let rows = stmt
                    .query_map(params![album_id], |r| r.get(0))?
                    .collect::<rusqlite::Result<Vec<_>>>()?;
                rows
            };
            // Seed each member at position 1; OR IGNORE skips a pair the loop has already placed.
            for track_id in members {
                tx.execute(
                    "INSERT OR IGNORE INTO track_genres (track_id, genre_id, position)
                     VALUES (?1, ?2, 1)",
                    params![track_id, genre_id],
                )?;
            }
        }
    }
    set_setting(&tx, GENRE_BACKFILL_DONE, "1")?;
    tx.commit()
}

/// Every vocabulary genre with how many tracks carry it, ordered by the folded key so the list is
/// stable and case-consistent whatever the display spelling. The LEFT JOIN keeps a never-used genre
/// in the list at a zero count. This is the whole managed vocabulary, the pool a per-track editor
/// picks from.
pub fn list_genres(conn: &Connection) -> rusqlite::Result<Vec<GenreRow>> {
    let mut stmt = conn.prepare(
        "SELECT g.id, g.name, COUNT(tg.track_id)
         FROM genres g
         LEFT JOIN track_genres tg ON tg.genre_id = g.id
         GROUP BY g.id
         ORDER BY g.name_key",
    )?;
    let rows = stmt
        .query_map([], genre_row_from_sql)?
        .collect::<rusqlite::Result<Vec<_>>>()?;
    Ok(rows)
}

/// Maps one result row into a GenreRow: id, display name, usage count in that order.
fn genre_row_from_sql(r: &rusqlite::Row<'_>) -> rusqlite::Result<GenreRow> {
    Ok(GenreRow {
        id: r.get(0)?,
        name: r.get(1)?,
        track_count: r.get(2)?,
    })
}

/// One vocabulary genre with its usage count, by id. The single-row twin of list_genres, so a
/// writer can hand back the full row it just created or matched.
fn genre_row(conn: &Connection, id: i64) -> rusqlite::Result<GenreRow> {
    conn.query_row(
        "SELECT g.id, g.name, COUNT(tg.track_id)
         FROM genres g
         LEFT JOIN track_genres tg ON tg.genre_id = g.id
         WHERE g.id = ?1
         GROUP BY g.id",
        params![id],
        genre_row_from_sql,
    )
}

/// Creates a vocabulary genre from `name`, or returns the existing row when its folded key already
/// exists, so re-creating a known spelling reuses the row rather than duplicating. A blank or
/// whitespace-only name is rejected - the vocabulary holds no nameless entry. The count is 0 for a
/// fresh row, or the real usage count when the fold matched an existing genre.
pub fn create_genre(
    conn: &Connection,
    name: &str,
    created_at: i64,
) -> Result<GenreRow, WriteError> {
    if name.trim().is_empty() {
        return Err(WriteError::BlankGenre);
    }
    let id = get_or_create_genre(conn, name, created_at)?;
    Ok(genre_row(conn, id)?)
}

/// Renames a vocabulary genre, recomputing its folded key. When a DIFFERENT genre already owns that
/// key the rename is rejected as a collision, never silently folding the two together - merging is a
/// deliberate, separate command. A rename that folds to the row's own key (a pure case or spacing
/// change) is allowed and just refreshes the display name.
pub fn rename_genre(conn: &Connection, id: i64, name: &str) -> Result<(), WriteError> {
    if name.trim().is_empty() {
        return Err(WriteError::BlankGenre);
    }
    let key = normalize_genre_key(name);
    if let Some(existing) = get_genre_by_key(conn, &key)? {
        if existing != id {
            return Err(WriteError::GenreExists);
        }
    }
    conn.execute(
        "UPDATE genres SET name = ?1, name_key = ?2 WHERE id = ?3",
        params![name, key, id],
    )?;
    Ok(())
}

/// Deletes a vocabulary genre. Its `track_genres` rows CASCADE away, so it vanishes from every track
/// that carried it - a vocabulary-wide removal, distinct from unbinding it from one album's members.
pub fn delete_genre(conn: &Connection, id: i64) -> rusqlite::Result<()> {
    conn.execute("DELETE FROM genres WHERE id = ?1", params![id])?;
    Ok(())
}

/// How many distinct tracks carry `id`, for the counted confirm before a vocabulary-wide delete.
/// Mirrors root_removal_impact's read-only shape. Read-only.
pub fn genre_removal_impact(conn: &Connection, id: i64) -> rusqlite::Result<i64> {
    conn.query_row(
        "SELECT COUNT(DISTINCT track_id) FROM track_genres WHERE genre_id = ?1",
        params![id],
        |r| r.get(0),
    )
}

/// Folds `source_id` into `target_id`: repoints every track carrying the source onto the target,
/// then drops the source genre. A track already carrying the target keeps its existing row (OR
/// IGNORE), so no track ends up with the target twice; the leftover positions may be non-contiguous,
/// which the order-by-position reads tolerate. One transaction so a half-merge never persists; a
/// merge into itself is a no-op guard.
pub fn merge_genres(conn: &mut Connection, source_id: i64, target_id: i64) -> rusqlite::Result<()> {
    if source_id == target_id {
        return Ok(());
    }
    let tx = conn.transaction()?;
    tx.execute(
        "INSERT OR IGNORE INTO track_genres (track_id, genre_id, position)
         SELECT track_id, ?1, position FROM track_genres WHERE genre_id = ?2",
        params![target_id, source_id],
    )?;
    tx.execute(
        "DELETE FROM track_genres WHERE genre_id = ?1",
        params![source_id],
    )?;
    tx.execute("DELETE FROM genres WHERE id = ?1", params![source_id])?;
    tx.commit()
}

/// Replaces one track's whole genre list with `genre_ids`, inserting each at position 1..N in the
/// given order. Keyed on the track alone, so it edits a loose track's genres too and the list
/// follows the track across an album move. One transaction so no partial list is ever visible. This
/// is the per-track editor's write; the album view's bulk add/remove are the other two primitives.
pub fn set_track_genres(
    conn: &Connection,
    track_id: i64,
    genre_ids: &[i64],
) -> rusqlite::Result<()> {
    let tx = conn.unchecked_transaction()?;
    tx.execute(
        "DELETE FROM track_genres WHERE track_id = ?1",
        params![track_id],
    )?;
    for (i, &genre_id) in genre_ids.iter().enumerate() {
        tx.execute(
            "INSERT INTO track_genres (track_id, genre_id, position) VALUES (?1, ?2, ?3)",
            params![track_id, genre_id, (i as i64) + 1],
        )?;
    }
    tx.commit()
}

/// Bulk-adds `genre_id` to every member of an album, appending it after each member's existing
/// genres (position = that member's current max + 1) and skipping any member that already carries it
/// (OR IGNORE). The album view offers this as an explicit add-to-all; per-track divergence is edited
/// on the track. One transaction so the whole album lands together.
pub fn add_album_genre(
    conn: &mut Connection,
    album_id: i64,
    genre_id: i64,
) -> rusqlite::Result<()> {
    let tx = conn.transaction()?;
    tx.execute(
        "INSERT OR IGNORE INTO track_genres (track_id, genre_id, position)
         SELECT at.track_id, ?1,
                (SELECT COALESCE(MAX(position), 0) + 1
                 FROM track_genres WHERE track_id = at.track_id)
         FROM album_tracks at WHERE at.album_id = ?2",
        params![genre_id, album_id],
    )?;
    tx.commit()
}

/// Bulk-removes `genre_id` from every member of an album. The remove-from-all counterpart to
/// add_album_genre; a member that never carried it is left untouched. One transaction.
pub fn remove_album_genre(
    conn: &mut Connection,
    album_id: i64,
    genre_id: i64,
) -> rusqlite::Result<()> {
    let tx = conn.transaction()?;
    tx.execute(
        "DELETE FROM track_genres
         WHERE genre_id = ?1
           AND track_id IN (SELECT track_id FROM album_tracks WHERE album_id = ?2)",
        params![genre_id, album_id],
    )?;
    tx.commit()
}

/// Every managed genre membership across the whole library as `(track_id, genre_id)`, ordered by
/// track then position so a track's genres arrive in their display order. load_organization groups
/// these into a per-track list and attaches them to the flat membership rows, keeping the SQL
/// projection free of a joined-array column. Deterministic order, never HashMap iteration.
pub fn load_track_genre_ids(conn: &Connection) -> rusqlite::Result<Vec<(i64, i64)>> {
    let mut stmt =
        conn.prepare("SELECT track_id, genre_id FROM track_genres ORDER BY track_id, position")?;
    let rows = stmt
        .query_map([], |r| Ok((r.get(0)?, r.get(1)?)))?
        .collect::<rusqlite::Result<Vec<_>>>()?;
    Ok(rows)
}

/// The managed genre memberships for a set of tracks as `(track_id, genre_id)`, ordered by track
/// then position so each track's genres arrive in display order. list_tracks attaches these to the
/// window it just read, scoping the read to the returned ids rather than the whole library. An empty
/// `track_ids` returns nothing without touching the database. Deterministic order, never HashMap
/// iteration.
pub fn load_track_genre_ids_for(
    conn: &Connection,
    track_ids: &[i64],
) -> rusqlite::Result<Vec<(i64, i64)>> {
    if track_ids.is_empty() {
        return Ok(Vec::new());
    }
    let placeholders = vec!["?"; track_ids.len()].join(", ");
    let sql = format!(
        "SELECT track_id, genre_id FROM track_genres WHERE track_id IN ({placeholders}) \
         ORDER BY track_id, position"
    );
    let mut stmt = conn.prepare(&sql)?;
    let rows = stmt
        .query_map(rusqlite::params_from_iter(track_ids.iter()), |r| {
            Ok((r.get(0)?, r.get(1)?))
        })?
        .collect::<rusqlite::Result<Vec<_>>>()?;
    Ok(rows)
}

// ---- Albums and membership ----

// The two album kinds. A plain album groups many tracks; a single is an album-of-one that earns
// its own release fields and cover. Both live in `albums`, partitioned by this column.
pub const ALBUM_KIND: &str = "album";
pub const SINGLE_KIND: &str = "single";

/// A write rejected by an album invariant the schema itself cannot express: a single is an
/// album-of-one, so its membership is exactly one track and nothing more may be appended. Wraps a
/// plain SQL error so a writer can fail either way through one Result.
#[derive(Debug)]
pub enum WriteError {
    Sql(rusqlite::Error),
    // A single was asked to hold other than exactly one track.
    SingleMember,
    // A track was assigned to an album that is a single.
    AddToSingle,
    // A genre was created or renamed to a blank name; the vocabulary holds no nameless entry.
    BlankGenre,
    // A rename would fold to a key another genre already owns; merging is a separate, explicit act.
    GenreExists,
    // A batch built from an earlier read no longer fits the library: a track got filed, a target
    // vanished, or a receipt's rows drifted. Nothing is written; the caller re-reads and retries.
    StaleProposal,
}

impl std::fmt::Display for WriteError {
    fn fmt(&self, f: &mut std::fmt::Formatter<'_>) -> std::fmt::Result {
        match self {
            WriteError::Sql(e) => write!(f, "{e}"),
            WriteError::SingleMember => write!(f, "a single must hold exactly one track"),
            WriteError::AddToSingle => write!(f, "a single cannot take another track"),
            WriteError::BlankGenre => write!(f, "a genre name cannot be blank"),
            WriteError::GenreExists => write!(f, "a genre with that name already exists"),
            WriteError::StaleProposal => write!(f, "the proposal is out of date"),
        }
    }
}

impl From<rusqlite::Error> for WriteError {
    fn from(e: rusqlite::Error) -> Self {
        WriteError::Sql(e)
    }
}

// The album projection with its live track count. LEFT JOIN so an empty album still returns a row
// with a zero count. Callers append the GROUP BY and, for a single album, a WHERE.
const ALBUM_SELECT: &str = "
    SELECT a.id, a.title, a.album_artist, a.year, a.genre, a.cover_id, a.kind,
           COUNT(at.track_id) AS track_count, a.created_at, a.updated_at
    FROM albums a
    LEFT JOIN album_tracks at ON at.album_id = a.id";

// The drawer's membership projection: the immutable source fields joined from `tracks` beside the
// per-track edits, which now live on `track_edits` (keyed on the track alone) rather than the old
// `album_tracks` override columns. The title/artist edits fill the `title_override`/`artist_override`
// slots the frontend already resolves against; disc is coalesced in SQL to `track_edits.disc_no ??
// raw_disc_no`, so the flat row exposes the resolved disc with no extra column. Only `track_no` still
// comes from `album_tracks`, since numbering is membership position, not an edit. Callers append the
// ORDER BY.
const ALBUM_TRACK_SELECT: &str = "
    SELECT at.album_id, at.track_id, t.source_path, t.filename, t.duration_secs,
           at.track_no, COALESCE(te.disc_no, t.raw_disc_no), t.raw_title, t.raw_artist,
           te.title, te.artist, t.has_embedded_cover, t.missing_at, at.keep_own_cover
    FROM album_tracks at
    JOIN tracks t ON t.id = at.track_id
    LEFT JOIN track_edits te ON te.track_id = at.track_id";

/// One membership row shaped for export: the source paths and extension joined from `tracks`
/// beside the per-track edits from `track_edits` and the membership numbering from `album_tracks`,
/// plus the presence stamp and the tri-state art flag. `display_path` is the real-case path to
/// open; `source_path` is the folded fallback used only when a legacy row never captured a display
/// path. The edit-layer title/artist land in the `title_override`/`artist_override` slots and
/// resolve to the effective value through `resolve.rs`, exactly as the read path does; `disc_no` is
/// already the resolved `track_edits.disc_no ?? raw_disc_no`, coalesced in SQL. The album,
/// album_artist and year edits ride along raw as `*_override`: the plan resolves each against its
/// container's value, so an un-edited track inherits the album's while an edited one wins. Purpose-
/// built because AlbumTrackRow carries no `ext` or `display_path`.
#[derive(Debug, Clone)]
pub struct ExportTrackRow {
    pub album_id: i64,
    pub track_id: i64,
    pub display_path: Option<String>,
    pub source_path: String,
    pub ext: String,
    // The source file's stats as the last scan saw them; the export record fingerprints them.
    pub size_bytes: i64,
    pub mtime: i64,
    pub track_no: Option<i64>,
    pub disc_no: Option<i64>,
    pub raw_title: Option<String>,
    pub raw_artist: Option<String>,
    pub title_override: Option<String>,
    pub artist_override: Option<String>,
    pub album_override: Option<String>,
    pub album_artist_override: Option<String>,
    pub year_override: Option<i64>,
    pub has_embedded_cover: Option<bool>,
    pub missing_at: Option<i64>,
    // Whether this membership keeps the track's own art on export instead of the container cover.
    pub keep_own_cover: bool,
    // The cover the user assigned to this track, if any. Top priority for the embed, above both
    // keep_own_cover and the container cover.
    pub own_cover_id: Option<i64>,
    // The `.lrc` beside the file as the last scan saw it; both None when there is none.
    pub lyrics_size: Option<i64>,
    pub lyrics_mtime: Option<i64>,
}

// The export projection: the source paths, extension, presence and art flags joined from `tracks`
// beside the per-track edits from `track_edits` and the membership numbering from `album_tracks`.
// The title/artist edits fill the override slots the plan resolves against; disc is coalesced in
// SQL to `track_edits.disc_no ?? raw_disc_no`, so the exported disc follows the edit layer over the
// raw scan value. The album/album_artist/year edits ride along raw so the plan can resolve each
// against its container's value. Ordered by album then track number so a container's tracks arrive
// in play order and a null track_no lands last.
const EXPORT_TRACK_SELECT: &str = "
    SELECT at.album_id, at.track_id, t.display_path, t.source_path, t.ext, t.size_bytes, t.mtime,
           at.track_no, COALESCE(te.disc_no, t.raw_disc_no), t.raw_title, t.raw_artist,
           te.title, te.artist, te.album, te.album_artist, te.year,
           t.has_embedded_cover, t.missing_at, at.keep_own_cover, tc.cover_id,
           t.lyrics_sidecar_size, t.lyrics_sidecar_mtime
    FROM album_tracks at
    JOIN tracks t ON t.id = at.track_id
    LEFT JOIN track_edits te ON te.track_id = at.track_id
    LEFT JOIN track_covers tc ON tc.track_id = at.track_id
    ORDER BY at.album_id, at.track_no";

/// Maps one result row into an ExportTrackRow. The column order matches EXPORT_TRACK_SELECT.
fn export_track_row_from_sql(r: &rusqlite::Row<'_>) -> rusqlite::Result<ExportTrackRow> {
    Ok(ExportTrackRow {
        album_id: r.get(0)?,
        track_id: r.get(1)?,
        display_path: r.get(2)?,
        source_path: r.get(3)?,
        ext: r.get(4)?,
        size_bytes: r.get(5)?,
        mtime: r.get(6)?,
        track_no: r.get(7)?,
        disc_no: r.get(8)?,
        raw_title: r.get(9)?,
        raw_artist: r.get(10)?,
        title_override: r.get(11)?,
        artist_override: r.get(12)?,
        album_override: r.get(13)?,
        album_artist_override: r.get(14)?,
        year_override: r.get(15)?,
        has_embedded_cover: r.get(16)?,
        missing_at: r.get(17)?,
        keep_own_cover: r.get(18)?,
        own_cover_id: r.get(19)?,
        lyrics_size: r.get(20)?,
        lyrics_mtime: r.get(21)?,
    })
}

/// Every membership row across all albums and singles, shaped for export and ordered by album then
/// track number. The export plan groups these by album against the album rows.
pub fn load_export_tracks(conn: &Connection) -> rusqlite::Result<Vec<ExportTrackRow>> {
    let mut stmt = conn.prepare(EXPORT_TRACK_SELECT)?;
    let rows = stmt
        .query_map([], export_track_row_from_sql)?
        .collect::<rusqlite::Result<Vec<_>>>()?;
    Ok(rows)
}

/// Every managed genre membership across the whole library as `(track_id, genre_name)`, ordered by
/// track then position so a track's genres arrive in their display order. The export plan groups
/// these into a per-track list; the deterministic order is what keeps a re-export byte-identical, so
/// this never leans on HashMap iteration order. The join drops any dangling membership whose genre
/// row is gone, though the CASCADE should leave none.
pub fn load_export_track_genres(conn: &Connection) -> rusqlite::Result<Vec<(i64, String)>> {
    let mut stmt = conn.prepare(
        "SELECT tg.track_id, g.name
         FROM track_genres tg
         JOIN genres g ON g.id = tg.genre_id
         ORDER BY tg.track_id, tg.position",
    )?;
    let rows = stmt
        .query_map([], |r| Ok((r.get(0)?, r.get(1)?)))?
        .collect::<rusqlite::Result<Vec<_>>>()?;
    Ok(rows)
}

/// Maps one result row into an AlbumRow. The column order matches ALBUM_SELECT.
fn album_row_from_sql(r: &rusqlite::Row<'_>) -> rusqlite::Result<AlbumRow> {
    Ok(AlbumRow {
        id: r.get(0)?,
        title: r.get(1)?,
        album_artist: r.get(2)?,
        year: r.get(3)?,
        genre: r.get(4)?,
        cover_id: r.get(5)?,
        kind: r.get(6)?,
        track_count: r.get(7)?,
        created_at: r.get(8)?,
        updated_at: r.get(9)?,
    })
}

/// Maps one result row into an AlbumTrackRow. The column order matches ALBUM_TRACK_SELECT.
fn album_track_row_from_sql(r: &rusqlite::Row<'_>) -> rusqlite::Result<AlbumTrackRow> {
    Ok(AlbumTrackRow {
        album_id: r.get(0)?,
        track_id: r.get(1)?,
        source_path: r.get(2)?,
        filename: r.get(3)?,
        duration_secs: r.get(4)?,
        track_no: r.get(5)?,
        disc_no: r.get(6)?,
        raw_title: r.get(7)?,
        raw_artist: r.get(8)?,
        title_override: r.get(9)?,
        artist_override: r.get(10)?,
        has_embedded_cover: r.get(11)?,
        missing_at: r.get(12)?,
        keep_own_cover: r.get(13)?,
        // The flat projection stays genre-free; load_organization attaches the ordered ids from
        // load_track_genre_ids, so an unattached row reads as no genres rather than a wrong list.
        genre_ids: Vec::new(),
    })
}

/// The source path of one track, or None when no row has that id. The create-time cover pre-fill
/// derives a selection's shared folder from these.
pub fn get_track_source_path(conn: &Connection, track_id: i64) -> rusqlite::Result<Option<String>> {
    conn.query_row(
        "SELECT source_path FROM tracks WHERE id = ?1",
        params![track_id],
        |r| r.get(0),
    )
    .map(Some)
    .or_else(|e| match e {
        rusqlite::Error::QueryReturnedNoRows => Ok(None),
        other => Err(other),
    })
}

/// The export path of each given track as `(track_id, path)`: its real-case `display_path`, falling
/// back to the folded `source_path` for a legacy row that never captured one, the way the export
/// planner resolves a track's file. Scopes the read to the requested ids; an empty `track_ids`
/// returns nothing without touching the database. Only present ids come back, so a caller keying a
/// map by id learns which tracks are gone. The filename extractor reads a selection's paths here.
pub fn load_track_export_paths(
    conn: &Connection,
    track_ids: &[i64],
) -> rusqlite::Result<Vec<(i64, String)>> {
    if track_ids.is_empty() {
        return Ok(Vec::new());
    }
    let placeholders = vec!["?"; track_ids.len()].join(", ");
    let sql = format!(
        "SELECT id, COALESCE(display_path, source_path) FROM tracks WHERE id IN ({placeholders})"
    );
    let mut stmt = conn.prepare(&sql)?;
    let rows = stmt
        .query_map(rusqlite::params_from_iter(track_ids.iter()), |r| {
            Ok((r.get(0)?, r.get(1)?))
        })?
        .collect::<rusqlite::Result<Vec<_>>>()?;
    Ok(rows)
}

/// One album with its track count, or None when the id is absent.
pub fn get_album(conn: &Connection, album_id: i64) -> rusqlite::Result<Option<AlbumRow>> {
    let sql = format!("{ALBUM_SELECT} WHERE a.id = ?1 GROUP BY a.id");
    conn.query_row(&sql, params![album_id], album_row_from_sql)
        .map(Some)
        .or_else(|e| match e {
            rusqlite::Error::QueryReturnedNoRows => Ok(None),
            other => Err(other),
        })
}

/// The cover bound to an album, or None when it has none set or the id is absent. The album cover
/// resolves from this first, before falling back to a member track's own art.
pub fn get_album_cover_id(conn: &Connection, album_id: i64) -> rusqlite::Result<Option<i64>> {
    conn.query_row(
        "SELECT cover_id FROM albums WHERE id = ?1",
        params![album_id],
        |r| r.get(0),
    )
    .or_else(|e| match e {
        rusqlite::Error::QueryReturnedNoRows => Ok(None),
        other => Err(other),
    })
}

/// The lowest-numbered member track of an album, or None when it has no members. The album cover
/// falls back to this track's own art when no cover is bound.
pub fn get_album_first_track(conn: &Connection, album_id: i64) -> rusqlite::Result<Option<i64>> {
    conn.query_row(
        "SELECT track_id FROM album_tracks WHERE album_id = ?1 ORDER BY track_no LIMIT 1",
        params![album_id],
        |r| r.get(0),
    )
    .map(Some)
    .or_else(|e| match e {
        rusqlite::Error::QueryReturnedNoRows => Ok(None),
        other => Err(other),
    })
}

/// Every member track of an album as ids in track-number order, or empty when it has none. The
/// same member scan add_album_genre runs inline, exposed as a read the held-lock commands can share
/// when they walk an album's members to reach each one's edit row.
pub fn album_member_track_ids(conn: &Connection, album_id: i64) -> rusqlite::Result<Vec<i64>> {
    let mut stmt =
        conn.prepare("SELECT track_id FROM album_tracks WHERE album_id = ?1 ORDER BY track_no")?;
    let rows = stmt
        .query_map(params![album_id], |r| r.get(0))?
        .collect::<rusqlite::Result<Vec<_>>>()?;
    Ok(rows)
}

/// Every album with its track count, ordered by id. One half of the organize snapshot.
pub fn load_albums(conn: &Connection) -> rusqlite::Result<Vec<AlbumRow>> {
    let sql = format!("{ALBUM_SELECT} GROUP BY a.id ORDER BY a.id");
    let mut stmt = conn.prepare(&sql)?;
    let rows = stmt
        .query_map([], album_row_from_sql)?
        .collect::<rusqlite::Result<Vec<_>>>()?;
    Ok(rows)
}

/// Every membership row across all albums, ordered by album then track number. The other half of
/// the organize snapshot.
pub fn load_album_tracks(conn: &Connection) -> rusqlite::Result<Vec<AlbumTrackRow>> {
    let sql = format!("{ALBUM_TRACK_SELECT} ORDER BY at.album_id, at.track_no, at.track_id");
    let mut stmt = conn.prepare(&sql)?;
    let rows = stmt
        .query_map([], album_track_row_from_sql)?
        .collect::<rusqlite::Result<Vec<_>>>()?;
    Ok(rows)
}

/// Inserts an album of the given `kind` and appends `track_ids` as membership rows in the given
/// order, each disc numbered 1..k on its own, in one transaction, then returns the new row. A single
/// is rejected unless its membership is exactly one track, and an unknown track id rejects the whole
/// create. `cover_id` is the caller's create-time pre-fill (a shared folder cover) or None.
/// `created_at` and `updated_at` both take `now`.
#[allow(clippy::too_many_arguments)]
pub fn create_album(
    conn: &mut Connection,
    title: Option<String>,
    album_artist: Option<String>,
    year: Option<i64>,
    genre: Option<String>,
    cover_id: Option<i64>,
    track_ids: &[i64],
    kind: &str,
    now: i64,
) -> Result<AlbumRow, WriteError> {
    if kind == SINGLE_KIND && track_ids.len() != 1 {
        return Err(WriteError::SingleMember);
    }

    let tx = conn.transaction()?;
    tx.execute(
        "INSERT INTO albums (title, album_artist, year, genre, cover_id, kind, created_at, updated_at)
         VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?7)",
        params![title, album_artist, year, genre, cover_id, kind, now],
    )?;
    let album_id = tx.last_insert_rowid();
    let tracks = track_ids
        .iter()
        .map(|&id| read_incoming(&tx, id)?.ok_or(rusqlite::Error::QueryReturnedNoRows))
        .collect::<rusqlite::Result<Vec<_>>>()?;
    for m in number_per_disc(&tracks, HashMap::new()) {
        insert_album_track(&tx, album_id, m.track_id, m.track_no)?;
    }
    tx.commit()?;

    Ok(get_album(conn, album_id)?.ok_or(rusqlite::Error::QueryReturnedNoRows)?)
}

/// Promotes one loose track into a single: an album-of-one with kind='single', its release fields
/// seeded from the track's effective tags, each edit over its raw tag. Title falls back to the
/// filename stem, so a single always has a name; album_artist falls back to the track artist; year
/// and genre carry over. The single's title is the SONG's title, never the track's album tag.
pub fn create_single(
    conn: &mut Connection,
    track_id: i64,
    now: i64,
) -> Result<AlbumRow, WriteError> {
    let seed = single_seed(conn, track_id)?;
    create_album(
        conn,
        seed.title,
        seed.album_artist,
        seed.year,
        seed.genre,
        None,
        &[track_id],
        SINGLE_KIND,
        now,
    )
}

/// The release-field seeds a new single takes from its track's effective tags.
struct SingleSeed {
    title: Option<String>,
    album_artist: Option<String>,
    year: Option<i64>,
    genre: Option<String>,
}

/// Reads the seed fields for a single, each edit over its raw tag. Every text value is trimmed and a
/// blank one reads as unset, so a cleared edit falls through to the next source. Title falls back to
/// the filename stem so a single is never nameless; album_artist falls back to the track artist, edit
/// first. Genre stays the raw tag: managed genres live in `track_genres`, not `track_edits`.
fn single_seed(conn: &Connection, track_id: i64) -> rusqlite::Result<SingleSeed> {
    conn.query_row(
        "SELECT te.title, t.raw_title, te.album_artist, t.raw_album_artist, te.artist, t.raw_artist,
                te.year, t.raw_year, t.raw_genre, t.filename
         FROM tracks t
         LEFT JOIN track_edits te ON te.track_id = t.id
         WHERE t.id = ?1",
        params![track_id],
        |r| {
            let text = |i: usize| -> rusqlite::Result<Option<String>> { Ok(clean_text(&r.get(i)?)) };
            let filename: String = r.get(9)?;
            Ok(SingleSeed {
                title: text(0)?
                    .or(text(1)?)
                    .or_else(|| Some(filename_stem(&filename))),
                album_artist: text(2)?.or(text(3)?).or(text(4)?).or(text(5)?),
                year: r.get::<_, Option<i64>>(6)?.or(r.get(7)?),
                genre: text(8)?,
            })
        },
    )
}

/// The filename with its final extension dropped, or the whole name when it has none. The fallback
/// title for a single whose track carries no raw title.
fn filename_stem(filename: &str) -> String {
    Path::new(filename)
        .file_stem()
        .map(|s| s.to_string_lossy().into_owned())
        .unwrap_or_else(|| filename.to_string())
}

/// Deletes an album in one transaction. Each playlist entry and pinned item of it first becomes its
/// tracks at its place; then the membership foreign keys CASCADE, so the assignment rows go with it
/// while the track rows themselves stay.
pub fn delete_album(conn: &mut Connection, album_id: i64) -> rusqlite::Result<()> {
    let tx = conn.transaction()?;
    let members = playlist_albums::album_members(&tx, album_id)?;
    album_refs::dissolve_album_refs(&tx, album_id, &members)?;
    tx.execute("DELETE FROM albums WHERE id = ?1", params![album_id])?;
    tx.commit()
}

/// Bumps an album's `updated_at` to now, so a membership or layout change surfaces it in the
/// "updated since" filter the same way a field or cover edit does - a track joining, leaving, or being
/// reordered is a real change to the album. `strftime` stamps epoch seconds the way the migration and
/// the other in-place edits do, keeping the signature clock-free.
fn touch_album(conn: &Connection, album_id: i64) -> rusqlite::Result<()> {
    conn.execute(
        "UPDATE albums SET updated_at = CAST(strftime('%s', 'now') AS INTEGER) WHERE id = ?1",
        params![album_id],
    )?;
    Ok(())
}

/// Move-or-add under single membership: each track already in this album is left untouched; each
/// track elsewhere is unbound from its current album first and keeps its keep-own-cover flag; the rest
/// are appended in the given order, each after the highest position on its own disc in this album. A
/// loose track joins with the container cover. All in one transaction so a half-move can never persist. Both the target album and any album a track moved out of are touched,
/// so the change shows in the date filter.
pub fn add_tracks_to_album(
    conn: &mut Connection,
    album_id: i64,
    track_ids: &[i64],
) -> Result<(), WriteError> {
    let tx = conn.transaction()?;
    if album_kind(&tx, album_id)?.as_deref() == Some(SINGLE_KIND) {
        return Err(WriteError::AddToSingle);
    }
    let mut highest = disc_highest(&tx, album_id)?;
    let mut changed = false;
    let mut sources: std::collections::HashSet<i64> = std::collections::HashSet::new();
    for &track_id in track_ids {
        let keep_own_cover = match membership_album(&tx, track_id)? {
            Some(current) if current == album_id => continue,
            Some(other) => {
                sources.insert(other);
                remove_membership(&tx, track_id)?
            }
            None => false,
        };
        let disc = read_incoming(&tx, track_id)?
            .ok_or(rusqlite::Error::QueryReturnedNoRows)?
            .disc;
        insert_album_track(&tx, album_id, track_id, next_on_disc(&mut highest, disc))?;
        if keep_own_cover {
            tx.execute(
                "UPDATE album_tracks SET keep_own_cover = 1 WHERE track_id = ?1",
                params![track_id],
            )?;
        }
        changed = true;
    }
    if changed {
        touch_album(&tx, album_id)?;
    }
    // Each album a track was pulled out of also changed, so it too rises in the "updated" view.
    for source in sources {
        touch_album(&tx, source)?;
    }
    Ok(tx.commit()?)
}

/// Removes the given tracks' membership rows from one album, in one transaction. Tracks not in the
/// album are silently skipped. The album is touched when anything was actually removed.
pub fn remove_tracks_from_album(
    conn: &mut Connection,
    album_id: i64,
    track_ids: &[i64],
) -> rusqlite::Result<()> {
    let tx = conn.transaction()?;
    let mut removed = false;
    for &track_id in track_ids {
        let n = tx.execute(
            "DELETE FROM album_tracks WHERE album_id = ?1 AND track_id = ?2",
            params![album_id, track_id],
        )?;
        if n > 0 {
            removed = true;
        }
    }
    if removed {
        touch_album(&tx, album_id)?;
    }
    tx.commit()
}

/// Sets one member's placement - its position within its disc and its keep-own-cover flag - and
/// nothing else: `track_edits` is never read or written, so a track's title, artist and disc edits
/// follow it across a move untouched. A None track_no sorts last. A track not in the album matches
/// nothing. The album is touched only when the placement actually changed, the way
/// remove_tracks_from_album touches only on a real removal.
pub fn set_member_placement(
    conn: &mut Connection,
    album_id: i64,
    track_id: i64,
    track_no: Option<i64>,
    keep_own_cover: bool,
) -> rusqlite::Result<()> {
    let tx = conn.transaction()?;
    let changed = tx.execute(
        "UPDATE album_tracks SET track_no = ?1, keep_own_cover = ?2
         WHERE album_id = ?3 AND track_id = ?4
           AND (track_no IS NOT ?1 OR keep_own_cover IS NOT ?2)",
        params![track_no, keep_own_cover, album_id, track_id],
    )?;
    if changed > 0 {
        touch_album(&tx, album_id)?;
    }
    tx.commit()
}

/// Rewrites an album's disc grouping and per-disc numbering in one atomic pass. For each placement,
/// sets the membership position on `album_tracks` and upserts the disc into `track_edits`, keyed on
/// the track alone so it follows the track across an album move. The disc upsert touches only
/// disc_no, leaving title/artist/album/etc. intact, the way set_track_overrides and set_track_edit
/// coexist. A None disc_no clears back to the raw scan through the resolver; a None track_no sorts
/// last. All in one transaction so a disc change and its renumbering are never seen half-applied.
/// `strftime` stamps each edit's `updated_at` the way the migration does.
pub fn set_album_layout(
    conn: &mut Connection,
    album_id: i64,
    placements: &[TrackPlacement],
) -> rusqlite::Result<()> {
    let tx = conn.transaction()?;
    for p in placements {
        tx.execute(
            "UPDATE album_tracks SET track_no = ?1 WHERE album_id = ?2 AND track_id = ?3",
            params![p.track_no, album_id, p.track_id],
        )?;
        tx.execute(
            "INSERT INTO track_edits (track_id, disc_no, updated_at)
             VALUES (?1, ?2, strftime('%s', 'now'))
             ON CONFLICT(track_id) DO UPDATE SET
                 disc_no = excluded.disc_no,
                 updated_at = excluded.updated_at",
            params![p.track_id, p.disc_no],
        )?;
    }
    touch_album(&tx, album_id)?;
    tx.commit()
}

/// Replaces an album's four editable fields with the given values (a None clears its column) and
/// bumps `updated_at`.
pub fn set_album_fields(
    conn: &Connection,
    album_id: i64,
    title: Option<String>,
    album_artist: Option<String>,
    year: Option<i64>,
    genre: Option<String>,
    updated_at: i64,
) -> rusqlite::Result<()> {
    conn.execute(
        "UPDATE albums SET title = ?1, album_artist = ?2, year = ?3, genre = ?4, updated_at = ?5
         WHERE id = ?6",
        params![title, album_artist, year, genre, updated_at, album_id],
    )?;
    Ok(())
}

/// Splits one membership edit across the two layers it now lives in. The title, artist and disc
/// edits upsert into `track_edits`, keyed on the track alone so they follow it across an album move;
/// `track_no` stays the membership position on `album_tracks`, since numbering is not an edit. A
/// None clears its column (title/artist/disc then fall back to the raw scan through the resolver, a
/// null track_no sorts last). The raw source cache on the track is never touched. Both writes run in
/// one transaction so a half-applied edit is never visible, and `strftime` stamps the edit's
/// `updated_at` the way the migration does, keeping the signature free of a clock parameter.
pub fn set_track_overrides(
    conn: &Connection,
    album_id: i64,
    track_id: i64,
    title_override: Option<String>,
    artist_override: Option<String>,
    track_no: Option<i64>,
    disc_no: Option<i64>,
) -> rusqlite::Result<()> {
    let tx = conn.unchecked_transaction()?;
    tx.execute(
        "INSERT INTO track_edits (track_id, title, artist, disc_no, updated_at)
         VALUES (?1, ?2, ?3, ?4, strftime('%s', 'now'))
         ON CONFLICT(track_id) DO UPDATE SET
             title = excluded.title,
             artist = excluded.artist,
             disc_no = excluded.disc_no,
             updated_at = excluded.updated_at",
        params![track_id, title_override, artist_override, disc_no],
    )?;
    tx.execute(
        "UPDATE album_tracks SET track_no = ?1 WHERE album_id = ?2 AND track_id = ?3",
        params![track_no, album_id, track_id],
    )?;
    tx.commit()
}

/// The Files-view full edit of one track: a full-set upsert of all six value columns on
/// `track_edits`, keyed on the track alone. A None clears its column, so an edit falls back to the
/// raw scan through the resolver. Unlike set_track_overrides, this owns album/album_artist/year too
/// and never touches `album_tracks`: it edits a loose track just as well as a member, and numbering
/// is not part of a metadata edit. The two writers of `track_edits` coexist by design - the album
/// drawer's set_track_overrides updates only title/artist/disc and leaves album/album_artist/year
/// intact, while this Files-view edit sets the whole row. `strftime` stamps `updated_at` the way the
/// migration does, keeping the signature free of a clock parameter.
#[allow(clippy::too_many_arguments)]
pub fn set_track_edit(
    conn: &Connection,
    track_id: i64,
    title: Option<String>,
    artist: Option<String>,
    album: Option<String>,
    album_artist: Option<String>,
    year: Option<i64>,
    disc_no: Option<i64>,
) -> rusqlite::Result<()> {
    conn.execute(
        "INSERT INTO track_edits (track_id, title, artist, album, album_artist, year, disc_no, updated_at)
         VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, strftime('%s', 'now'))
         ON CONFLICT(track_id) DO UPDATE SET
             title = excluded.title,
             artist = excluded.artist,
             album = excluded.album,
             album_artist = excluded.album_artist,
             year = excluded.year,
             disc_no = excluded.disc_no,
             updated_at = excluded.updated_at",
        params![track_id, title, artist, album, album_artist, year, disc_no],
    )?;
    Ok(())
}

/// Hydrates the Files-view editor for one track: its raw edit-layer overrides beside its ordered
/// genres. The `track_edits` row supplies the value fields, all None when the track has no row (a
/// pristine track); the genres come from `track_genres` in position order, empty when it carries
/// none. These are the raw edit values, not resolved against the raw scan - the frontend holds raw
/// already and resolves for display itself.
pub fn get_track_edit(conn: &Connection, track_id: i64) -> rusqlite::Result<TrackEdit> {
    let edit = conn
        .query_row(
            "SELECT title, artist, album, album_artist, year, disc_no
             FROM track_edits WHERE track_id = ?1",
            params![track_id],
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
        .map(Some)
        .or_else(|e| match e {
            rusqlite::Error::QueryReturnedNoRows => Ok(None),
            other => Err(other),
        })?;
    let (title, artist, album, album_artist, year, disc_no) =
        edit.unwrap_or((None, None, None, None, None, None));

    let mut stmt =
        conn.prepare("SELECT genre_id FROM track_genres WHERE track_id = ?1 ORDER BY position")?;
    let genre_ids = stmt
        .query_map(params![track_id], |r| r.get(0))?
        .collect::<rusqlite::Result<Vec<i64>>>()?;

    Ok(TrackEdit {
        title,
        artist,
        album,
        album_artist,
        year,
        disc_no,
        genre_ids,
    })
}

/// Resolves one track's display title and artist for a now-playing surface: the edit-layer value
/// over the raw scan value, each None when neither layer holds one. The edits live on `track_edits`,
/// so both fields coalesce the left join over `tracks`, exactly as the read path resolves them.
pub fn get_track_display(conn: &Connection, track_id: i64) -> rusqlite::Result<TrackDisplay> {
    conn.query_row(
        "SELECT COALESCE(te.title, t.raw_title), COALESCE(te.artist, t.raw_artist)
         FROM tracks t
         LEFT JOIN track_edits te ON te.track_id = t.id
         WHERE t.id = ?1",
        params![track_id],
        |r| {
            Ok(TrackDisplay {
                title: r.get(0)?,
                artist: r.get(1)?,
            })
        },
    )
}

/// Binds a cover to an album and bumps `updated_at`. The cover row is written through upsert_cover
/// first, exactly as a folder cover is.
pub fn set_album_cover(
    conn: &Connection,
    album_id: i64,
    cover_id: i64,
    updated_at: i64,
) -> rusqlite::Result<()> {
    cover_bindings::drop_kept_art(conn, "album_id", &album_id)?;
    conn.execute(
        "UPDATE albums SET cover_id = ?1, updated_at = ?2 WHERE id = ?3",
        params![cover_id, updated_at, album_id],
    )?;
    Ok(())
}

/// Clears an album's bound cover back to none and bumps `updated_at`. Unlike a playlist, an album
/// then falls back to a member track's art on both display and export, so a cleared cover leaves the
/// album covered by its members rather than art-less. The album analog of remove_playlist_cover.
pub fn remove_album_cover(
    conn: &Connection,
    album_id: i64,
    updated_at: i64,
) -> rusqlite::Result<()> {
    cover_bindings::drop_kept_art(conn, "album_id", &album_id)?;
    conn.execute(
        "UPDATE albums SET cover_id = NULL, updated_at = ?1 WHERE id = ?2",
        params![updated_at, album_id],
    )?;
    Ok(())
}

/// Sets the keep-own-cover flag on the given memberships of one album in a single transaction. A
/// flagged membership embeds the track's own embedded/adjacent art on export instead of the album
/// cover, falling back to the album cover when the track has none. Scoped to `album_id` so it never
/// touches the same track's membership in another album; a track_id not in this album matches nothing.
pub fn set_track_keep_own_cover(
    conn: &mut Connection,
    album_id: i64,
    track_ids: &[i64],
    value: bool,
) -> rusqlite::Result<()> {
    let tx = conn.transaction()?;
    for &track_id in track_ids {
        tx.execute(
            "UPDATE album_tracks SET keep_own_cover = ?1 WHERE album_id = ?2 AND track_id = ?3",
            params![value, album_id, track_id],
        )?;
    }
    tx.commit()
}

/// Appends one membership row with an explicit position. Private to the album writers, which own
/// the numbering.
fn insert_album_track(
    conn: &Connection,
    album_id: i64,
    track_id: i64,
    track_no: i64,
) -> rusqlite::Result<()> {
    conn.execute(
        "INSERT INTO album_tracks (album_id, track_id, track_no)
         VALUES (?1, ?2, ?3)",
        params![album_id, track_id, track_no],
    )?;
    Ok(())
}

/// The kind of an album ('album' or 'single'), or None when the id is absent. The add-to-album
/// writer reads it to reject appending to a single.
fn album_kind(conn: &Connection, album_id: i64) -> rusqlite::Result<Option<String>> {
    conn.query_row(
        "SELECT kind FROM albums WHERE id = ?1",
        params![album_id],
        |r| r.get(0),
    )
    .map(Some)
    .or_else(|e| match e {
        rusqlite::Error::QueryReturnedNoRows => Ok(None),
        other => Err(other),
    })
}

/// The album a track currently belongs to, or None when it is loose. UNIQUE(track_id) guarantees
/// at most one.
pub fn membership_album(conn: &Connection, track_id: i64) -> rusqlite::Result<Option<i64>> {
    conn.prepare_cached("SELECT album_id FROM album_tracks WHERE track_id = ?1")?
        .query_row(params![track_id], |r| r.get(0))
        .map(Some)
        .or_else(|e| match e {
            rusqlite::Error::QueryReturnedNoRows => Ok(None),
            other => Err(other),
        })
}

/// Unbinds a track from whatever album holds it and returns the keep-own-cover flag it carried, so a
/// move can carry it over. False when the track was loose.
fn remove_membership(conn: &Connection, track_id: i64) -> rusqlite::Result<bool> {
    let keep_own_cover = conn
        .prepare_cached("SELECT keep_own_cover FROM album_tracks WHERE track_id = ?1")?
        .query_row(params![track_id], |r| r.get(0))
        .or_else(|e| match e {
            rusqlite::Error::QueryReturnedNoRows => Ok(false),
            other => Err(other),
        })?;
    conn.prepare_cached("DELETE FROM album_tracks WHERE track_id = ?1")?
        .execute(params![track_id])?;
    Ok(keep_own_cover)
}

// ---- Playlists ----

// The playlist projection with its live track count: its track slots plus the members of every album
// entry, missing files included. One row per playlist with no GROUP BY; callers append a WHERE for a
// single playlist or the ORDER BY.
const PLAYLIST_SELECT: &str = "
    SELECT p.id, p.name, p.description, p.cover_id, p.created_at, p.updated_at,
           (SELECT COUNT(*) FROM playlist_tracks s
            WHERE s.playlist_id = p.id AND s.track_id IS NOT NULL)
         + (SELECT COUNT(*) FROM playlist_tracks s JOIN album_tracks m ON m.album_id = s.album_id
            WHERE s.playlist_id = p.id) AS track_count
    FROM playlists p";

// The slot projection: the source fields joined from `tracks` beside the edit-layer title/artist from
// `track_edits`, keyed on the track, plus the slot id and its position. The slot `id` is the row's
// identity, not the track_id, so a track sitting in the playlist twice is two rows here. Album entries
// are left out. Mirrors ALBUM_TRACK_SELECT minus the album fields, plus the slot id, playlist_id and
// position. Callers append the ORDER BY.
const PLAYLIST_TRACK_SELECT: &str = "
    SELECT pt.id, pt.playlist_id, pt.track_id, pt.position,
           t.source_path, t.display_path, t.filename, t.duration_secs,
           t.raw_title, t.raw_artist, te.title, te.artist, t.missing_at
    FROM playlist_tracks pt
    JOIN tracks t ON t.id = pt.track_id
    LEFT JOIN track_edits te ON te.track_id = pt.track_id
    WHERE pt.track_id IS NOT NULL";

/// Maps one result row into a PlaylistRow. The column order matches PLAYLIST_SELECT.
fn playlist_row_from_sql(r: &rusqlite::Row<'_>) -> rusqlite::Result<PlaylistRow> {
    Ok(PlaylistRow {
        id: r.get(0)?,
        name: r.get(1)?,
        description: r.get(2)?,
        cover_id: r.get(3)?,
        created_at: r.get(4)?,
        updated_at: r.get(5)?,
        track_count: r.get(6)?,
    })
}

/// Maps one result row into a PlaylistTrackRow. The column order matches PLAYLIST_TRACK_SELECT.
fn playlist_track_row_from_sql(r: &rusqlite::Row<'_>) -> rusqlite::Result<PlaylistTrackRow> {
    Ok(PlaylistTrackRow {
        id: r.get(0)?,
        playlist_id: r.get(1)?,
        track_id: r.get(2)?,
        position: r.get(3)?,
        source_path: r.get(4)?,
        display_path: r.get(5)?,
        filename: r.get(6)?,
        duration_secs: r.get(7)?,
        raw_title: r.get(8)?,
        raw_artist: r.get(9)?,
        title: r.get(10)?,
        artist: r.get(11)?,
        missing_at: r.get(12)?,
    })
}

/// One playlist with its track count, or None when the id is absent. The single-row twin of
/// load_playlists, so a writer can hand back the full row it just created.
fn get_playlist(conn: &Connection, playlist_id: i64) -> rusqlite::Result<Option<PlaylistRow>> {
    let sql = format!("{PLAYLIST_SELECT} WHERE p.id = ?1");
    conn.query_row(&sql, params![playlist_id], playlist_row_from_sql)
        .map(Some)
        .or_else(|e| match e {
            rusqlite::Error::QueryReturnedNoRows => Ok(None),
            other => Err(other),
        })
}

/// The load-all playlist snapshot: every playlist with its track count, ordered by creation, every
/// track slot across them via PLAYLIST_TRACK_SELECT, and every album entry. Slots and entries are
/// ordered by playlist, position, then slot id, the order a playlist plays in. The frontend hydrates
/// its playlist state from this in one call.
pub fn load_playlists(conn: &Connection) -> rusqlite::Result<PlaylistSnapshot> {
    let playlists = {
        let sql = format!("{PLAYLIST_SELECT} ORDER BY p.created_at, p.id");
        let mut stmt = conn.prepare(&sql)?;
        let rows = stmt
            .query_map([], playlist_row_from_sql)?
            .collect::<rusqlite::Result<Vec<_>>>()?;
        rows
    };
    let tracks = {
        let sql = format!("{PLAYLIST_TRACK_SELECT} ORDER BY pt.playlist_id, pt.position, pt.id");
        let mut stmt = conn.prepare(&sql)?;
        let rows = stmt
            .query_map([], playlist_track_row_from_sql)?
            .collect::<rusqlite::Result<Vec<_>>>()?;
        rows
    };
    let album_entries = {
        let mut stmt = conn.prepare(
            "SELECT id, playlist_id, album_id, position, keep_order FROM playlist_tracks
             WHERE album_id IS NOT NULL ORDER BY playlist_id, position, id",
        )?;
        let rows = stmt
            .query_map([], |r| {
                Ok(PlaylistAlbumEntryRow {
                    id: r.get(0)?,
                    playlist_id: r.get(1)?,
                    album_id: r.get(2)?,
                    position: r.get(3)?,
                    keep_order: r.get(4)?,
                })
            })?
            .collect::<rusqlite::Result<Vec<_>>>()?;
        rows
    };
    Ok(PlaylistSnapshot {
        playlists,
        tracks,
        album_entries,
    })
}

/// One track a playlist plays, shaped for export: the real-case source and extension, the duration for
/// the #EXTINF line, the presence stamp, and the fields the m3u snapshot and the Unsorted container
/// read. The title/artist edits land in the override fields and resolve through `resolve.rs`, exactly
/// as the album export does. The album/album_artist/year edits ride along beside the track's own raw
/// scan value, so a loose track dropped into the Unsorted bag keeps its resolved release tags.
/// `in_album` says whether the track belongs to an album (a LEFT JOIN, so a loose track reads false): a
/// member is exported through the library plan, a loose track through the Unsorted container.
/// Purpose-built because a playlist track is not scoped to an album the way ExportTrackRow is.
#[derive(Debug, Clone)]
pub struct PlaylistExportRow {
    pub track_id: i64,
    pub display_path: Option<String>,
    pub source_path: String,
    pub ext: String,
    pub size_bytes: i64,
    pub mtime: i64,
    pub duration_secs: Option<f64>,
    pub missing_at: Option<i64>,
    pub raw_title: Option<String>,
    pub raw_artist: Option<String>,
    pub title_override: Option<String>,
    pub artist_override: Option<String>,
    pub album_override: Option<String>,
    pub album_artist_override: Option<String>,
    pub year_override: Option<i64>,
    pub raw_album: Option<String>,
    pub raw_album_artist: Option<String>,
    pub raw_year: Option<i64>,
    pub in_album: bool,
    pub has_embedded: bool,
    // The `.lrc` beside the file as the last scan saw it; both None when there is none.
    pub lyrics_size: Option<i64>,
    pub lyrics_mtime: Option<i64>,
    // The cover the user assigned to this track, if any; a loose track carries it into the Unsorted bag.
    pub own_cover_id: Option<i64>,
}

// The playlist export projection of one track: its source cache and edit layer, plus a LEFT JOIN to
// its album so `a.id IS NOT NULL` flags membership - a member routes through the library plan, a
// loose track into the Unsorted bag.
const PLAYLIST_EXPORT_SELECT: &str = "
    SELECT t.id,
           t.display_path, t.source_path, t.ext, t.duration_secs, t.missing_at,
           t.raw_title, t.raw_artist,
           te.title, te.artist, te.album, te.album_artist, te.year,
           t.raw_album, t.raw_album_artist, t.raw_year,
           a.id IS NOT NULL, t.has_embedded_cover, t.size_bytes, t.mtime,
           t.lyrics_sidecar_size, t.lyrics_sidecar_mtime, tc.cover_id
    FROM tracks t
    LEFT JOIN track_edits te ON te.track_id = t.id
    LEFT JOIN track_covers tc ON tc.track_id = t.id
    LEFT JOIN album_tracks am ON am.track_id = t.id
    LEFT JOIN albums a ON a.id = am.album_id
    WHERE t.id = ?1";

/// Maps one result row into a PlaylistExportRow. The column order matches PLAYLIST_EXPORT_SELECT.
fn playlist_export_row_from_sql(r: &rusqlite::Row<'_>) -> rusqlite::Result<PlaylistExportRow> {
    Ok(PlaylistExportRow {
        track_id: r.get(0)?,
        display_path: r.get(1)?,
        source_path: r.get(2)?,
        ext: r.get(3)?,
        duration_secs: r.get(4)?,
        missing_at: r.get(5)?,
        raw_title: r.get(6)?,
        raw_artist: r.get(7)?,
        title_override: r.get(8)?,
        artist_override: r.get(9)?,
        album_override: r.get(10)?,
        album_artist_override: r.get(11)?,
        year_override: r.get(12)?,
        raw_album: r.get(13)?,
        raw_album_artist: r.get(14)?,
        raw_year: r.get(15)?,
        in_album: r.get(16)?,
        has_embedded: r.get::<_, Option<bool>>(17)? == Some(true),
        size_bytes: r.get(18)?,
        mtime: r.get(19)?,
        lyrics_size: r.get(20)?,
        lyrics_mtime: r.get(21)?,
        own_cover_id: r.get(22)?,
    })
}

/// Every track one playlist plays, shaped for export and in play order: the playlist_expanded order,
/// so an album entry exports as its members. The playlist export plan resolves each track's tags from
/// these rows.
pub fn load_playlist_export_tracks(
    conn: &Connection,
    playlist_id: i64,
) -> rusqlite::Result<Vec<PlaylistExportRow>> {
    let mut stmt = conn.prepare(PLAYLIST_EXPORT_SELECT)?;
    let mut by_track: HashMap<i64, PlaylistExportRow> = HashMap::new();
    let mut rows = Vec::new();
    for slot in playlist_expanded(conn, playlist_id)? {
        let row = match by_track.get(&slot.track_id) {
            Some(row) => row.clone(),
            None => {
                let row = stmt.query_row(params![slot.track_id], playlist_export_row_from_sql)?;
                by_track.insert(slot.track_id, row.clone());
                row
            }
        };
        rows.push(row);
    }
    Ok(rows)
}

/// One playlist's name, or None when the playlist is absent or its name is unset. The name feeds the
/// bundled playlist filename an export writes; an empty playlist still has one, so it is read apart
/// from the slot rows.
pub fn playlist_name(conn: &Connection, playlist_id: i64) -> rusqlite::Result<Option<String>> {
    conn.query_row(
        "SELECT name FROM playlists WHERE id = ?1",
        params![playlist_id],
        |r| r.get::<_, Option<String>>(0),
    )
    .or_else(|e| match e {
        rusqlite::Error::QueryReturnedNoRows => Ok(None),
        other => Err(other),
    })
}

/// One playlist's description, or None when unset or the playlist is absent. The rich m3u8 export
/// writes it as its `#DESCRIPTION` directive; read apart from the slot rows, the blurb twin of
/// playlist_name.
pub fn playlist_description(
    conn: &Connection,
    playlist_id: i64,
) -> rusqlite::Result<Option<String>> {
    conn.query_row(
        "SELECT description FROM playlists WHERE id = ?1",
        params![playlist_id],
        |r| r.get::<_, Option<String>>(0),
    )
    .or_else(|e| match e {
        rusqlite::Error::QueryReturnedNoRows => Ok(None),
        other => Err(other),
    })
}

/// Creates an empty playlist with an optional name, both timestamps taking `now`, and returns the
/// fresh row (its slot count is 0).
pub fn create_playlist(
    conn: &Connection,
    name: Option<String>,
    now: i64,
) -> rusqlite::Result<PlaylistRow> {
    conn.execute(
        "INSERT INTO playlists (name, created_at, updated_at) VALUES (?1, ?2, ?2)",
        params![name, now],
    )?;
    let id = conn.last_insert_rowid();
    get_playlist(conn, id)?.ok_or(rusqlite::Error::QueryReturnedNoRows)
}

/// Renames a playlist (a None clears its name back to unset) and bumps `updated_at`.
pub fn rename_playlist(
    conn: &Connection,
    id: i64,
    name: Option<String>,
    now: i64,
) -> rusqlite::Result<()> {
    conn.execute(
        "UPDATE playlists SET name = ?1, updated_at = ?2 WHERE id = ?3",
        params![name, now, id],
    )?;
    Ok(())
}

/// Sets a playlist's description (a None clears it back to unset) and bumps `updated_at`. The blurb
/// twin of rename_playlist.
pub fn set_playlist_description(
    conn: &Connection,
    id: i64,
    description: Option<String>,
    now: i64,
) -> rusqlite::Result<()> {
    conn.execute(
        "UPDATE playlists SET description = ?1, updated_at = ?2 WHERE id = ?3",
        params![description, now, id],
    )?;
    Ok(())
}

/// Binds a cover to a playlist and bumps `updated_at`. The cover row is written through upsert_cover
/// first, exactly as an album cover is. The playlist analog of set_album_cover.
pub fn set_playlist_cover(
    conn: &Connection,
    id: i64,
    cover_id: i64,
    updated_at: i64,
) -> rusqlite::Result<()> {
    cover_bindings::drop_kept_art(conn, "playlist_id", &id)?;
    conn.execute(
        "UPDATE playlists SET cover_id = ?1, updated_at = ?2 WHERE id = ?3",
        params![cover_id, updated_at, id],
    )?;
    Ok(())
}

/// Clears a playlist's bound cover back to none and bumps `updated_at`. Unlike an album, a playlist
/// has no member fallback, so a cleared cover leaves it with nothing rather than a member's art.
pub fn remove_playlist_cover(conn: &Connection, id: i64, now: i64) -> rusqlite::Result<()> {
    cover_bindings::drop_kept_art(conn, "playlist_id", &id)?;
    conn.execute(
        "UPDATE playlists SET cover_id = NULL, updated_at = ?1 WHERE id = ?2",
        params![now, id],
    )?;
    Ok(())
}

/// The cover bound to a playlist, or None when it has none set or the id is absent. The playlist
/// cover resolves from this alone - there is no member-track fallback. Mirrors get_album_cover_id.
pub fn get_playlist_cover_id(conn: &Connection, playlist_id: i64) -> rusqlite::Result<Option<i64>> {
    conn.query_row(
        "SELECT cover_id FROM playlists WHERE id = ?1",
        params![playlist_id],
        |r| r.get(0),
    )
    .or_else(|e| match e {
        rusqlite::Error::QueryReturnedNoRows => Ok(None),
        other => Err(other),
    })
}

/// Deletes a playlist. Its slots CASCADE away; the track rows themselves stay.
pub fn delete_playlist(conn: &Connection, id: i64) -> rusqlite::Result<()> {
    conn.execute("DELETE FROM playlists WHERE id = ?1", params![id])?;
    Ok(())
}

/// Appends each track in `track_ids` as a new slot after the playlist's current last position, in the
/// given order, in one transaction. A track already in the playlist is appended again, not skipped -
/// duplicates are the whole point, and each occurrence is its own slot. Bumps `updated_at` to `now`.
pub fn add_tracks_to_playlist(
    conn: &mut Connection,
    playlist_id: i64,
    track_ids: &[i64],
    now: i64,
) -> rusqlite::Result<()> {
    let tx = conn.transaction()?;
    let mut next: i64 = tx.query_row(
        "SELECT COALESCE(MAX(position), 0) FROM playlist_tracks WHERE playlist_id = ?1",
        params![playlist_id],
        |r| r.get(0),
    )?;
    for &track_id in track_ids {
        next += 1;
        tx.execute(
            "INSERT INTO playlist_tracks (playlist_id, track_id, position) VALUES (?1, ?2, ?3)",
            params![playlist_id, track_id, next],
        )?;
    }
    tx.execute(
        "UPDATE playlists SET updated_at = ?1 WHERE id = ?2",
        params![now, playlist_id],
    )?;
    tx.commit()
}

/// Removes slots by their slot id, in one transaction, bumping the `updated_at` of every playlist that
/// owned one. The bump runs before the delete, while the slots still resolve their parents. Remaining
/// slots keep their positions - gaps are fine, the order-by-position read tolerates them. `strftime`
/// stamps the bump the way the edit-layer writers do, keeping the signature free of a clock parameter.
pub fn remove_playlist_slots(conn: &mut Connection, slot_ids: &[i64]) -> rusqlite::Result<()> {
    if slot_ids.is_empty() {
        return Ok(());
    }
    let placeholders = vec!["?"; slot_ids.len()].join(", ");
    let tx = conn.transaction()?;
    tx.execute(
        &format!(
            "UPDATE playlists SET updated_at = strftime('%s', 'now')
             WHERE id IN (SELECT DISTINCT playlist_id FROM playlist_tracks WHERE id IN ({placeholders}))"
        ),
        rusqlite::params_from_iter(slot_ids.iter()),
    )?;
    tx.execute(
        &format!("DELETE FROM playlist_tracks WHERE id IN ({placeholders})"),
        rusqlite::params_from_iter(slot_ids.iter()),
    )?;
    tx.commit()
}

/// Rewrites a playlist's slot order: assigns position 1..N to `ordered_slot_ids` in the given order,
/// scoped to `playlist_id` so a stray slot from another playlist is ignored, in one transaction so no
/// intermediate numbering is ever visible. Keyed on the slot id, not the track_id, since a duplicated
/// track has two slots that must order independently. Bumps `updated_at` to `now`.
pub fn set_playlist_order(
    conn: &mut Connection,
    playlist_id: i64,
    ordered_slot_ids: &[i64],
    now: i64,
) -> rusqlite::Result<()> {
    let tx = conn.transaction()?;
    for (i, &slot_id) in ordered_slot_ids.iter().enumerate() {
        tx.execute(
            "UPDATE playlist_tracks SET position = ?1 WHERE id = ?2 AND playlist_id = ?3",
            params![(i as i64) + 1, slot_id, playlist_id],
        )?;
    }
    tx.execute(
        "UPDATE playlists SET updated_at = ?1 WHERE id = ?2",
        params![now, playlist_id],
    )?;
    tx.commit()
}

// ---- Plays ----

// The most-played score weights a full play (to the end) above a partial (past halfway). One named
// constant so the bias is trivially tunable; a partial always counts 1.
const COMPLETED_PLAY_WEIGHT: i64 = 2;

/// Records one counted listen: an append-only event stamped with the current unix second and the local
/// offset from UTC, carrying the listen's own detail from the report. `completed` is true for a full
/// play to the end, false for a manual end past the halfway mark. The play-log listener calls this off
/// the engine thread; a negative ad-hoc id is guarded out before it reaches here, so it never violates
/// the plays foreign key.
pub fn insert_play(conn: &Connection, play: &PlayReport) -> rusqlite::Result<()> {
    let (source_kind, source_id) = listening::source_columns(play.from);
    conn.execute(
        &format!(
            "INSERT INTO plays (track_id, played_at, completed, started_at, listened_secs, tz_offset_min,
                                source_kind, source_id, shuffled, visualizer_kind, karaoke_secs)
             VALUES (?1, ?2, ?3, ?4, ?5, {}, ?6, ?7, ?8, ?9, ?10)",
            listening::TZ_OFFSET_SQL
        ),
        params![
            play.track_id,
            now_unix(),
            play.completed,
            play.started_at,
            play.listened_secs,
            source_kind,
            source_id,
            play.shuffled,
            play.visualizer_kind,
            play.karaoke_secs
        ],
    )?;
    Ok(())
}

/// Clears play history in one transaction: `Some(id)` drops that track's plays, skips and rating events,
/// `None` empties all three logs and stamps the reset, so a later count knows where the log restarts. The
/// reset stamps themselves stay, and so do the current hearts and stars. The reset utility behind the
/// play-history command.
pub fn reset_plays(conn: &Connection, track_id: Option<i64>) -> rusqlite::Result<()> {
    let tx = conn.unchecked_transaction()?;
    match track_id {
        Some(id) => {
            for table in ["plays", "skips", "rating_events"] {
                tx.execute(
                    &format!("DELETE FROM {table} WHERE track_id = ?1"),
                    params![id],
                )?;
            }
        }
        None => {
            tx.execute_batch("DELETE FROM plays; DELETE FROM skips; DELETE FROM rating_events;")?;
            listening::insert_play_reset(&tx, now_unix())?;
        }
    }
    tx.commit()
}

/// The most recently played tracks, most recent first, one entry per track: its latest listen orders
/// it. `limit` caps the list. Returns ids only - the frontend already holds every TrackRow and hydrates
/// from its store.
pub fn get_recently_played(conn: &Connection, limit: i64) -> rusqlite::Result<Vec<i64>> {
    let mut stmt = conn.prepare(
        "SELECT track_id FROM plays GROUP BY track_id ORDER BY MAX(played_at) DESC LIMIT ?1",
    )?;
    let rows = stmt
        .query_map(params![limit], |r| r.get(0))?
        .collect::<rusqlite::Result<Vec<_>>>()?;
    Ok(rows)
}

/// The most played tracks by a weighted score, highest first, one entry per track. A full play scores
/// COMPLETED_PLAY_WEIGHT, a partial 1; a score tie breaks on the most recent listen. `since` (unix
/// seconds) windows the count to plays at or after it, or None for all-time. Returns ids only.
pub fn get_most_played(
    conn: &Connection,
    limit: i64,
    since: Option<i64>,
) -> rusqlite::Result<Vec<i64>> {
    let where_clause = if since.is_some() {
        " WHERE played_at >= ?"
    } else {
        ""
    };
    let sql = format!(
        "SELECT track_id, SUM(CASE WHEN completed THEN {COMPLETED_PLAY_WEIGHT} ELSE 1 END) AS score \
         FROM plays{where_clause} \
         GROUP BY track_id ORDER BY score DESC, MAX(played_at) DESC LIMIT ?"
    );
    // The optional `since` binds first, then the limit, so anonymous placeholders stay in order.
    let mut binds: Vec<i64> = Vec::new();
    if let Some(s) = since {
        binds.push(s);
    }
    binds.push(limit);
    let mut stmt = conn.prepare(&sql)?;
    let rows = stmt
        .query_map(rusqlite::params_from_iter(binds.iter()), |r| r.get(0))?
        .collect::<rusqlite::Result<Vec<_>>>()?;
    Ok(rows)
}

/// The deduped last-play list for the History surface: one row per track, its latest play newest
/// first, each row carrying that latest stamp, the raw play count, and how many plays ran to the end.
/// `limit` caps the list when `Some`; `None` returns the whole history. Unlike `get_recently_played`
/// this returns full rows, since the History grid shows the last-played stamp beside the track.
pub fn get_recently_played_rows(
    conn: &Connection,
    limit: Option<i64>,
) -> rusqlite::Result<Vec<HistoryRow>> {
    let limit_clause = if limit.is_some() { " LIMIT ?" } else { "" };
    let sql = format!(
        "SELECT track_id, MAX(played_at) AS last_played_at, COUNT(*) AS play_count, \
         SUM(completed) AS completed_count \
         FROM plays GROUP BY track_id ORDER BY last_played_at DESC{limit_clause}"
    );
    let mut binds: Vec<i64> = Vec::new();
    if let Some(l) = limit {
        binds.push(l);
    }
    let mut stmt = conn.prepare(&sql)?;
    let rows = stmt
        .query_map(rusqlite::params_from_iter(binds.iter()), |r| {
            Ok(HistoryRow {
                track_id: r.get(0)?,
                last_played_at: r.get(1)?,
                play_count: r.get(2)?,
                completed_count: r.get(3)?,
            })
        })?
        .collect::<rusqlite::Result<Vec<_>>>()?;
    Ok(rows)
}

/// The raw play-count ranking for the History surface: one row per track, most plays first, a count
/// tie broken by the most recent play. `since` (unix seconds) windows the count to plays at or after
/// it, so the ranking and each count reflect only that window, or None for all-time. `limit` caps the
/// list when `Some`; `None` returns the whole history. Ordered by the raw COUNT, not the completed-
/// weighted score the Home most-played preview uses.
pub fn get_most_played_rows(
    conn: &Connection,
    limit: Option<i64>,
    since: Option<i64>,
) -> rusqlite::Result<Vec<HistoryRow>> {
    let where_clause = if since.is_some() { " WHERE played_at >= ?" } else { "" };
    let limit_clause = if limit.is_some() { " LIMIT ?" } else { "" };
    let sql = format!(
        "SELECT track_id, COUNT(*) AS play_count, MAX(played_at) AS last_played_at, \
         SUM(completed) AS completed_count \
         FROM plays{where_clause} \
         GROUP BY track_id ORDER BY play_count DESC, last_played_at DESC{limit_clause}"
    );
    // The optional `since` binds first, then the limit, so anonymous placeholders stay in order.
    let mut binds: Vec<i64> = Vec::new();
    if let Some(s) = since {
        binds.push(s);
    }
    if let Some(l) = limit {
        binds.push(l);
    }
    let mut stmt = conn.prepare(&sql)?;
    let rows = stmt
        .query_map(rusqlite::params_from_iter(binds.iter()), |r| {
            Ok(HistoryRow {
                track_id: r.get(0)?,
                play_count: r.get(1)?,
                last_played_at: r.get(2)?,
                completed_count: r.get(3)?,
            })
        })?
        .collect::<rusqlite::Result<Vec<_>>>()?;
    Ok(rows)
}

/// Tracks played at least `min_plays` times whose latest play is strictly before `before` (unix
/// seconds), most plays first, a count tie broken by the latest play. `limit` caps the list.
pub fn get_rediscover_rows(
    conn: &Connection,
    min_plays: i64,
    before: i64,
    limit: i64,
) -> rusqlite::Result<Vec<HistoryRow>> {
    let mut stmt = conn.prepare(
        "SELECT track_id, COUNT(*) AS play_count, MAX(played_at) AS last_played_at, \
         SUM(completed) AS completed_count \
         FROM plays GROUP BY track_id \
         HAVING COUNT(*) >= ?1 AND MAX(played_at) < ?2 \
         ORDER BY play_count DESC, last_played_at DESC LIMIT ?3",
    )?;
    let rows = stmt
        .query_map(params![min_plays, before, limit], |r| {
            Ok(HistoryRow {
                track_id: r.get(0)?,
                play_count: r.get(1)?,
                last_played_at: r.get(2)?,
                completed_count: r.get(3)?,
            })
        })?
        .collect::<rusqlite::Result<Vec<_>>>()?;
    Ok(rows)
}

/// The raw play-log timeline for the History surface: every play newest first, one row per listen, not
/// deduped - a track repeats once per play. `limit` caps the list when `Some`; `None` returns the whole
/// log. The `plays.id` rides along as `play_id`, so each repeat keys distinctly on the frontend. The id
/// breaks a same-second tie, since it rises with insert order.
pub fn get_play_timeline(conn: &Connection, limit: Option<i64>) -> rusqlite::Result<Vec<PlayEvent>> {
    let limit_clause = if limit.is_some() { " LIMIT ?" } else { "" };
    let sql = format!(
        "SELECT id, track_id, played_at, completed \
         FROM plays ORDER BY played_at DESC, id DESC{limit_clause}"
    );
    let mut binds: Vec<i64> = Vec::new();
    if let Some(l) = limit {
        binds.push(l);
    }
    let mut stmt = conn.prepare(&sql)?;
    let rows = stmt
        .query_map(rusqlite::params_from_iter(binds.iter()), |r| {
            Ok(PlayEvent {
                play_id: r.get(0)?,
                track_id: r.get(1)?,
                played_at: r.get(2)?,
                completed: r.get(3)?,
            })
        })?
        .collect::<rusqlite::Result<Vec<_>>>()?;
    Ok(rows)
}

/// Whole seconds since the Unix epoch, stamped onto a play the moment it is recorded.
fn now_unix() -> i64 {
    std::time::SystemTime::now()
        .duration_since(std::time::UNIX_EPOCH)
        .map(|d| d.as_secs() as i64)
        .unwrap_or(0)
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::model::{CoverRecord, TrackRecord};

    fn sample(scanned_at: i64) -> TrackRecord {
        TrackRecord {
            source_path: "/music/song.mp3".to_string(),
            display_path: "/music/song.mp3".to_string(),
            filename: "song.mp3".to_string(),
            ext: "mp3".to_string(),
            size_bytes: 1000,
            mtime: 2000,
            duration_secs: Some(180.5),
            raw_title: Some("Song".to_string()),
            raw_artist: Some("Artist".to_string()),
            raw_album: None,
            raw_album_artist: None,
            raw_track_no: Some(1),
            raw_disc_no: None,
            raw_year: Some(1997),
            raw_genre: None,
            raw_genres: Some("[]".to_string()),
            has_embedded_cover: Some(true),
            rg_track_gain: None,
            rg_track_peak: None,
            rg_album_gain: None,
            rg_album_peak: None,
            cover_art: None,
            lyrics_tags: Some("none".to_string()),
            lyrics_sidecar: None,
            raw_rating: Some(0),
            scanned_at,
        }
    }

    fn sample_cover(hash: &str) -> CoverRecord {
        CoverRecord {
            content_hash: hash.to_string(),
            source_kind: "embedded".to_string(),
            origin_path: Some("/music/song.mp3".to_string()),
            width: 500,
            height: 500,
            byte_len: 12_345,
            created_at: 100,
        }
    }

    fn count_rows(conn: &Connection) -> i64 {
        conn.query_row("SELECT COUNT(*) FROM tracks", [], |r| r.get(0))
            .unwrap()
    }

    #[test]
    fn fresh_db_is_at_latest_version_with_tables() {
        let conn = open_in_memory().unwrap();

        let version: i64 = conn
            .pragma_query_value(None, "user_version", |r| r.get(0))
            .unwrap();
        assert_eq!(version, 31);

        for table in [
            "tracks",
            "meta",
            "covers",
            "folder_covers",
            "albums",
            "album_tracks",
            "settings",
            "roots",
            "track_edits",
            "genres",
            "track_genres",
            "playlists",
            "playlist_tracks",
            "track_covers",
            "plays",
            "export_ledger",
            "duplicate_dismissals",
            "track_visualizers",
            "track_ratings",
            "album_twin_dismissals",
            "home_pins",
            "home_pin_items",
            "skips",
            "play_resets",
            "rating_events",
            "album_notes",
        ] {
            let found: i64 = conn
                .query_row(
                    "SELECT COUNT(*) FROM sqlite_master WHERE type = 'table' AND name = ?1",
                    params![table],
                    |r| r.get(0),
                )
                .unwrap();
            assert_eq!(found, 1, "table {table} should exist");
        }

        // The tri-state art column, the presence stamp, the real-case path, and the origin root
        // land on tracks.
        for col in [
            "has_embedded_cover",
            "missing_at",
            "display_path",
            "root_id",
        ] {
            let has_col: i64 = conn
                .query_row(
                    "SELECT COUNT(*) FROM pragma_table_info('tracks') WHERE name = ?1",
                    params![col],
                    |r| r.get(0),
                )
                .unwrap();
            assert_eq!(has_col, 1, "tracks.{col} should exist");
        }

        // The album kind partitions plain albums from singles.
        let has_kind: i64 = conn
            .query_row(
                "SELECT COUNT(*) FROM pragma_table_info('albums') WHERE name = 'kind'",
                [],
                |r| r.get(0),
            )
            .unwrap();
        assert_eq!(has_kind, 1, "albums.kind should exist");

        // The per-membership keep-own-cover flag lands on album_tracks.
        let has_keep: i64 = conn
            .query_row(
                "SELECT COUNT(*) FROM pragma_table_info('album_tracks') WHERE name = 'keep_own_cover'",
                [],
                |r| r.get(0),
            )
            .unwrap();
        assert_eq!(has_keep, 1, "album_tracks.keep_own_cover should exist");

        // A playlist slot holds a track or an album entry.
        for col in ["album_id", "keep_order"] {
            let has_col: i64 = conn
                .query_row(
                    "SELECT COUNT(*) FROM pragma_table_info('playlist_tracks') WHERE name = ?1",
                    params![col],
                    |r| r.get(0),
                )
                .unwrap();
            assert_eq!(has_col, 1, "playlist_tracks.{col} should exist");
        }
    }

    #[test]
    fn migrating_a_current_db_is_a_noop() {
        let conn = open_in_memory().unwrap();
        // A second run must not error and must leave the version untouched.
        migrations::migrate(&conn).unwrap();
        let version: i64 = conn
            .pragma_query_value(None, "user_version", |r| r.get(0))
            .unwrap();
        assert_eq!(version, 31);
    }

    #[test]
    fn upsert_is_idempotent_on_same_path() {
        let conn = open_in_memory().unwrap();
        let rec = sample(100);

        upsert_track(&conn, &rec, None).unwrap();
        upsert_track(&conn, &rec, None).unwrap();

        assert_eq!(count_rows(&conn), 1);
    }

    #[test]
    fn rescan_updates_in_place_keeping_id() {
        let conn = open_in_memory().unwrap();

        let first = sample(100);
        upsert_track(&conn, &first, None).unwrap();
        let id_before: i64 = conn
            .query_row("SELECT id FROM tracks", [], |r| r.get(0))
            .unwrap();

        // Same path, changed mtime and a later scan clock: one row, same id, fields advance.
        let mut second = sample(200);
        second.mtime = 3000;
        upsert_track(&conn, &second, None).unwrap();

        assert_eq!(count_rows(&conn), 1);

        let (id_after, mtime, scanned_at): (i64, i64, i64) = conn
            .query_row("SELECT id, mtime, scanned_at FROM tracks", [], |r| {
                Ok((r.get(0)?, r.get(1)?, r.get(2)?))
            })
            .unwrap();
        assert_eq!(id_after, id_before);
        assert_eq!(mtime, 3000);
        assert_eq!(scanned_at, 200);
    }

    #[test]
    fn upsert_track_maps_the_tri_state_art_flag() {
        let conn = open_in_memory().unwrap();

        let mut rec = sample(100);
        rec.has_embedded_cover = None;
        upsert_track(&conn, &rec, None).unwrap();
        let stored: Option<i64> = conn
            .query_row("SELECT has_embedded_cover FROM tracks", [], |r| r.get(0))
            .unwrap();
        assert_eq!(stored, None, "None persists as NULL");

        rec.has_embedded_cover = Some(false);
        upsert_track(&conn, &rec, None).unwrap();
        let stored: Option<i64> = conn
            .query_row("SELECT has_embedded_cover FROM tracks", [], |r| r.get(0))
            .unwrap();
        assert_eq!(stored, Some(0), "Some(false) persists as 0");

        rec.has_embedded_cover = Some(true);
        upsert_track(&conn, &rec, None).unwrap();
        let stored: Option<i64> = conn
            .query_row("SELECT has_embedded_cover FROM tracks", [], |r| r.get(0))
            .unwrap();
        assert_eq!(stored, Some(1), "Some(true) persists as 1");
    }

    #[test]
    fn upsert_track_writes_and_refreshes_raw_genres() {
        let conn = open_in_memory().unwrap();
        let read = || -> Option<String> {
            conn.query_row("SELECT raw_genres FROM tracks", [], |r| r.get(0))
                .unwrap()
        };

        let mut rec = sample(100);
        rec.raw_genres = Some(r#"["Rock","Pop"]"#.to_string());
        upsert_track(&conn, &rec, None).unwrap();
        assert_eq!(read().as_deref(), Some(r#"["Rock","Pop"]"#));

        rec.raw_genres = Some("[]".to_string());
        upsert_track(&conn, &rec, None).unwrap();
        assert_eq!(read().as_deref(), Some("[]"));
    }

    #[test]
    fn upsert_track_stamps_added_at_on_insert_only() {
        let conn = open_in_memory().unwrap();
        let read = || -> (i64, Option<i64>) {
            conn.query_row("SELECT scanned_at, added_at FROM tracks", [], |r| {
                Ok((r.get(0)?, r.get(1)?))
            })
            .unwrap()
        };

        upsert_track(&conn, &sample(100), None).unwrap();
        assert_eq!(read(), (100, Some(100)), "a new track is stamped with its scan time");

        upsert_track(&conn, &sample(200), None).unwrap();
        assert_eq!(read(), (200, Some(100)), "a rescan keeps the first stamp");
    }

    #[test]
    fn upsert_track_writes_the_real_case_display_path() {
        let conn = open_in_memory().unwrap();
        upsert_track(&conn, &sample(100), None).unwrap();

        let stored: Option<String> = conn
            .query_row("SELECT display_path FROM tracks", [], |r| r.get(0))
            .unwrap();
        assert_eq!(stored.as_deref(), Some("/music/song.mp3"));
    }

    fn key(hash: &str) -> ArtKey {
        ArtKey {
            hash: hash.to_string(),
            width: 600,
            height: 500,
        }
    }

    #[test]
    fn upsert_track_writes_and_refreshes_the_art_key() {
        let conn = open_in_memory().unwrap();
        let mut rec = sample(100);
        rec.cover_art = Some(key("aa"));
        let id = upsert_track(&conn, &rec, None).unwrap();
        let read = || get_track_cover_inputs(&conn, id).unwrap().unwrap();
        assert_eq!(read().embedded_art, Some(key("aa")));
        assert_eq!((read().size_bytes, read().mtime), (1000, 2000));

        // A re-read of a file that lost its art clears all three columns.
        rec.cover_art = None;
        upsert_track(&conn, &rec, None).unwrap();
        let cleared: i64 = conn
            .query_row(
                "SELECT COUNT(*) FROM tracks
                 WHERE art_hash IS NULL AND art_width IS NULL AND art_height IS NULL",
                [],
                |r| r.get(0),
            )
            .unwrap();
        assert_eq!(cleared, 1);
    }

    // Every column of the row outside the three art-key columns, as text.
    fn non_art_columns(conn: &Connection, id: i64) -> Vec<String> {
        let mut stmt = conn.prepare("SELECT * FROM tracks WHERE id = ?1").unwrap();
        let names: Vec<String> = stmt.column_names().iter().map(|s| s.to_string()).collect();
        stmt.query_row([id], |r| {
            let mut out = Vec::new();
            for (i, name) in names.iter().enumerate() {
                if !name.starts_with("art_") {
                    let v: rusqlite::types::Value = r.get(i)?;
                    out.push(format!("{name}={v:?}"));
                }
            }
            Ok(out)
        })
        .unwrap()
    }

    #[test]
    fn the_art_key_backfill_writes_only_the_art_columns_once() {
        let conn = open_in_memory().unwrap();
        let id = upsert_track(&conn, &sample(100), None).unwrap();
        let before = non_art_columns(&conn, id);

        assert!(write_embedded_art_key(&conn, id, 1000, 2000, &key("aa")).unwrap());
        assert_eq!(non_art_columns(&conn, id), before);
        assert_eq!(
            get_track_cover_inputs(&conn, id)
                .unwrap()
                .unwrap()
                .embedded_art,
            Some(key("aa"))
        );

        // A stored key is never overwritten by a later backfill.
        assert!(!write_embedded_art_key(&conn, id, 1000, 2000, &key("bb")).unwrap());
        assert_eq!(
            get_track_cover_inputs(&conn, id)
                .unwrap()
                .unwrap()
                .embedded_art,
            Some(key("aa"))
        );
    }

    #[test]
    fn the_art_key_backfill_is_a_no_op_once_the_row_moved_or_lost_its_art() {
        let conn = open_in_memory().unwrap();
        let mut rec = sample(100);
        let resized = upsert_track(&conn, &rec, None).unwrap();
        rec.source_path = "/music/touched.mp3".to_string();
        let touched = upsert_track(&conn, &rec, None).unwrap();
        rec.source_path = "/music/bare.mp3".to_string();
        rec.has_embedded_cover = Some(false);
        let bare = upsert_track(&conn, &rec, None).unwrap();
        // A rescan landing mid-read moves the row's stats.
        conn.execute(
            "UPDATE tracks SET size_bytes = 1001 WHERE id = ?1",
            [resized],
        )
        .unwrap();
        conn.execute("UPDATE tracks SET mtime = 2001 WHERE id = ?1", [touched])
            .unwrap();

        for id in [resized, touched, bare] {
            assert!(!write_embedded_art_key(&conn, id, 1000, 2000, &key("aa")).unwrap());
            assert_eq!(
                get_track_cover_inputs(&conn, id)
                    .unwrap()
                    .unwrap()
                    .embedded_art,
                None
            );
        }
    }

    #[test]
    fn settings_round_trip_and_overwrite() {
        let conn = open_in_memory().unwrap();
        assert_eq!(
            get_setting(&conn, "drawer_width").unwrap(),
            None,
            "an absent key reads None",
        );

        set_setting(&conn, "drawer_width", "420").unwrap();
        assert_eq!(
            get_setting(&conn, "drawer_width").unwrap(),
            Some("420".to_string()),
        );

        // A second set on the same key replaces the value, not appends a row.
        set_setting(&conn, "drawer_width", "500").unwrap();
        assert_eq!(
            get_setting(&conn, "drawer_width").unwrap(),
            Some("500".to_string()),
        );
        let count: i64 = conn
            .query_row("SELECT COUNT(*) FROM settings", [], |r| r.get(0))
            .unwrap();
        assert_eq!(count, 1);
    }

    #[test]
    fn first_root_path_reads_the_first_root_or_none() {
        let conn = open_in_memory().unwrap();
        assert_eq!(
            first_root_path(&conn).unwrap(),
            None,
            "a fresh db has no roots",
        );

        let (_, path) = get_or_create_root(&conn, "C:\\Music", 10).unwrap();
        assert_eq!(path, "C:\\Music");
        assert_eq!(
            first_root_path(&conn).unwrap(),
            Some("C:\\Music".to_string()),
        );
    }

    #[test]
    fn get_or_create_root_is_idempotent_on_the_folded_key() {
        let conn = open_in_memory().unwrap();
        let (first, _) = get_or_create_root(&conn, "C:\\Music", 10).unwrap();

        // A re-add under different casing folds to the same key and reuses the row on Windows.
        let (again, _) = get_or_create_root(&conn, "c:\\music", 20).unwrap();
        if cfg!(windows) {
            assert_eq!(first, again, "a case-different re-add reuses the root");
        }

        let count: i64 = conn
            .query_row("SELECT COUNT(*) FROM roots", [], |r| r.get(0))
            .unwrap();
        if cfg!(windows) {
            assert_eq!(count, 1);
        }
    }

    #[test]
    fn fill_root_keys_fills_null_keys_from_the_path() {
        let conn = open_in_memory().unwrap();
        // A migration-seeded root has a path but a NULL key.
        conn.execute(
            "INSERT INTO roots (root_key, path, added_at) VALUES (NULL, 'C:\\Music', 5)",
            [],
        )
        .unwrap();

        fill_root_keys(&conn).unwrap();

        let key: Option<String> = conn
            .query_row("SELECT root_key FROM roots", [], |r| r.get(0))
            .unwrap();
        assert_eq!(
            key.as_deref(),
            Some(normalize_path_key("C:\\Music").as_str())
        );

        // Idempotent: a second run leaves the already-filled key untouched.
        fill_root_keys(&conn).unwrap();
        let count: i64 = conn
            .query_row(
                "SELECT COUNT(*) FROM roots WHERE root_key IS NULL",
                [],
                |r| r.get(0),
            )
            .unwrap();
        assert_eq!(count, 0);
    }

    #[test]
    fn list_roots_reports_per_root_track_counts() {
        let conn = open_in_memory().unwrap();
        let (a, _) = get_or_create_root(&conn, "/music/a", 1).unwrap();
        let (b, _) = get_or_create_root(&conn, "/music/b", 1).unwrap();

        let mut ra = sample(1);
        ra.source_path = "/music/a/1.mp3".to_string();
        upsert_track(&conn, &ra, Some(a)).unwrap();
        let mut ra2 = sample(1);
        ra2.source_path = "/music/a/2.mp3".to_string();
        upsert_track(&conn, &ra2, Some(a)).unwrap();
        let mut rb = sample(1);
        rb.source_path = "/music/b/1.mp3".to_string();
        upsert_track(&conn, &rb, Some(b)).unwrap();

        conn.execute(
            "UPDATE tracks SET missing_at = 5 WHERE source_path = '/music/a/2.mp3'",
            [],
        )
        .unwrap();
        get_or_create_root(&conn, "/music/c", 1).unwrap();

        let roots = list_roots(&conn).unwrap();
        assert_eq!(roots.len(), 3);
        assert_eq!(roots[0].track_count, 2, "root a holds two tracks");
        assert_eq!(roots[0].missing_count, 1, "one of them is gone");
        assert_eq!(roots[1].track_count, 1, "root b holds one track");
        assert_eq!(roots[1].missing_count, 0);
        assert_eq!(roots[2].track_count, 0, "an empty root still lists");
        assert_eq!(roots[2].missing_count, 0);
    }

    #[test]
    fn upsert_cover_dedups_on_content_hash() {
        let conn = open_in_memory().unwrap();

        let first = upsert_cover(&conn, &sample_cover("abc123")).unwrap();
        let again = upsert_cover(&conn, &sample_cover("abc123")).unwrap();
        assert_eq!(first, again, "identical hash returns the same row id");

        let count: i64 = conn
            .query_row("SELECT COUNT(*) FROM covers", [], |r| r.get(0))
            .unwrap();
        assert_eq!(count, 1, "the duplicate did not insert a second row");

        let other = upsert_cover(&conn, &sample_cover("def456")).unwrap();
        assert_ne!(first, other, "a different hash is a new row");
    }

    #[test]
    fn folder_cover_round_trips_and_replaces() {
        let conn = open_in_memory().unwrap();
        let one = upsert_cover(&conn, &sample_cover("abc123")).unwrap();
        let two = upsert_cover(&conn, &sample_cover("def456")).unwrap();

        assert_eq!(get_folder_cover(&conn, "/music/album").unwrap(), None);

        set_folder_cover(&conn, "/music/album", one, 10).unwrap();
        assert_eq!(get_folder_cover(&conn, "/music/album").unwrap(), Some(one));

        // A second set on the same folder replaces the choice, not appends.
        set_folder_cover(&conn, "/music/album", two, 20).unwrap();
        assert_eq!(get_folder_cover(&conn, "/music/album").unwrap(), Some(two));
        let count: i64 = conn
            .query_row("SELECT COUNT(*) FROM folder_covers", [], |r| r.get(0))
            .unwrap();
        assert_eq!(count, 1);
    }

    #[test]
    fn track_cover_binds_replaces_and_removes() {
        let mut conn = open_in_memory().unwrap();
        let a = genre_track(&conn, "/music/a.mp3");
        let b = genre_track(&conn, "/music/b.mp3");
        let one = upsert_cover(&conn, &sample_cover("abc123")).unwrap();
        let two = upsert_cover(&conn, &sample_cover("def456")).unwrap();

        assert_eq!(get_track_cover_id(&conn, a).unwrap(), None);

        // One set covers both listed tracks; an unlisted track keeps none.
        set_track_cover(&mut conn, &[a, b], one, 10).unwrap();
        assert_eq!(get_track_cover_id(&conn, a).unwrap(), Some(one));
        assert_eq!(get_track_cover_id(&conn, b).unwrap(), Some(one));

        // A second set on the same track replaces the choice, not appends.
        set_track_cover(&mut conn, &[a], two, 20).unwrap();
        assert_eq!(get_track_cover_id(&conn, a).unwrap(), Some(two));
        assert_eq!(get_track_cover_id(&conn, b).unwrap(), Some(one), "b is untouched");
        let count: i64 = conn
            .query_row("SELECT COUNT(*) FROM track_covers", [], |r| r.get(0))
            .unwrap();
        assert_eq!(count, 2, "one row per track, replaced in place");

        // Removal clears only the listed track and is a no-op for one without a binding.
        remove_track_cover(&mut conn, &[a]).unwrap();
        assert_eq!(get_track_cover_id(&conn, a).unwrap(), None);
        assert_eq!(get_track_cover_id(&conn, b).unwrap(), Some(one));
    }

    #[test]
    fn create_single_seeds_release_fields_from_raw_tags() {
        let mut conn = open_in_memory().unwrap();
        upsert_track(&conn, &sample(100), None).unwrap();
        let track_id: i64 = conn
            .query_row("SELECT id FROM tracks", [], |r| r.get(0))
            .unwrap();

        let single = create_single(&mut conn, track_id, 200).unwrap();

        assert_eq!(single.kind, "single", "a single carries kind='single'");
        assert_eq!(
            single.track_count, 1,
            "a single holds exactly its one track"
        );
        assert_eq!(
            single.title.as_deref(),
            Some("Song"),
            "title from raw_title"
        );
        assert_eq!(
            single.album_artist.as_deref(),
            Some("Artist"),
            "album_artist falls back to raw_artist when raw_album_artist is unset",
        );
        assert_eq!(single.year, Some(1997), "year carries over");
        assert_eq!(single.genre, None, "an unset genre stays unset");
    }

    #[test]
    fn create_single_title_falls_back_to_filename_stem() {
        let mut conn = open_in_memory().unwrap();
        let mut rec = sample(100);
        rec.raw_title = None;
        upsert_track(&conn, &rec, None).unwrap();
        let track_id: i64 = conn
            .query_row("SELECT id FROM tracks", [], |r| r.get(0))
            .unwrap();

        let single = create_single(&mut conn, track_id, 200).unwrap();
        assert_eq!(
            single.title.as_deref(),
            Some("song"),
            "a titleless track seeds the stem of song.mp3",
        );
    }

    // Upserts `rec`, gives it an edit row with the given title/artist/album_artist/year, and returns
    // the track id.
    fn edited_track(
        conn: &Connection,
        rec: &TrackRecord,
        title: Option<&str>,
        artist: Option<&str>,
        album_artist: Option<&str>,
        year: Option<i64>,
    ) -> i64 {
        upsert_track(conn, rec, None).unwrap();
        let id: i64 = conn
            .query_row(
                "SELECT id FROM tracks WHERE source_path = ?1",
                params![rec.source_path],
                |r| r.get(0),
            )
            .unwrap();
        conn.execute(
            "INSERT INTO track_edits (track_id, title, artist, album_artist, year, updated_at)
             VALUES (?1, ?2, ?3, ?4, ?5, 0)",
            params![id, title, artist, album_artist, year],
        )
        .unwrap();
        id
    }

    #[test]
    fn create_single_seeds_from_title_and_artist_edits() {
        let mut conn = open_in_memory().unwrap();
        let id = edited_track(
            &conn,
            &sample(100),
            Some("Neck Hurts"),
            Some("DJ Melon"),
            None,
            None,
        );

        let single = create_single(&mut conn, id, 200).unwrap();

        assert_eq!(single.title.as_deref(), Some("Neck Hurts"));
        assert_eq!(single.album_artist.as_deref(), Some("DJ Melon"));
        assert_eq!(
            single.year,
            Some(1997),
            "an unedited year keeps the raw tag"
        );
    }

    #[test]
    fn create_single_prefers_an_album_artist_edit_over_the_artist_edit() {
        let mut conn = open_in_memory().unwrap();
        let mut rec = sample(100);
        rec.raw_album_artist = Some("Raw Album Artist".to_string());
        let id = edited_track(
            &conn,
            &rec,
            None,
            Some("DJ Melon"),
            Some("Melon Crew"),
            None,
        );

        let single = create_single(&mut conn, id, 200).unwrap();

        assert_eq!(single.album_artist.as_deref(), Some("Melon Crew"));
    }

    #[test]
    fn create_single_uses_the_artist_edit_before_the_raw_artist() {
        let mut conn = open_in_memory().unwrap();
        let id = edited_track(&conn, &sample(100), None, Some("DJ Melon"), None, None);

        let single = create_single(&mut conn, id, 200).unwrap();

        assert_eq!(single.album_artist.as_deref(), Some("DJ Melon"));
        assert_eq!(
            single.title.as_deref(),
            Some("Song"),
            "no title edit keeps the raw title"
        );
    }

    #[test]
    fn create_single_lets_a_blank_edit_fall_through_to_raw() {
        let mut conn = open_in_memory().unwrap();
        let id = edited_track(&conn, &sample(100), Some("   "), Some(""), Some(" "), None);

        let single = create_single(&mut conn, id, 200).unwrap();

        assert_eq!(single.title.as_deref(), Some("Song"));
        assert_eq!(single.album_artist.as_deref(), Some("Artist"));
    }

    #[test]
    fn create_single_falls_back_to_the_stem_with_no_title_anywhere() {
        let mut conn = open_in_memory().unwrap();
        let mut rec = sample(100);
        rec.raw_title = None;
        let id = edited_track(&conn, &rec, Some(" "), None, None, None);

        let single = create_single(&mut conn, id, 200).unwrap();

        assert_eq!(single.title.as_deref(), Some("song"));
    }

    #[test]
    fn create_single_prefers_a_year_edit() {
        let mut conn = open_in_memory().unwrap();
        let id = edited_track(&conn, &sample(100), None, None, None, Some(2004));

        let single = create_single(&mut conn, id, 200).unwrap();

        assert_eq!(single.year, Some(2004));
    }

    #[test]
    fn create_album_rejects_a_single_without_exactly_one_member() {
        let mut conn = open_in_memory().unwrap();
        let mut a = sample(100);
        a.source_path = "/music/a.mp3".to_string();
        let mut b = sample(100);
        b.source_path = "/music/b.mp3".to_string();
        upsert_track(&conn, &a, None).unwrap();
        upsert_track(&conn, &b, None).unwrap();
        let ids: Vec<i64> = conn
            .prepare("SELECT id FROM tracks ORDER BY id")
            .unwrap()
            .query_map([], |r| r.get(0))
            .unwrap()
            .collect::<rusqlite::Result<Vec<_>>>()
            .unwrap();

        let two = create_album(
            &mut conn,
            None,
            None,
            None,
            None,
            None,
            &ids,
            SINGLE_KIND,
            1,
        );
        assert!(
            matches!(two, Err(WriteError::SingleMember)),
            "a two-track single is rejected",
        );
        let zero = create_album(&mut conn, None, None, None, None, None, &[], SINGLE_KIND, 1);
        assert!(
            matches!(zero, Err(WriteError::SingleMember)),
            "an empty single is rejected",
        );

        let none: i64 = conn
            .query_row("SELECT COUNT(*) FROM albums", [], |r| r.get(0))
            .unwrap();
        assert_eq!(none, 0, "a rejected single writes no album row");
    }

    #[test]
    fn membership_changes_bump_the_album_updated_at() {
        let mut conn = open_in_memory().unwrap();
        let (root, _) = get_or_create_root(&conn, "/music", 1).unwrap();
        let t1 = track_under(&conn, "/music/1.mp3", root);
        let t2 = track_under(&conn, "/music/2.mp3", root);

        // Create the album from one track with a zero updated_at baseline, so any bump is unmistakable.
        let album =
            create_album(&mut conn, Some("A".into()), None, None, None, None, &[t1], "album", 0)
                .unwrap();
        assert_eq!(album.updated_at, 0, "created with a zero baseline");

        let read = |conn: &Connection| -> i64 {
            conn.query_row(
                "SELECT updated_at FROM albums WHERE id = ?1",
                params![album.id],
                |r| r.get(0),
            )
            .unwrap()
        };

        // Adding a member bumps it off the baseline, so the album rises in the "updated since" filter.
        add_tracks_to_album(&mut conn, album.id, &[t2]).unwrap();
        assert!(read(&conn) > 0, "adding a member bumps updated_at");

        // Reset and confirm a removal bumps it too.
        conn.execute("UPDATE albums SET updated_at = 0 WHERE id = ?1", params![album.id])
            .unwrap();
        remove_tracks_from_album(&mut conn, album.id, &[t2]).unwrap();
        assert!(read(&conn) > 0, "removing a member bumps updated_at");

        // A no-op removal (a track not in the album) leaves the stamp alone.
        conn.execute("UPDATE albums SET updated_at = 0 WHERE id = ?1", params![album.id])
            .unwrap();
        remove_tracks_from_album(&mut conn, album.id, &[t2]).unwrap();
        assert_eq!(read(&conn), 0, "a no-op removal does not bump updated_at");
    }

    // Inserts a loose track at `path` with the given raw disc tag and returns its id.
    fn disc_track(conn: &Connection, path: &str, disc: Option<i64>) -> i64 {
        conn.execute(
            "INSERT INTO tracks (source_path, filename, ext, size_bytes, mtime, has_embedded_cover, scanned_at, raw_disc_no)
             VALUES (?1, 'song.mp3', 'mp3', 10, 20, 0, 30, ?2)",
            params![path, disc],
        )
        .unwrap();
        conn.last_insert_rowid()
    }

    // An album's memberships as (track_id, track_no), ordered by track id.
    fn positions(conn: &Connection, album_id: i64) -> Vec<(i64, Option<i64>)> {
        conn.prepare(
            "SELECT track_id, track_no FROM album_tracks WHERE album_id = ?1 ORDER BY track_id",
        )
        .unwrap()
        .query_map(params![album_id], |r| Ok((r.get(0)?, r.get(1)?)))
        .unwrap()
        .collect::<rusqlite::Result<Vec<_>>>()
        .unwrap()
    }

    // A plain album built from `track_ids`, every descriptive field unset.
    fn plain_album(conn: &mut Connection, track_ids: &[i64]) -> i64 {
        create_album(conn, None, None, None, None, None, track_ids, ALBUM_KIND, 1)
            .unwrap()
            .id
    }

    #[test]
    fn create_album_numbers_each_disc_from_one_without_writing_edits() {
        let mut conn = open_in_memory().unwrap();
        let a = disc_track(&conn, "/m/1.mp3", Some(1));
        let b = disc_track(&conn, "/m/2.mp3", None);
        let c = disc_track(&conn, "/m/3.mp3", Some(2));
        let d = disc_track(&conn, "/m/4.mp3", Some(2));
        let e = disc_track(&conn, "/m/5.mp3", Some(1));

        let album = plain_album(&mut conn, &[a, b, c, d, e]);

        assert_eq!(
            positions(&conn, album),
            vec![
                (a, Some(1)),
                (b, Some(2)),
                (c, Some(1)),
                (d, Some(2)),
                (e, Some(3))
            ],
        );
        let edits: i64 = conn
            .query_row("SELECT COUNT(*) FROM track_edits", [], |r| r.get(0))
            .unwrap();
        assert_eq!(edits, 0, "numbering never writes the edit layer");
    }

    #[test]
    fn create_album_rejects_an_unknown_track_and_writes_nothing() {
        let mut conn = open_in_memory().unwrap();
        let a = disc_track(&conn, "/m/1.mp3", None);

        let result = create_album(
            &mut conn,
            None,
            None,
            None,
            None,
            None,
            &[a, 999],
            ALBUM_KIND,
            1,
        );

        assert!(result.is_err());
        let albums: i64 = conn
            .query_row("SELECT COUNT(*) FROM albums", [], |r| r.get(0))
            .unwrap();
        assert_eq!(albums, 0, "the rejected create rolls back its album row");
    }

    #[test]
    fn add_tracks_appends_each_track_after_the_top_of_its_own_disc() {
        let mut conn = open_in_memory().unwrap();
        let d1: Vec<i64> = (1..=3)
            .map(|i| disc_track(&conn, &format!("/m/1-{i}.mp3"), Some(1)))
            .collect();
        let d2: Vec<i64> = (1..=2)
            .map(|i| disc_track(&conn, &format!("/m/2-{i}.mp3"), Some(2)))
            .collect();
        let album = plain_album(&mut conn, &[d1.clone(), d2.clone()].concat());

        let late_two = disc_track(&conn, "/m/2-3.mp3", Some(2));
        let late_one = disc_track(&conn, "/m/1-4.mp3", None);
        add_tracks_to_album(&mut conn, album, &[late_two, late_one]).unwrap();

        let rows = positions(&conn, album);
        assert!(rows.contains(&(late_two, Some(3))), "disc 2 continues at 3");
        assert!(
            rows.contains(&(late_one, Some(4))),
            "an unset disc continues disc 1 at 4"
        );
        assert!(rows.contains(&(d1[2], Some(3))));
        assert!(rows.contains(&(d2[1], Some(2))));
    }

    #[test]
    fn add_tracks_numbers_a_moved_track_on_its_disc_in_the_target() {
        let mut conn = open_in_memory().unwrap();
        let a = disc_track(&conn, "/m/a1.mp3", Some(1));
        let b = disc_track(&conn, "/m/a2.mp3", Some(2));
        let target = plain_album(&mut conn, &[a, b]);
        let x = disc_track(&conn, "/m/x1.mp3", Some(1));
        let y = disc_track(&conn, "/m/x2.mp3", Some(1));
        let z = disc_track(&conn, "/m/x3.mp3", Some(1));
        let source = plain_album(&mut conn, &[x, y, z]);
        // z's disc is edited to 2, so it lands after b rather than after a.
        conn.execute(
            "INSERT INTO track_edits (track_id, disc_no, updated_at) VALUES (?1, 2, 0)",
            params![z],
        )
        .unwrap();

        add_tracks_to_album(&mut conn, target, &[z]).unwrap();

        assert_eq!(
            positions(&conn, target),
            vec![(a, Some(1)), (b, Some(1)), (z, Some(2))]
        );
        assert_eq!(positions(&conn, source), vec![(x, Some(1)), (y, Some(2))]);
    }

    // Every edit-layer row as a comparable tuple, stamp included.
    #[allow(clippy::type_complexity)]
    fn edit_layer(
        conn: &Connection,
    ) -> Vec<(
        i64,
        Option<String>,
        Option<String>,
        Option<String>,
        Option<String>,
        Option<i64>,
        Option<i64>,
        i64,
    )> {
        conn.prepare(
            "SELECT track_id, title, artist, album, album_artist, year, disc_no, updated_at
             FROM track_edits ORDER BY track_id",
        )
        .unwrap()
        .query_map([], |r| {
            Ok((
                r.get(0)?,
                r.get(1)?,
                r.get(2)?,
                r.get(3)?,
                r.get(4)?,
                r.get(5)?,
                r.get(6)?,
                r.get(7)?,
            ))
        })
        .unwrap()
        .collect::<rusqlite::Result<Vec<_>>>()
        .unwrap()
    }

    // A member's keep-own-cover flag.
    fn keeps_own_cover(conn: &Connection, track_id: i64) -> bool {
        conn.query_row(
            "SELECT keep_own_cover FROM album_tracks WHERE track_id = ?1",
            params![track_id],
            |r| r.get(0),
        )
        .unwrap()
    }

    #[test]
    fn set_member_placement_writes_membership_only() {
        let mut conn = open_in_memory().unwrap();
        let edited = disc_track(&conn, "/m/1.mp3", Some(1));
        let pristine = disc_track(&conn, "/m/2.mp3", Some(1));
        let album = plain_album(&mut conn, &[edited, pristine]);
        conn.execute(
            "INSERT INTO track_edits (track_id, title, artist, disc_no, updated_at)
             VALUES (?1, 'Edited', 'Someone', 2, 42)",
            params![edited],
        )
        .unwrap();
        let before = edit_layer(&conn);

        set_member_placement(&mut conn, album, edited, Some(5), true).unwrap();
        set_member_placement(&mut conn, album, pristine, None, false).unwrap();

        assert_eq!(
            positions(&conn, album),
            vec![(edited, Some(5)), (pristine, None)]
        );
        assert!(keeps_own_cover(&conn, edited), "the flag is restored");
        assert!(!keeps_own_cover(&conn, pristine));
        assert_eq!(edit_layer(&conn), before, "the edit layer is untouched");
    }

    #[test]
    fn set_member_placement_ignores_a_track_outside_the_album() {
        let mut conn = open_in_memory().unwrap();
        let member = disc_track(&conn, "/m/1.mp3", None);
        let loose = disc_track(&conn, "/m/2.mp3", None);
        let album = plain_album(&mut conn, &[member]);

        set_member_placement(&mut conn, album, loose, Some(3), true).unwrap();

        assert_eq!(positions(&conn, album), vec![(member, Some(1))]);
        assert_eq!(membership_album(&conn, loose).unwrap(), None);
        assert!(edit_layer(&conn).is_empty());
    }

    #[test]
    fn add_tracks_carries_keep_own_cover_across_a_move() {
        let mut conn = open_in_memory().unwrap();
        let flagged = disc_track(&conn, "/m/a1.mp3", None);
        let plain = disc_track(&conn, "/m/a2.mp3", None);
        let source = plain_album(&mut conn, &[flagged, plain]);
        set_track_keep_own_cover(&mut conn, source, &[flagged], true).unwrap();
        let target = plain_album(&mut conn, &[]);
        let loose = disc_track(&conn, "/m/b1.mp3", None);

        add_tracks_to_album(&mut conn, target, &[flagged, plain, loose]).unwrap();

        assert_eq!(membership_album(&conn, flagged).unwrap(), Some(target));
        assert!(keeps_own_cover(&conn, flagged), "a moved flag stays set");
        assert!(!keeps_own_cover(&conn, plain), "an unset flag stays unset");
        assert!(!keeps_own_cover(&conn, loose), "a loose track joins with 0");
    }

    // Inserts a track at `path` stamped with `root_id` and returns its id.
    fn track_under(conn: &Connection, path: &str, root_id: i64) -> i64 {
        let mut rec = sample(1);
        rec.source_path = path.to_string();
        upsert_track(conn, &rec, Some(root_id)).unwrap();
        conn.query_row(
            "SELECT id FROM tracks WHERE source_path = ?1",
            params![path],
            |r| r.get(0),
        )
        .unwrap()
    }

    #[test]
    fn remove_root_drops_tracks_and_empties_or_shrinks_albums() {
        let mut conn = open_in_memory().unwrap();
        let (a, _) = get_or_create_root(&conn, "/music/a", 1).unwrap();
        let (b, _) = get_or_create_root(&conn, "/music/b", 1).unwrap();

        let a1 = track_under(&conn, "/music/a/1.mp3", a);
        let a2 = track_under(&conn, "/music/a/2.mp3", a);
        let b1 = track_under(&conn, "/music/b/1.mp3", b);

        // One album mixes both roots; one is built entirely from root A.
        let shared = create_album(
            &mut conn,
            Some("shared".into()),
            None,
            None,
            None,
            None,
            &[a1, b1],
            ALBUM_KIND,
            1,
        )
        .unwrap();
        let a_only = create_album(
            &mut conn,
            Some("a only".into()),
            None,
            None,
            None,
            None,
            &[a2],
            ALBUM_KIND,
            1,
        )
        .unwrap();

        remove_root(&mut conn, a).unwrap();

        // Root A's tracks are cascaded away; root B's survives.
        let remaining: Vec<i64> = conn
            .prepare("SELECT id FROM tracks ORDER BY id")
            .unwrap()
            .query_map([], |r| r.get(0))
            .unwrap()
            .collect::<rusqlite::Result<_>>()
            .unwrap();
        assert_eq!(remaining, vec![b1], "only root B's track survives");

        // The all-from-A album is deleted; the shared album survives, shrunk to its B member.
        assert!(
            get_album(&conn, a_only.id).unwrap().is_none(),
            "the emptied album is deleted",
        );
        let shared_row = get_album(&conn, shared.id)
            .unwrap()
            .expect("the shared album survives");
        assert_eq!(
            shared_row.track_count, 1,
            "the shared album shrinks to its surviving member",
        );
    }

    #[test]
    fn root_removal_impact_counts_partial_and_entire_albums() {
        let mut conn = open_in_memory().unwrap();
        let (a, _) = get_or_create_root(&conn, "/music/a", 1).unwrap();
        let (b, _) = get_or_create_root(&conn, "/music/b", 1).unwrap();

        let a1 = track_under(&conn, "/music/a/1.mp3", a);
        let a2 = track_under(&conn, "/music/a/2.mp3", a);
        let a3 = track_under(&conn, "/music/a/3.mp3", a);
        let b1 = track_under(&conn, "/music/b/1.mp3", b);

        // shared is partly from A; a_only is entirely from A.
        create_album(
            &mut conn,
            None,
            None,
            None,
            None,
            None,
            &[a1, b1],
            ALBUM_KIND,
            1,
        )
        .unwrap();
        create_album(
            &mut conn,
            None,
            None,
            None,
            None,
            None,
            &[a2, a3],
            ALBUM_KIND,
            1,
        )
        .unwrap();

        let impact = root_removal_impact(&conn, a).unwrap();
        assert_eq!(impact.tracks, 3, "root A holds three tracks");
        assert_eq!(
            impact.albums_losing_members, 1,
            "one album is built partly from A"
        );
        assert_eq!(
            impact.albums_emptied, 1,
            "one album is built entirely from A"
        );
    }

    #[test]
    fn root_removal_impact_counts_slots_and_plays() {
        let conn = open_in_memory().unwrap();
        let (a, _) = get_or_create_root(&conn, "/music/a", 1).unwrap();
        let (b, _) = get_or_create_root(&conn, "/music/b", 1).unwrap();
        let a1 = track_under(&conn, "/music/a/1.mp3", a);
        let a2 = track_under(&conn, "/music/a/2.mp3", a);
        let b1 = track_under(&conn, "/music/b/1.mp3", b);

        conn.execute(
            "INSERT INTO playlists (id, created_at, updated_at) VALUES (1, 0, 0)",
            [],
        )
        .unwrap();
        // a1 sits twice; b1's slot belongs to the other root.
        for (track, pos) in [(a1, 1), (b1, 2), (a1, 3), (a2, 4)] {
            conn.execute(
                "INSERT INTO playlist_tracks (playlist_id, track_id, position) VALUES (1, ?1, ?2)",
                params![track, pos],
            )
            .unwrap();
        }
        for track in [a1, a2, a2, b1] {
            conn.execute(
                "INSERT INTO plays (track_id, played_at, completed) VALUES (?1, 100, 1)",
                params![track],
            )
            .unwrap();
        }

        let impact = root_removal_impact(&conn, a).unwrap();
        assert_eq!(impact.playlist_entries, 3);
        assert_eq!(impact.plays, 3);
    }

    // Inserts a track at `path` and stamps it gone, the state the scan leaves a vanished file in.
    fn gone(conn: &Connection, path: &str) -> i64 {
        let id = genre_track(conn, path);
        conn.execute("UPDATE tracks SET missing_at = 999 WHERE id = ?1", params![id])
            .unwrap();
        id
    }

    #[test]
    fn remove_missing_deletes_gone_tracks_in_any_order() {
        let mut conn = open_in_memory().unwrap();
        let a = gone(&conn, "/music/a.mp3");
        let b = gone(&conn, "/music/b.mp3");
        let c = gone(&conn, "/music/c.mp3");

        // The ids arrive out of order; the IN-list does not care.
        let summary = remove_missing_tracks(&mut conn, &[c, a, b]).unwrap();
        assert_eq!(summary.removed, 3);
        assert_eq!(count_rows(&conn), 0, "every gone track is dropped");
    }

    #[test]
    fn remove_missing_shrinks_an_album_but_keeps_its_survivor() {
        let mut conn = open_in_memory().unwrap();
        let g = gone(&conn, "/music/gone.mp3");
        let keep = genre_track(&conn, "/music/keep.mp3");
        let album = create_album(
            &mut conn,
            Some("A".into()),
            None,
            None,
            None,
            None,
            &[g, keep],
            ALBUM_KIND,
            1,
        )
        .unwrap();

        let summary = remove_missing_tracks(&mut conn, &[g]).unwrap();
        assert_eq!(summary.removed, 1);
        assert_eq!(summary.albums_emptied, 0, "the album still has a member");

        // The gone member's membership cascaded; the album survives, shrunk to its present member.
        let row = get_album(&conn, album.id)
            .unwrap()
            .expect("the album survives");
        assert_eq!(row.track_count, 1);
        assert!(
            get_track_source_path(&conn, keep).unwrap().is_some(),
            "the present member is untouched",
        );
    }

    #[test]
    fn remove_missing_sweeps_a_single_emptied_by_the_purge() {
        let mut conn = open_in_memory().unwrap();
        let g = gone(&conn, "/music/solo.mp3");
        let single = create_album(
            &mut conn,
            Some("Solo".into()),
            None,
            None,
            None,
            None,
            &[g],
            SINGLE_KIND,
            1,
        )
        .unwrap();

        let summary = remove_missing_tracks(&mut conn, &[g]).unwrap();
        assert_eq!(summary.removed, 1);
        assert_eq!(summary.albums_emptied, 1, "the emptied single is swept");
        assert!(
            get_album(&conn, single.id).unwrap().is_none(),
            "the single is deleted",
        );
    }

    #[test]
    fn remove_missing_cascades_plays() {
        let mut conn = open_in_memory().unwrap();
        let g = gone(&conn, "/music/played.mp3");
        insert_play(&conn, &play_report(g, true)).unwrap();
        insert_play(&conn, &play_report(g, false)).unwrap();

        remove_missing_tracks(&mut conn, &[g]).unwrap();
        let plays: i64 = conn
            .query_row("SELECT COUNT(*) FROM plays", [], |r| r.get(0))
            .unwrap();
        assert_eq!(plays, 0, "the track's plays cascade away");
    }

    #[test]
    fn remove_missing_cascades_playlist_slots_and_keeps_the_playlist() {
        let mut conn = open_in_memory().unwrap();
        let g = gone(&conn, "/music/inlist.mp3");
        conn.execute(
            "INSERT INTO playlists (id, name, created_at, updated_at) VALUES (1, 'P', 1, 1)",
            [],
        )
        .unwrap();
        // The same gone track sits in two slots; both must cascade.
        add_tracks_to_playlist(&mut conn, 1, &[g, g], 1).unwrap();

        remove_missing_tracks(&mut conn, &[g]).unwrap();
        let slots: i64 = conn
            .query_row("SELECT COUNT(*) FROM playlist_tracks", [], |r| r.get(0))
            .unwrap();
        assert_eq!(slots, 0, "both slots cascade away");
        let playlists: i64 = conn
            .query_row("SELECT COUNT(*) FROM playlists", [], |r| r.get(0))
            .unwrap();
        assert_eq!(playlists, 1, "the playlist row survives");
    }

    #[test]
    fn remove_missing_cascades_edits_genres_and_cover_but_keeps_the_shared_cover() {
        let mut conn = open_in_memory().unwrap();
        let g = gone(&conn, "/music/rich.mp3");
        conn.execute(
            "INSERT INTO track_edits (track_id, title, updated_at) VALUES (?1, 'T', 1)",
            params![g],
        )
        .unwrap();
        let rock = get_or_create_genre(&conn, "Rock", 1).unwrap();
        set_track_genres(&conn, g, &[rock]).unwrap();

        // A cover the gone track shares with a surviving track: the binding cascades, the blob stays.
        let cover = upsert_cover(&conn, &sample_cover("shared")).unwrap();
        let keep = genre_track(&conn, "/music/keep.mp3");
        set_track_cover(&mut conn, &[g, keep], cover, 1).unwrap();

        remove_missing_tracks(&mut conn, &[g]).unwrap();

        let edits: i64 = conn
            .query_row(
                "SELECT COUNT(*) FROM track_edits WHERE track_id = ?1",
                params![g],
                |r| r.get(0),
            )
            .unwrap();
        assert_eq!(edits, 0, "the edit row cascades");
        let genres: i64 = conn
            .query_row(
                "SELECT COUNT(*) FROM track_genres WHERE track_id = ?1",
                params![g],
                |r| r.get(0),
            )
            .unwrap();
        assert_eq!(genres, 0, "the genre memberships cascade");
        let binding: i64 = conn
            .query_row(
                "SELECT COUNT(*) FROM track_covers WHERE track_id = ?1",
                params![g],
                |r| r.get(0),
            )
            .unwrap();
        assert_eq!(binding, 0, "the gone track's cover binding cascades");

        // The content-addressed cover and the survivor's binding both stand.
        let covers: i64 = conn
            .query_row("SELECT COUNT(*) FROM covers WHERE id = ?1", params![cover], |r| {
                r.get(0)
            })
            .unwrap();
        assert_eq!(covers, 1, "the shared cover survives");
        assert_eq!(
            get_track_cover_id(&conn, keep).unwrap(),
            Some(cover),
            "the surviving track keeps its binding",
        );
    }

    #[test]
    fn remove_missing_never_deletes_a_present_track() {
        let mut conn = open_in_memory().unwrap();
        let g = gone(&conn, "/music/gone.mp3");
        let present = genre_track(&conn, "/music/here.mp3");

        // Both ids are passed, but the missing_at guard drops only the gone one.
        let summary = remove_missing_tracks(&mut conn, &[g, present]).unwrap();
        assert_eq!(summary.removed, 1, "only the gone track counts");
        assert!(
            get_track_source_path(&conn, present).unwrap().is_some(),
            "the present track stands",
        );
        assert!(
            get_track_source_path(&conn, g).unwrap().is_none(),
            "the gone track is dropped",
        );
    }

    #[test]
    fn remove_missing_is_idempotent_and_tolerates_absent_or_empty() {
        let mut conn = open_in_memory().unwrap();
        let g = gone(&conn, "/music/gone.mp3");

        let first = remove_missing_tracks(&mut conn, &[g]).unwrap();
        assert_eq!(first.removed, 1);

        // A second purge of the same id drops nothing.
        let second = remove_missing_tracks(&mut conn, &[g]).unwrap();
        assert_eq!(second.removed, 0);

        // An absent id and an empty list are both no-ops.
        let absent = remove_missing_tracks(&mut conn, &[9999]).unwrap();
        assert_eq!(absent.removed, 0);
        let empty = remove_missing_tracks(&mut conn, &[]).unwrap();
        assert_eq!(empty.removed, 0);
        assert_eq!(empty.albums_emptied, 0);
    }

    #[test]
    fn backfill_genres_seeds_deduped_vocabulary_and_is_idempotent() {
        let mut conn = open_in_memory().unwrap();
        let mut a = sample(1);
        a.source_path = "/music/a.mp3".to_string();
        upsert_track(&conn, &a, None).unwrap();
        let mut b = sample(1);
        b.source_path = "/music/b.mp3".to_string();
        upsert_track(&conn, &b, None).unwrap();
        let ids: Vec<i64> = conn
            .prepare("SELECT id FROM tracks ORDER BY id")
            .unwrap()
            .query_map([], |r| r.get(0))
            .unwrap()
            .collect::<rusqlite::Result<Vec<_>>>()
            .unwrap();
        let (t1, t2) = (ids[0], ids[1]);

        // Two albums whose genres are case-variants that fold to one identity.
        create_album(
            &mut conn,
            Some("A".into()),
            None,
            None,
            Some("Rock".into()),
            None,
            &[t1],
            ALBUM_KIND,
            1,
        )
        .unwrap();
        create_album(
            &mut conn,
            Some("B".into()),
            None,
            None,
            Some("rock".into()),
            None,
            &[t2],
            ALBUM_KIND,
            1,
        )
        .unwrap();

        backfill_genres_from_albums(&mut conn, 100).unwrap();

        // The vocabulary deduped to the one folded genre.
        let genres: i64 = conn
            .query_row("SELECT COUNT(*) FROM genres", [], |r| r.get(0))
            .unwrap();
        assert_eq!(genres, 1, "the two case-variants fold to one genre");
        let gid: i64 = conn
            .query_row("SELECT id FROM genres", [], |r| r.get(0))
            .unwrap();

        // Every member got its genre row at position 1, pointing at the deduped genre.
        let rows: Vec<(i64, i64, i64)> = conn
            .prepare("SELECT track_id, genre_id, position FROM track_genres ORDER BY track_id")
            .unwrap()
            .query_map([], |r| Ok((r.get(0)?, r.get(1)?, r.get(2)?)))
            .unwrap()
            .collect::<rusqlite::Result<Vec<_>>>()
            .unwrap();
        assert_eq!(rows.len(), 2, "each album member got a genre row");
        assert!(rows.iter().all(|&(_, g, pos)| g == gid && pos == 1));

        // Idempotent: a second run adds nothing, the marker short-circuits it.
        backfill_genres_from_albums(&mut conn, 200).unwrap();
        let genres_after: i64 = conn
            .query_row("SELECT COUNT(*) FROM genres", [], |r| r.get(0))
            .unwrap();
        let memberships_after: i64 = conn
            .query_row("SELECT COUNT(*) FROM track_genres", [], |r| r.get(0))
            .unwrap();
        assert_eq!(genres_after, 1, "a second run adds no genre");
        assert_eq!(memberships_after, 2, "a second run adds no membership");
    }

    // Inserts a bare track at `path` and returns its id, for the per-track genre tests.
    fn genre_track(conn: &Connection, path: &str) -> i64 {
        let mut rec = sample(1);
        rec.source_path = path.to_string();
        upsert_track(conn, &rec, None).unwrap();
        conn.query_row(
            "SELECT id FROM tracks WHERE source_path = ?1",
            params![path],
            |r| r.get(0),
        )
        .unwrap()
    }

    // A track's genre ids in stored position order.
    fn genre_ids_of(conn: &Connection, track_id: i64) -> Vec<i64> {
        conn.prepare("SELECT genre_id FROM track_genres WHERE track_id = ?1 ORDER BY position")
            .unwrap()
            .query_map(params![track_id], |r| r.get(0))
            .unwrap()
            .collect::<rusqlite::Result<Vec<_>>>()
            .unwrap()
    }

    #[test]
    fn create_genre_dedups_on_the_folded_key() {
        let conn = open_in_memory().unwrap();
        let first = create_genre(&conn, "Rock", 1).unwrap();
        // A case-variant folds to the same key and returns the existing row, not a duplicate.
        let again = create_genre(&conn, "rock", 2).unwrap();
        assert_eq!(first.id, again.id);
        assert_eq!(
            again.name, "Rock",
            "the first spelling stays the display form"
        );
        let count: i64 = conn
            .query_row("SELECT COUNT(*) FROM genres", [], |r| r.get(0))
            .unwrap();
        assert_eq!(count, 1);
    }

    #[test]
    fn create_genre_rejects_a_blank_name() {
        let conn = open_in_memory().unwrap();
        assert!(matches!(
            create_genre(&conn, "   ", 1),
            Err(WriteError::BlankGenre)
        ));
        let count: i64 = conn
            .query_row("SELECT COUNT(*) FROM genres", [], |r| r.get(0))
            .unwrap();
        assert_eq!(count, 0, "a blank name writes no row");
    }

    #[test]
    fn rename_genre_rejects_a_collision_but_allows_a_case_change() {
        let conn = open_in_memory().unwrap();
        let rock = create_genre(&conn, "Rock", 1).unwrap();
        let pop = create_genre(&conn, "Pop", 1).unwrap();

        // Renaming Pop to a spelling that folds onto Rock is rejected, never a silent merge.
        assert!(matches!(
            rename_genre(&conn, pop.id, "rock"),
            Err(WriteError::GenreExists)
        ));

        // Renaming Rock to its own case-variant is allowed and just refreshes the display name.
        rename_genre(&conn, rock.id, "ROCK").unwrap();
        let name: String = conn
            .query_row(
                "SELECT name FROM genres WHERE id = ?1",
                params![rock.id],
                |r| r.get(0),
            )
            .unwrap();
        assert_eq!(name, "ROCK");
    }

    #[test]
    fn delete_genre_cascades_off_every_track() {
        let conn = open_in_memory().unwrap();
        let t = genre_track(&conn, "/music/1.mp3");
        let g = create_genre(&conn, "Rock", 1).unwrap();
        set_track_genres(&conn, t, &[g.id]).unwrap();
        assert_eq!(genre_ids_of(&conn, t), vec![g.id]);

        delete_genre(&conn, g.id).unwrap();
        assert!(
            genre_ids_of(&conn, t).is_empty(),
            "the membership cascades away with the genre",
        );
    }

    #[test]
    fn merge_genres_repoints_tracks_and_dedups() {
        let mut conn = open_in_memory().unwrap();
        let t1 = genre_track(&conn, "/music/1.mp3");
        let t2 = genre_track(&conn, "/music/2.mp3");
        let src = create_genre(&conn, "Hip Hop", 1).unwrap();
        let dst = create_genre(&conn, "Rap", 1).unwrap();

        // t1 carries only the source; t2 already carries the target beside the source.
        set_track_genres(&conn, t1, &[src.id]).unwrap();
        set_track_genres(&conn, t2, &[dst.id, src.id]).unwrap();

        merge_genres(&mut conn, src.id, dst.id).unwrap();

        // t1 now carries the target; t2 keeps its single target row, no duplicate.
        assert_eq!(genre_ids_of(&conn, t1), vec![dst.id]);
        assert_eq!(genre_ids_of(&conn, t2), vec![dst.id]);
        let source_left: i64 = conn
            .query_row(
                "SELECT COUNT(*) FROM genres WHERE id = ?1",
                params![src.id],
                |r| r.get(0),
            )
            .unwrap();
        assert_eq!(source_left, 0, "the source genre is deleted");
    }

    #[test]
    fn set_track_genres_replaces_the_whole_list() {
        let conn = open_in_memory().unwrap();
        let t = genre_track(&conn, "/music/1.mp3");
        let a = create_genre(&conn, "A", 1).unwrap();
        let b = create_genre(&conn, "B", 1).unwrap();
        let c = create_genre(&conn, "C", 1).unwrap();

        set_track_genres(&conn, t, &[a.id, b.id]).unwrap();
        assert_eq!(genre_ids_of(&conn, t), vec![a.id, b.id]);

        // A second set replaces rather than appends, and keeps the given order.
        set_track_genres(&conn, t, &[c.id, a.id]).unwrap();
        assert_eq!(genre_ids_of(&conn, t), vec![c.id, a.id]);
    }

    #[test]
    fn add_and_remove_album_genre_hit_all_members() {
        let mut conn = open_in_memory().unwrap();
        let t1 = genre_track(&conn, "/music/1.mp3");
        let t2 = genre_track(&conn, "/music/2.mp3");
        let album = create_album(
            &mut conn,
            Some("T".into()),
            None,
            None,
            None,
            None,
            &[t1, t2],
            ALBUM_KIND,
            1,
        )
        .unwrap();
        let g = create_genre(&conn, "Rock", 1).unwrap();

        add_album_genre(&mut conn, album.id, g.id).unwrap();
        assert_eq!(genre_ids_of(&conn, t1), vec![g.id]);
        assert_eq!(genre_ids_of(&conn, t2), vec![g.id]);

        // Adding again is a no-op on members that already carry it.
        add_album_genre(&mut conn, album.id, g.id).unwrap();
        assert_eq!(genre_ids_of(&conn, t1), vec![g.id]);

        remove_album_genre(&mut conn, album.id, g.id).unwrap();
        assert!(genre_ids_of(&conn, t1).is_empty());
        assert!(genre_ids_of(&conn, t2).is_empty());
    }

    #[test]
    fn list_genres_reports_usage_counts_ordered_by_key() {
        let conn = open_in_memory().unwrap();
        let t1 = genre_track(&conn, "/music/1.mp3");
        let t2 = genre_track(&conn, "/music/2.mp3");
        let rock = create_genre(&conn, "Rock", 1).unwrap();
        let jazz = create_genre(&conn, "Jazz", 1).unwrap();

        set_track_genres(&conn, t1, &[rock.id]).unwrap();
        set_track_genres(&conn, t2, &[rock.id]).unwrap();

        let genres = list_genres(&conn).unwrap();
        assert_eq!(genres.len(), 2);
        let rock_row = genres.iter().find(|g| g.id == rock.id).unwrap();
        let jazz_row = genres.iter().find(|g| g.id == jazz.id).unwrap();
        assert_eq!(rock_row.track_count, 2, "two tracks carry Rock");
        assert_eq!(jazz_row.track_count, 0, "an unused genre stays at zero");
        assert_eq!(
            genres[0].id, jazz.id,
            "the list is ordered by the folded key, so Jazz precedes Rock",
        );
    }

    #[test]
    fn create_and_rename_playlist_tracks_name_and_updated_at() {
        let conn = open_in_memory().unwrap();
        let playlist = create_playlist(&conn, None, 100).unwrap();
        assert_eq!(playlist.name, None, "a nameless playlist stays unset");
        assert_eq!(playlist.created_at, 100);
        assert_eq!(playlist.updated_at, 100);
        assert_eq!(playlist.track_count, 0, "a fresh playlist holds nothing");

        rename_playlist(&conn, playlist.id, Some("Favourites".into()), 200).unwrap();
        let snap = load_playlists(&conn).unwrap();
        assert_eq!(snap.playlists.len(), 1);
        assert_eq!(snap.playlists[0].name.as_deref(), Some("Favourites"));
        assert_eq!(
            snap.playlists[0].updated_at, 200,
            "the rename bumps updated_at"
        );
        assert_eq!(
            snap.playlists[0].created_at, 100,
            "created_at is left untouched"
        );
    }

    #[test]
    fn set_playlist_description_round_trips_and_bumps_updated_at() {
        let conn = open_in_memory().unwrap();
        let playlist = create_playlist(&conn, Some("Mix".into()), 100).unwrap();
        assert_eq!(
            playlist.description, None,
            "a fresh playlist has no description"
        );

        set_playlist_description(&conn, playlist.id, Some("Late-night driving".into()), 200)
            .unwrap();
        let snap = load_playlists(&conn).unwrap();
        assert_eq!(
            snap.playlists[0].description.as_deref(),
            Some("Late-night driving"),
        );
        assert_eq!(
            snap.playlists[0].updated_at, 200,
            "the write bumps updated_at"
        );

        // A None clears it back to unset.
        set_playlist_description(&conn, playlist.id, None, 300).unwrap();
        let cleared = load_playlists(&conn).unwrap();
        assert_eq!(
            cleared.playlists[0].description, None,
            "None clears the description"
        );
        assert_eq!(cleared.playlists[0].updated_at, 300);
    }

    #[test]
    fn set_then_remove_playlist_cover_binds_and_clears_cover_id() {
        let conn = open_in_memory().unwrap();
        let playlist = create_playlist(&conn, None, 100).unwrap();
        // A cover row through the shared manifest; no image on disk is needed for the binding.
        let cover_id = upsert_cover(&conn, &sample_cover("abc123")).unwrap();

        set_playlist_cover(&conn, playlist.id, cover_id, 200).unwrap();
        let bound = load_playlists(&conn).unwrap();
        assert_eq!(
            bound.playlists[0].cover_id,
            Some(cover_id),
            "the cover binds"
        );
        assert_eq!(
            bound.playlists[0].updated_at, 200,
            "the bind bumps updated_at"
        );
        assert_eq!(
            get_playlist_cover_id(&conn, playlist.id).unwrap(),
            Some(cover_id)
        );

        remove_playlist_cover(&conn, playlist.id, 300).unwrap();
        let cleared = load_playlists(&conn).unwrap();
        assert_eq!(
            cleared.playlists[0].cover_id, None,
            "removal clears the cover"
        );
        assert_eq!(
            cleared.playlists[0].updated_at, 300,
            "the removal bumps updated_at"
        );
        assert_eq!(get_playlist_cover_id(&conn, playlist.id).unwrap(), None);
    }

    #[test]
    fn set_then_remove_album_cover_binds_and_clears_cover_id() {
        let mut conn = open_in_memory().unwrap();
        let t = genre_track(&conn, "/music/a.mp3");
        let album = create_album(&mut conn, None, None, None, None, None, &[t], "album", 100).unwrap();
        let cover_id = upsert_cover(&conn, &sample_cover("abc123")).unwrap();

        set_album_cover(&conn, album.id, cover_id, 200).unwrap();
        let bound = get_album(&conn, album.id).unwrap().unwrap();
        assert_eq!(bound.cover_id, Some(cover_id), "the cover binds");
        assert_eq!(bound.updated_at, 200, "the bind bumps updated_at");

        remove_album_cover(&conn, album.id, 300).unwrap();
        let cleared = get_album(&conn, album.id).unwrap().unwrap();
        assert_eq!(cleared.cover_id, None, "removal clears the cover");
        assert_eq!(cleared.updated_at, 300, "the removal bumps updated_at");
    }

    #[test]
    fn set_track_keep_own_cover_flags_only_the_listed_members() {
        let mut conn = open_in_memory().unwrap();
        let a = genre_track(&conn, "/music/a.mp3");
        let b = genre_track(&conn, "/music/b.mp3");
        let album = create_album(&mut conn, None, None, None, None, None, &[a, b], "album", 100)
            .unwrap();

        // Every membership starts at the container-cover default.
        let before = load_album_tracks(&conn).unwrap();
        assert!(
            before.iter().all(|r| !r.keep_own_cover),
            "keep_own_cover defaults off"
        );

        set_track_keep_own_cover(&mut conn, album.id, &[a], true).unwrap();
        let after = load_album_tracks(&conn).unwrap();
        let flag_of = |rows: &[AlbumTrackRow], id: i64| {
            rows.iter().find(|r| r.track_id == id).unwrap().keep_own_cover
        };
        assert!(flag_of(&after, a), "the listed member is flagged");
        assert!(!flag_of(&after, b), "an unlisted member stays at the default");

        // Clearing it back returns the membership to the container cover.
        set_track_keep_own_cover(&mut conn, album.id, &[a], false).unwrap();
        let reverted = load_album_tracks(&conn).unwrap();
        assert!(
            reverted.iter().all(|r| !r.keep_own_cover),
            "the flag clears back off"
        );
    }

    #[test]
    fn playlist_add_load_reorder_remove_and_delete() {
        let mut conn = open_in_memory().unwrap();
        let t1 = genre_track(&conn, "/music/1.mp3");
        let t2 = genre_track(&conn, "/music/2.mp3");
        // An edit-layer title resolves over the raw tag on the projection.
        set_track_edit(&conn, t1, Some("Edited One".into()), None, None, None, None, None).unwrap();

        let playlist = create_playlist(&conn, Some("Road Trip".into()), 100).unwrap();

        // The same track twice plus a second track: three appends, three slots at 1..3.
        add_tracks_to_playlist(&mut conn, playlist.id, &[t1, t1, t2], 200).unwrap();

        let snap = load_playlists(&conn).unwrap();
        assert_eq!(snap.playlists[0].track_count, 3);
        assert_eq!(
            snap.playlists[0].updated_at, 200,
            "the append bumps updated_at"
        );
        assert_eq!(snap.tracks.len(), 3, "the duplicate is its own slot");
        assert_eq!(
            snap.tracks.iter().map(|r| r.position).collect::<Vec<_>>(),
            vec![1, 2, 3],
        );
        // The two occurrences of t1 are distinct slots sharing one track_id.
        assert_ne!(
            snap.tracks[0].id, snap.tracks[1].id,
            "duplicates produce distinct slot ids",
        );
        assert_eq!(snap.tracks[0].track_id, t1);
        assert_eq!(snap.tracks[1].track_id, t1);
        assert_eq!(
            snap.tracks[0].title.as_deref(),
            Some("Edited One"),
            "the edit-layer title resolves on the slot projection",
        );

        // Reorder by slot id: the last slot moves to the front.
        let (slot_a, slot_b, slot_c) = (snap.tracks[0].id, snap.tracks[1].id, snap.tracks[2].id);
        set_playlist_order(&mut conn, playlist.id, &[slot_c, slot_a, slot_b], 300).unwrap();
        let reordered = load_playlists(&conn).unwrap();
        assert_eq!(
            reordered
                .tracks
                .iter()
                .map(|r| (r.id, r.position))
                .collect::<Vec<_>>(),
            vec![(slot_c, 1), (slot_a, 2), (slot_b, 3)],
        );

        // Remove one slot by its id: the row goes, the rest stay (a gap is fine).
        remove_playlist_slots(&mut conn, &[slot_a]).unwrap();
        let after_remove = load_playlists(&conn).unwrap();
        assert_eq!(after_remove.tracks.len(), 2);
        assert!(after_remove.tracks.iter().all(|r| r.id != slot_a));
        assert_eq!(after_remove.playlists[0].track_count, 2);

        // Delete the playlist: its remaining slots cascade away.
        delete_playlist(&conn, playlist.id).unwrap();
        let empty = load_playlists(&conn).unwrap();
        assert!(empty.playlists.is_empty());
        assert!(empty.tracks.is_empty());
    }

    // ---- Plays ----

    // A bare track row with the given id, enough to satisfy the plays foreign key.
    fn add_track(conn: &Connection, id: i64) {
        conn.execute(
            "INSERT INTO tracks (id, source_path, filename, ext, size_bytes, mtime, scanned_at)
             VALUES (?1, ?2, 'f.mp3', 'mp3', 1, 2, 3)",
            params![id, format!("/music/{id}.mp3")],
        )
        .unwrap();
    }

    // A play row with an explicit timestamp and completion flag, so the read tests order
    // deterministically instead of leaning on the wall clock insert_play stamps.
    fn add_play(conn: &Connection, track_id: i64, played_at: i64, completed: bool) {
        conn.execute(
            "INSERT INTO plays (track_id, played_at, completed) VALUES (?1, ?2, ?3)",
            params![track_id, played_at, completed],
        )
        .unwrap();
    }

    // A bare report of a listen with no detail, as an engine without the listen accounting sent it.
    fn play_report(track_id: i64, completed: bool) -> PlayReport {
        PlayReport {
            track_id,
            completed,
            started_at: None,
            listened_secs: None,
            shuffled: None,
            from: None,
            visualizer_kind: None,
            karaoke_secs: None,
        }
    }

    #[test]
    fn insert_play_records_a_stamped_row() {
        let conn = open_in_memory().unwrap();
        add_track(&conn, 1);

        insert_play(&conn, &play_report(1, true)).unwrap();

        let (track_id, played_at, completed): (i64, i64, bool) = conn
            .query_row("SELECT track_id, played_at, completed FROM plays", [], |r| {
                Ok((r.get(0)?, r.get(1)?, r.get(2)?))
            })
            .unwrap();
        assert_eq!(track_id, 1);
        assert!(played_at > 0, "the play is stamped with a real unix second");
        assert!(completed, "the completed flag is stored");
    }

    #[test]
    fn insert_play_stores_the_listen_detail() {
        let conn = open_in_memory().unwrap();
        add_track(&conn, 1);
        let report = PlayReport {
            started_at: Some(1_000),
            listened_secs: Some(181),
            shuffled: Some(false),
            from: Some(crate::audio::PlayFrom {
                kind: crate::audio::FromKind::Album,
                id: Some(7),
            }),
            visualizer_kind: Some("ridge".to_string()),
            karaoke_secs: Some(40),
            ..play_report(1, false)
        };

        insert_play(&conn, &report).unwrap();

        type Row = (i64, i64, Option<i64>, String, i64, bool, String, i64);
        let row: Row = conn
            .query_row(
                "SELECT started_at, listened_secs, tz_offset_min, source_kind, source_id, shuffled,
                        visualizer_kind, karaoke_secs FROM plays",
                [],
                |r| {
                    Ok((
                        r.get(0)?,
                        r.get(1)?,
                        r.get(2)?,
                        r.get(3)?,
                        r.get(4)?,
                        r.get(5)?,
                        r.get(6)?,
                        r.get(7)?,
                    ))
                },
            )
            .unwrap();
        assert_eq!((row.0, row.1), (1_000, 181));
        assert!(row.2.is_some(), "the local offset is stamped");
        assert_eq!((row.3.as_str(), row.4, row.5), ("album", 7, false));
        assert_eq!((row.6.as_str(), row.7), ("ridge", 40));

        // An old-shape report leaves every detail column NULL but the offset.
        insert_play(&conn, &play_report(1, true)).unwrap();
        let nulls: i64 = conn
            .query_row(
                "SELECT COUNT(*) FROM plays WHERE started_at IS NULL AND listened_secs IS NULL
                   AND source_kind IS NULL AND shuffled IS NULL AND visualizer_kind IS NULL
                   AND karaoke_secs IS NULL",
                [],
                |r| r.get(0),
            )
            .unwrap();
        assert_eq!(nulls, 1);
    }

    // A skip and two rating events for each of tracks 1 and 2, beside the plays the test adds.
    fn add_history(conn: &Connection) {
        conn.execute_batch(
            "INSERT INTO skips (track_id, started_at, ended_at, listened_secs) VALUES (1, 5, 9, 4), (2, 6, 9, 3);
             INSERT INTO rating_events (track_id, at, kind, stars) VALUES
                (1, 5, 'heart', NULL), (1, 6, 'stars', 3), (2, 5, 'heart', NULL), (2, 7, 'unheart', NULL);
             INSERT INTO track_ratings (track_id, stars, favourite, favourite_at, updated_at) VALUES
                (1, 3, 1, 5, 6);",
        )
        .unwrap();
    }

    fn count_of(conn: &Connection, table: &str) -> i64 {
        conn.query_row(&format!("SELECT COUNT(*) FROM {table}"), [], |r| r.get(0))
            .unwrap()
    }

    #[test]
    fn reset_plays_clears_one_track_or_the_whole_log() {
        let conn = open_in_memory().unwrap();
        add_track(&conn, 1);
        add_track(&conn, 2);
        add_play(&conn, 1, 10, true);
        add_play(&conn, 1, 20, false);
        add_play(&conn, 2, 30, true);
        add_history(&conn);

        reset_plays(&conn, Some(1)).unwrap();
        assert_eq!(count_of(&conn, "plays"), 1, "only track 1's plays go");
        assert_eq!(get_recently_played(&conn, 10).unwrap(), vec![2]);
        assert_eq!(count_of(&conn, "skips"), 1, "only track 1's skip goes");
        assert_eq!(
            count_of(&conn, "rating_events"),
            2,
            "only track 1's events go"
        );
        assert_eq!(
            count_of(&conn, "play_resets"),
            0,
            "a per-track reset stamps nothing"
        );
        assert_eq!(
            count_of(&conn, "track_ratings"),
            1,
            "the current rating stays"
        );

        reset_plays(&conn, None).unwrap();
        assert_eq!(count_of(&conn, "plays"), 0, "None empties the log");
        assert_eq!(count_of(&conn, "skips"), 0);
        assert_eq!(count_of(&conn, "rating_events"), 0);
        assert_eq!(
            count_of(&conn, "track_ratings"),
            1,
            "hearts and stars are not history"
        );
    }

    #[test]
    fn a_whole_log_reset_writes_one_reset_row_and_keeps_the_earlier_ones() {
        let conn = open_in_memory().unwrap();
        add_track(&conn, 1);
        add_track(&conn, 2);
        add_play(&conn, 1, 10, true);
        add_history(&conn);
        let before = now_unix();

        reset_plays(&conn, None).unwrap();
        reset_plays(&conn, None).unwrap();

        let stamps: Vec<i64> = conn
            .prepare("SELECT reset_at FROM play_resets ORDER BY id")
            .unwrap()
            .query_map([], |r| r.get(0))
            .unwrap()
            .collect::<rusqlite::Result<_>>()
            .unwrap();
        assert_eq!(stamps.len(), 2, "one row per reset, none cleared");
        assert!(stamps.iter().all(|&at| at >= before && at <= now_unix()));
    }

    #[test]
    fn get_recently_played_orders_by_latest_play_per_track() {
        let conn = open_in_memory().unwrap();
        add_track(&conn, 1);
        add_track(&conn, 2);
        // Track 1 played twice; its latest play (300) outranks track 2's single play (200).
        add_play(&conn, 1, 100, false);
        add_play(&conn, 1, 300, true);
        add_play(&conn, 2, 200, false);

        let recent = get_recently_played(&conn, 10).unwrap();
        assert_eq!(
            recent,
            vec![1, 2],
            "each track appears once, ordered by its most recent play"
        );

        // The limit caps the list to the most recent tracks.
        assert_eq!(get_recently_played(&conn, 1).unwrap(), vec![1]);
    }

    #[test]
    fn get_most_played_weights_completed_above_partial() {
        let conn = open_in_memory().unwrap();
        add_track(&conn, 1);
        add_track(&conn, 2);
        // Track 1: two completed plays score 4. Track 2: three partial plays score 3. The heavier
        // weight wins even though track 2 has more plays, so the full-play weight is what orders them.
        add_play(&conn, 1, 10, true);
        add_play(&conn, 1, 20, true);
        add_play(&conn, 2, 30, false);
        add_play(&conn, 2, 40, false);
        add_play(&conn, 2, 50, false);

        let most = get_most_played(&conn, 10, None).unwrap();
        assert_eq!(most, vec![1, 2], "a full play outweighs a partial");

        // `since` windows the count: with a floor above track 1's plays, only track 2's later plays
        // count, so track 1 drops out entirely.
        let windowed = get_most_played(&conn, 10, Some(25)).unwrap();
        assert_eq!(windowed, vec![2], "a since floor excludes older plays");
    }

    #[test]
    fn get_recently_played_rows_dedupes_and_carries_counts() {
        let conn = open_in_memory().unwrap();
        add_track(&conn, 1);
        add_track(&conn, 2);
        // Track 1 played twice, one full and one partial; track 2 once. Track 1's latest play (300)
        // outranks track 2's (200), so it leads.
        add_play(&conn, 1, 100, true);
        add_play(&conn, 1, 300, false);
        add_play(&conn, 2, 200, true);

        let rows = get_recently_played_rows(&conn, None).unwrap();
        assert_eq!(rows.len(), 2, "one row per track");
        assert_eq!(rows[0].track_id, 1);
        assert_eq!(rows[0].last_played_at, 300, "the latest play stamps the row");
        assert_eq!(rows[0].play_count, 2);
        assert_eq!(rows[0].completed_count, 1, "one of the two plays ran to the end");
        assert_eq!(rows[1].track_id, 2);
        assert_eq!(rows[1].play_count, 1);

        // The limit caps to the most recent tracks; None returned them all above.
        let capped = get_recently_played_rows(&conn, Some(1)).unwrap();
        assert_eq!(capped.len(), 1);
        assert_eq!(capped[0].track_id, 1);
    }

    #[test]
    fn get_most_played_rows_orders_by_raw_count() {
        let conn = open_in_memory().unwrap();
        add_track(&conn, 1);
        add_track(&conn, 2);
        // Track 1: two completed plays. Track 2: three partial plays. Raw count puts track 2 first,
        // even though the completed-weighted score would favor track 1 - this read counts plays.
        add_play(&conn, 1, 10, true);
        add_play(&conn, 1, 20, true);
        add_play(&conn, 2, 30, false);
        add_play(&conn, 2, 40, false);
        add_play(&conn, 2, 50, false);

        let rows = get_most_played_rows(&conn, None, None).unwrap();
        assert_eq!(rows.len(), 2);
        assert_eq!(rows[0].track_id, 2, "more plays leads, regardless of completion");
        assert_eq!(rows[0].play_count, 3);
        assert_eq!(rows[0].completed_count, 0);
        assert_eq!(rows[0].last_played_at, 50, "the latest play breaks a count tie");
        assert_eq!(rows[1].track_id, 1);
        assert_eq!(rows[1].play_count, 2);
        assert_eq!(rows[1].completed_count, 2);

        // The limit caps the ranking; None returned the whole list above.
        let capped = get_most_played_rows(&conn, Some(1), None).unwrap();
        assert_eq!(capped.len(), 1);
        assert_eq!(capped[0].track_id, 2);

        // `since` windows the count: a floor above track 1's plays and track 2's first play drops
        // track 1 out and cuts track 2's count to the two later plays.
        let windowed = get_most_played_rows(&conn, None, Some(35)).unwrap();
        assert_eq!(windowed.len(), 1, "a since floor drops a track with no play in the window");
        assert_eq!(windowed[0].track_id, 2);
        assert_eq!(windowed[0].play_count, 2, "only plays at or after the floor count");
    }

    #[test]
    fn get_rediscover_rows_applies_both_thresholds_exclusively() {
        let conn = open_in_memory().unwrap();
        for id in 1..=4 {
            add_track(&conn, id);
        }
        // Track 1: 2 old plays, below the minimum. Track 2: 3 plays, latest exactly at `before`, so
        // not before it. Track 3: 3 plays, latest one second earlier, qualifies. Track 4: 3 old plays
        // plus one recent play, so its latest play disqualifies it.
        for t in [10, 20] {
            add_play(&conn, 1, t, true);
        }
        for t in [10, 20, 1000] {
            add_play(&conn, 2, t, false);
        }
        for t in [10, 20, 999] {
            add_play(&conn, 3, t, true);
        }
        for t in [10, 20, 30, 2000] {
            add_play(&conn, 4, t, true);
        }

        let rows = get_rediscover_rows(&conn, 3, 1000, 10).unwrap();
        assert_eq!(rows.len(), 1);
        assert_eq!(rows[0].track_id, 3);
        assert_eq!(rows[0].play_count, 3);
        assert_eq!(rows[0].last_played_at, 999);
        assert_eq!(rows[0].completed_count, 3);
    }

    #[test]
    fn get_rediscover_rows_orders_by_count_then_latest_play_and_limits() {
        let conn = open_in_memory().unwrap();
        for id in 1..=4 {
            add_track(&conn, id);
        }
        // Track 1: 5 plays. Tracks 2 and 3: 3 plays, track 3 played later. Track 4: 4 plays.
        for t in 1..=5 {
            add_play(&conn, 1, t, true);
        }
        for t in [10, 11, 12] {
            add_play(&conn, 2, t, true);
        }
        for t in [10, 11, 50] {
            add_play(&conn, 3, t, true);
        }
        for t in 20..24 {
            add_play(&conn, 4, t, true);
        }

        let ids: Vec<i64> = get_rediscover_rows(&conn, 3, 1000, 10)
            .unwrap()
            .iter()
            .map(|r| r.track_id)
            .collect();
        assert_eq!(ids, vec![1, 4, 3, 2], "count first, a tie by the later play");

        let capped = get_rediscover_rows(&conn, 3, 1000, 2).unwrap();
        assert_eq!(capped.len(), 2);
        assert_eq!(capped[1].track_id, 4);
    }

    // Plan rows for the rediscover read, joined into one string for assertions and printing.
    fn rediscover_plan(conn: &Connection) -> String {
        let mut stmt = conn
            .prepare(
                "EXPLAIN QUERY PLAN SELECT track_id, COUNT(*), MAX(played_at), SUM(completed) \
                 FROM plays GROUP BY track_id \
                 HAVING COUNT(*) >= ?1 AND MAX(played_at) < ?2 \
                 ORDER BY COUNT(*) DESC, MAX(played_at) DESC LIMIT ?3",
            )
            .unwrap();
        stmt.query_map(params![3, 1000, 10], |r| r.get::<_, String>(3))
            .unwrap()
            .map(|d| d.unwrap())
            .collect::<Vec<_>>()
            .join(" | ")
    }

    #[test]
    fn get_rediscover_rows_reads_plays_through_the_track_index() {
        let conn = open_in_memory().unwrap();
        let plan = rediscover_plan(&conn);
        assert!(plan.contains("idx_plays_track_at"), "plan: {plan}");
        assert!(!plan.contains("SCAN plays |") && !plan.ends_with("SCAN plays"), "plan: {plan}");
    }

    #[test]
    #[ignore = "timing run on a 50k-track, 250k-play fixture"]
    fn get_rediscover_rows_timing_on_the_large_fixture() {
        let mut conn = open_in_memory().unwrap();
        let tx = conn.transaction().unwrap();
        for id in 1..=50_000i64 {
            tx.execute(
                "INSERT INTO tracks (id, source_path, filename, ext, size_bytes, mtime, scanned_at)
                 VALUES (?1, ?2, 'f.mp3', 'mp3', 1, 2, 3)",
                params![id, format!("/music/{id}.mp3")],
            )
            .unwrap();
        }
        for n in 0..250_000i64 {
            let track = 1 + (n * 7919) % 50_000;
            tx.execute(
                "INSERT INTO plays (track_id, played_at, completed) VALUES (?1, ?2, ?3)",
                params![track, 1_000_000 + n * 13, n % 3 == 0],
            )
            .unwrap();
        }
        tx.commit().unwrap();

        println!("plan: {}", rediscover_plan(&conn));
        let started = std::time::Instant::now();
        let rows = get_rediscover_rows(&conn, 3, 1_000_000 + 250_000 * 13, 50).unwrap();
        println!("rediscover: {} rows in {:?}", rows.len(), started.elapsed());
        assert_eq!(rows.len(), 50);
    }

    #[test]
    fn get_play_timeline_lists_every_play_newest_first() {
        let conn = open_in_memory().unwrap();
        add_track(&conn, 1);
        add_track(&conn, 2);
        // Track 1 played twice, track 2 once. The timeline keeps every play, not deduped, so track 1
        // shows up as two distinct rows.
        add_play(&conn, 1, 100, true);
        add_play(&conn, 2, 200, false);
        add_play(&conn, 1, 300, true);

        let rows = get_play_timeline(&conn, None).unwrap();
        assert_eq!(rows.len(), 3, "one row per play, no dedup");
        assert_eq!(rows[0].track_id, 1, "the newest play leads");
        assert_eq!(rows[0].played_at, 300);
        assert!(rows[0].completed, "the completed flag round-trips");
        assert_eq!(rows[1].track_id, 2);
        assert!(!rows[1].completed, "a partial play round-trips as false");
        assert_eq!(rows[2].played_at, 100, "the oldest play sits last");
        assert_eq!(
            rows.iter().filter(|r| r.track_id == 1).count(),
            2,
            "a repeated track is two rows, not one"
        );
        // Each play carries its own id, so repeats are distinguishable.
        assert_ne!(rows[0].play_id, rows[2].play_id);

        // The limit bounds the log to the newest plays; None returned the whole log above.
        let capped = get_play_timeline(&conn, Some(2)).unwrap();
        assert_eq!(capped.len(), 2);
        assert_eq!(capped[0].played_at, 300, "the bounded read stays newest-first");
        assert_eq!(capped[1].played_at, 200);
    }
}
