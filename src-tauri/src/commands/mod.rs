/*
 * The IPC command surface for scanning and reading the index. scan_workspace runs the pipeline
 * on a blocking thread and awaits it, so the runtime stays free to service cancel_scan; the scan
 * lock rejects a second concurrent scan. list_tracks reads through the shared read connection,
 * building its SQL through the pure allowlisted query builder; get_tracks_by_ids reuses the same
 * projection for the rows a background sync changed.
 */

// -- Module Declarations --
pub mod album_back;
pub mod album_genres;
pub mod album_notes;
pub mod album_covers;
pub mod track_covers;
pub mod album_twins;
pub mod auto_covers;
pub mod bulk_edit;
pub mod cover_library;
pub mod covers;
pub mod diagnostics;
pub mod discovery;
pub mod duplicates;
pub mod export;
pub mod extract;
pub mod file_writes;
pub mod genres;
pub mod home_pins;
#[cfg(windows)]
pub mod kept_backups;
pub mod library_sync;
mod list_query;
pub mod locate_folder;
pub mod loudness;
pub mod lyrics;
pub mod lyrics_peaks;
#[cfg(windows)]
pub mod lyrics_write;
pub mod missing;
pub mod organize;
pub mod player;
pub mod player_wave;
pub mod plays;
pub mod playlist_export;
pub mod playlists;
pub mod plugin_call;
pub mod plugin_dev;
pub mod plugin_events;
pub mod plugin_fetch;
#[cfg(windows)]
pub mod plugin_status;
pub mod plugin_ui;
pub mod plugin_vis;
pub mod plugin_vis_record;
pub mod plugins;
#[cfg(debug_assertions)]
pub mod probes;
pub mod ratings;
pub mod relocate;
pub mod restore;
pub mod restore_points;
pub mod roots;
pub mod sandbox_check;
pub mod scan_issues;
pub mod settings;
pub mod splice;
#[cfg(windows)]
pub mod stamp;
pub mod stream;
#[cfg(windows)]
pub mod trim_replace;
pub mod visualizer;
pub mod window;
pub mod year;

// -- Library Imports --
use std::collections::HashMap;
use std::path::PathBuf;
use std::sync::atomic::Ordering;

use tauri::ipc::Channel;
use tauri::{AppHandle, Manager, State};

// -- Local Imports --
use crate::db;
use crate::dto::{ListTracksResponse, ScanProgress, ScanSummary, SortSpec, TrackRow};
use crate::library_sync::SyncCmd;
use crate::lyrics::model::LyricsKind;
use crate::scan::{self, ScanEmit};
use crate::scan_lock::{acquire_scan_lock, Holder};
use crate::state::AppState;
use list_query::{build_ids_query, build_list_query};

/// Scans `path` into the index, streaming progress over `on_progress` and returning the summary.
/// Rejects while another scan is running. Resets the cancel flag at the start so a prior cancel
/// does not stop this run. The single-root entry: it gets-or-creates a root for `path`, then runs
/// the root-aware scan over just it, so the current single-folder frontend keeps working.
#[tauri::command]
pub async fn scan_workspace(
    path: String,
    on_progress: Channel<ScanProgress>,
    state: State<'_, AppState>,
) -> Result<ScanSummary, String> {
    let _lock = acquire_scan_lock(&state, Holder::User)?;
    state.cancel.store(false, Ordering::SeqCst);

    let scanned_at = now_unix();

    // Get-or-create the root for this path under the write lock, then walk just it.
    let root = (|| -> Result<scan::ScanRoot, String> {
        let conn = state
            .db
            .lock()
            .map_err(|_| "index is unavailable".to_string())?;
        let (id, real) =
            db::get_or_create_root(&conn, &path, scanned_at).map_err(|e| e.to_string())?;
        Ok(scan::ScanRoot {
            id,
            path: PathBuf::from(real),
            units: None,
        })
    })()?;
    let _ = state.library_sync.send(SyncCmd::RootsChanged);

    roots::run_scan_blocking(&state, vec![root], scanned_at, on_progress).await
}

/// Waits until every lane write that started before it has finished, for a read on a connection of its
/// own that must see the edit the screen already shows.
pub(crate) async fn after_lane_writes(app: &AppHandle) {
    drop(app.state::<AppState>().write_lane.lock().await);
}

/// Sends a scan's progress ticks over a user command's channel. The changed ids are for the
/// background sync; a user scan reloads the whole index when it ends.
pub(crate) fn forward_progress(channel: &Channel<ScanProgress>, emit: ScanEmit) {
    if let ScanEmit::Progress(p) = emit {
        let _ = channel.send(p);
    }
}

/// Runs a write on the shared connection on a blocking thread, once every lane write that started
/// before it has finished. A write waiting on a scan's lock then never stalls the main thread, and two
/// writes of the same value land in the order they were sent. While it runs, a scan writer gives way.
pub(crate) async fn in_write_lane<T: Send + 'static>(
    app: &AppHandle,
    work: impl FnOnce(&AppState) -> Result<T, String> + Send + 'static,
) -> Result<T, String> {
    let state = app.state::<AppState>();
    let _turn = state.write_lane.lock().await;
    let worker = app.clone();
    tauri::async_runtime::spawn_blocking(move || {
        let _waiting = db::wait_to_write();
        work(&worker.state::<AppState>())
    })
    .await
        .map_err(|_| "the write task failed to run".to_string())?
}

/// Signals a running scan to stop. The workers stop feeding, the writer commits what it has,
/// and the summary reports the run as cancelled. A running background sync session stops too.
#[tauri::command]
pub fn cancel_scan(state: State<'_, AppState>) -> Result<(), String> {
    state.cancel_count.fetch_add(1, Ordering::SeqCst);
    state.cancel.store(true, Ordering::SeqCst);
    if state.bg_active.load(Ordering::SeqCst) {
        state.bg_cancel.store(true, Ordering::SeqCst);
    }
    Ok(())
}

/// Returns a window of indexed tracks plus the full count for the current filter. With no
/// offset and no limit it returns every matching row (the load-all path). An out-of-allowlist
/// sort column is rejected before any SQL runs.
#[tauri::command]
pub fn list_tracks(
    state: State<'_, AppState>,
    filter: Option<String>,
    sort: Option<SortSpec>,
    offset: Option<u32>,
    limit: Option<u32>,
) -> Result<ListTracksResponse, String> {
    let query = build_list_query(filter.as_deref(), sort.as_ref(), offset, limit)?;

    let conn = state
        .db
        .lock()
        .map_err(|_| "index is unavailable".to_string())?;

    // A single LIKE term bound to ?1 when a filter is present; no params otherwise.
    let bind: Vec<String> = query.like_term.iter().cloned().collect();

    let total: u32 = conn
        .query_row(
            &query.count_sql,
            rusqlite::params_from_iter(bind.iter()),
            |r| r.get(0),
        )
        .map_err(|e| e.to_string())?;

    let mut stmt = conn.prepare(&query.rows_sql).map_err(|e| e.to_string())?;
    let mut rows = stmt
        .query_map(rusqlite::params_from_iter(bind.iter()), row_from_sql)
        .map_err(|e| e.to_string())?
        .collect::<rusqlite::Result<Vec<TrackRow>>>()
        .map_err(|e| e.to_string())?;
    attach_genres(&conn, &mut rows)?;

    Ok(ListTracksResponse { rows, total })
}

// Ids bound per statement, well under SQLite's bound-parameter limit.
const IDS_PER_QUERY: usize = 500;

/// The rows for `ids`, shaped exactly as list_tracks returns them (edits joined, genres attached),
/// so a changed row can replace its copy without a full reload. An id with no row is left out.
#[tauri::command]
pub fn get_tracks_by_ids(
    ids: Vec<i64>,
    state: State<'_, AppState>,
) -> Result<Vec<TrackRow>, String> {
    let conn = state
        .db
        .lock()
        .map_err(|_| "index is unavailable".to_string())?;
    let mut rows = Vec::with_capacity(ids.len());
    for chunk in ids.chunks(IDS_PER_QUERY) {
        let mut stmt = conn
            .prepare(&build_ids_query(chunk.len()))
            .map_err(|e| e.to_string())?;
        let found = stmt
            .query_map(rusqlite::params_from_iter(chunk.iter()), row_from_sql)
            .map_err(|e| e.to_string())?
            .collect::<rusqlite::Result<Vec<TrackRow>>>()
            .map_err(|e| e.to_string())?;
        rows.extend(found);
    }
    attach_genres(&conn, &mut rows)?;
    Ok(rows)
}

/// Fills each row's genre ids. Genre is per-track and multi-valued, so it rides beside the flat
/// projection: a second grouped read scoped to just these ids. The genres arrive ordered by
/// position, so grouping keeps display order; a track with none keeps its empty vec.
fn attach_genres(conn: &rusqlite::Connection, rows: &mut [TrackRow]) -> Result<(), String> {
    let track_ids: Vec<i64> = rows.iter().map(|r| r.id).collect();
    let mut by_track: HashMap<i64, Vec<i64>> = HashMap::new();
    for (track_id, genre_id) in
        db::load_track_genre_ids_for(conn, &track_ids).map_err(|e| e.to_string())?
    {
        by_track.entry(track_id).or_default().push(genre_id);
    }
    for row in rows {
        if let Some(ids) = by_track.remove(&row.id) {
            row.genre_ids = ids;
        }
    }
    Ok(())
}

/// Maps one result row into a TrackRow. The column order matches the projection in the query
/// builder.
fn row_from_sql(r: &rusqlite::Row<'_>) -> rusqlite::Result<TrackRow> {
    Ok(TrackRow {
        id: r.get(0)?,
        source_path: r.get(1)?,
        filename: r.get(2)?,
        ext: r.get(3)?,
        size_bytes: r.get(4)?,
        mtime: r.get(5)?,
        duration_secs: r.get(6)?,
        raw_title: r.get(7)?,
        raw_artist: r.get(8)?,
        raw_album: r.get(9)?,
        raw_album_artist: r.get(10)?,
        raw_track_no: r.get(11)?,
        raw_disc_no: r.get(12)?,
        raw_year: r.get(13)?,
        raw_genre: r.get(14)?,
        scanned_at: r.get(15)?,
        missing_at: r.get(16)?,
        display_path: r.get(17)?,
        title_edit: r.get(18)?,
        artist_edit: r.get(19)?,
        album_edit: r.get(20)?,
        album_artist_edit: r.get(21)?,
        year_edit: r.get(22)?,
        disc_edit: r.get(23)?,
        lyrics: LyricsKind::listed(
            r.get::<_, Option<String>>(24)?.as_deref(),
            r.get::<_, Option<String>>(25)?.as_deref(),
        ),
        raw_rating: r.get(26)?,
        stars: r.get(27)?,
        favourite: r.get::<_, Option<bool>>(28)?.unwrap_or(false),
        favourite_at: r.get(29)?,
        added_at: r.get(30)?,
        // Attached after the window is read, scoped to just these track ids.
        genre_ids: Vec::new(),
    })
}

/// Current wall-clock time as whole seconds since the Unix epoch, stamped onto every row a scan
/// writes.
pub(crate) fn now_unix() -> i64 {
    std::time::SystemTime::now()
        .duration_since(std::time::UNIX_EPOCH)
        .map(|d| d.as_secs() as i64)
        .unwrap_or(0)
}

#[cfg(test)]
mod tests {
    use super::*;

    // Every row for `ids`, through the list projection.
    fn rows_for(conn: &rusqlite::Connection, ids: &[i64]) -> Vec<TrackRow> {
        conn.prepare(&build_ids_query(ids.len()))
            .unwrap()
            .query_map(rusqlite::params_from_iter(ids.iter()), row_from_sql)
            .unwrap()
            .collect::<rusqlite::Result<_>>()
            .unwrap()
    }

    #[test]
    fn the_projection_carries_ratings_and_the_first_seen_stamp() {
        let conn = db::open_in_memory().unwrap();
        let mut ids = Vec::new();
        for path in ["/m/a.mp3", "/m/b.mp3", "/m/c.mp3"] {
            conn.execute(
                "INSERT INTO tracks (source_path, filename, ext, size_bytes, mtime, scanned_at, added_at)
                 VALUES (?1, 'f.mp3', 'mp3', 10, 20, 30, 30)",
                [path],
            )
            .unwrap();
            ids.push(conn.last_insert_rowid());
        }
        let (rated, hearted, untouched) = (ids[0], ids[1], ids[2]);
        conn.execute("UPDATE tracks SET raw_rating = 4 WHERE id = ?1", [rated])
            .unwrap();
        db::set_stars(&conn, &[rated], 2, 40).unwrap();
        db::set_favourite(&conn, &[hearted], true, 50).unwrap();

        let shape = |r: &TrackRow| {
            (
                r.raw_rating,
                r.stars,
                r.favourite,
                r.favourite_at,
                r.added_at,
            )
        };
        let mut rows = rows_for(&conn, &ids);
        rows.sort_by_key(|r| r.id);
        assert_eq!(rows[0].id, rated);
        assert_eq!(shape(&rows[0]), (Some(4), Some(2), false, None, Some(30)));
        assert_eq!(rows[1].id, hearted);
        assert_eq!(shape(&rows[1]), (None, None, true, Some(50), Some(30)));
        assert_eq!(rows[2].id, untouched);
        assert_eq!(shape(&rows[2]), (None, None, false, None, Some(30)));
    }
}
