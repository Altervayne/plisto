/*
 * The IPC command surface for organizing tracks into albums: create and delete albums, move or
 * add tracks under single membership, reorder, edit album and per-track fields, and bind an album
 * cover. Every write goes through the shared read connection's Mutex - the same single writer the
 * cover commands use, no third connection - and each multi-statement command runs in one
 * transaction. The single edits go through the write lane, off the main thread and in order. The album cover reuses the cover pipeline: decode and cache off the runtime thread,
 * then write the manifest row and the binding together. load_organization is the load-all snapshot
 * the frontend hydrates its organize state from.
 */

// -- Library Imports --
use std::collections::HashSet;
use std::sync::Arc;
use std::time::{Duration, Instant};

use rusqlite::Connection;
use tauri::{AppHandle, State};

// -- Local Imports --
use super::restore_points::point_before;
use crate::bootlog::BootLog;
use crate::db;
use crate::dto::{
    AlbumFields, AlbumRow, AppliedResult, CoverRef, CoverSource, GenreRemovalImpact, GenreRow,
    OrganizationSnapshot, TagAlbumPlan, TagAlbumReceipt, TagAlbumTarget, TrackDisplay, TrackEdit,
    TrackEditFields, TrackOverride, TrackPlacement,
};
use crate::scan_lock::{acquire_scan_lock, Holder};
use crate::state::AppState;

/// Creates an album from a track selection: inserts the album, appends the tracks in order, and
/// pre-fills the cover from a shared folder cover when every track lives in the same folder. The
/// suggested title/artist/year/genre come from the frontend; the backend only pre-fills the cover.
#[tauri::command]
pub async fn create_album(
    title: Option<String>,
    album_artist: Option<String>,
    year: Option<i64>,
    genre: Option<String>,
    track_ids: Vec<i64>,
    app: AppHandle,
) -> Result<AlbumRow, String> {
    super::in_write_lane(&app, move |state| {
        let mut conn = state
            .db
            .lock()
            .map_err(|_| "index is unavailable".to_string())?;
        let cover_id = resolve_prefill_cover(&conn, &track_ids).map_err(|e| e.to_string())?;
        db::create_album(
            &mut conn,
            title,
            album_artist,
            year,
            genre,
            cover_id,
            &track_ids,
            db::ALBUM_KIND,
            super::now_unix(),
        )
        .map_err(|e| e.to_string())
    })
    .await
}

/// Files many groups of loose tracks at once, each into a new album or an existing one, in one
/// transaction. Each new album's cover is pre-filled the way create_album does it. Returns the
/// receipt the frontend holds for undo and redo. Rejects while a scan runs, and rejects the whole
/// batch when any plan no longer fits the library. A restore point is staged first; a point that cannot
/// be taken is logged and the batch still runs.
#[tauri::command]
pub async fn create_albums_from_tags(
    plans: Vec<TagAlbumPlan>,
    state: State<'_, AppState>,
    boot_log: State<'_, BootLog>,
) -> Result<TagAlbumReceipt, String> {
    with_scan_guard(&state, |conn| {
        point_before(&state, &boot_log, "tags_apply");
        let covers = plans
            .iter()
            .map(|plan| match plan.target {
                TagAlbumTarget::New { .. } => resolve_prefill_cover(conn, &plan.track_ids),
                TagAlbumTarget::Existing { .. } => Ok(None),
            })
            .collect::<rusqlite::Result<Vec<_>>>()
            .map_err(|e| e.to_string())?;
        db::create_albums_from_tags(conn, &plans, &covers, super::now_unix())
            .map_err(|e| e.to_string())
    })
}

/// Undoes an albums-from-tags batch from its receipt. Rejects while a scan runs, and changes nothing
/// when the receipt's rows have drifted since.
#[tauri::command]
pub async fn revert_albums_from_tags(
    receipt: TagAlbumReceipt,
    state: State<'_, AppState>,
) -> Result<(), String> {
    with_scan_guard(&state, |conn| {
        db::revert_albums_from_tags(conn, &receipt).map_err(|e| e.to_string())
    })
}

/// Redoes a reverted albums-from-tags batch under the same album ids. Rejects while a scan runs, and
/// changes nothing when the receipt no longer fits the library.
#[tauri::command]
pub async fn reapply_albums_from_tags(
    receipt: TagAlbumReceipt,
    state: State<'_, AppState>,
) -> Result<(), String> {
    with_scan_guard(&state, |conn| {
        db::reapply_albums_from_tags(conn, &receipt).map_err(|e| e.to_string())
    })
}

/// Runs a batch write under the same scan lock the purge command takes, so it never races a scan on
/// the WAL, then releases the lock whatever the outcome. Its callers are async so the wait for a
/// preempted background pass never holds the main thread.
pub(super) fn with_scan_guard<T>(
    state: &AppState,
    write: impl FnOnce(&mut Connection) -> Result<T, String>,
) -> Result<T, String> {
    let _lock = acquire_scan_lock(state, Holder::User)?;
    let mut conn = state
        .db
        .lock()
        .map_err(|_| "index is unavailable".to_string())?;
    write(&mut conn)
}

/// Promotes one loose track into a single: an album-of-one with kind='single', its release fields
/// seeded from the track's raw tags. The single's cover resolves from the member track's own art,
/// so no pre-fill is written here.
#[tauri::command]
pub async fn create_single(track_id: i64, app: AppHandle) -> Result<AlbumRow, String> {
    super::in_write_lane(&app, move |state| {
        let mut conn = state
            .db
            .lock()
            .map_err(|_| "index is unavailable".to_string())?;
        db::create_single(&mut conn, track_id, super::now_unix()).map_err(|e| e.to_string())
    })
    .await
}

/// Deletes an album. Its playlist entries become its tracks, membership cascades away, and the
/// tracks themselves stay and fall back to loose. A single is a plain album row, so this un-singles
/// it too: its one member falls back to loose.
#[tauri::command]
pub async fn delete_album(album_id: i64, app: AppHandle) -> Result<(), String> {
    super::in_write_lane(&app, move |state| {
        let mut conn = state
            .db
            .lock()
            .map_err(|_| "index is unavailable".to_string())?;
        db::delete_album(&mut conn, album_id).map_err(|e| e.to_string())
    })
    .await
}

/// Assigns tracks to an album under single membership: a track already elsewhere moves here, a
/// loose track is appended, a track already here is left in place.
#[tauri::command]
pub async fn add_tracks_to_album(
    album_id: i64,
    track_ids: Vec<i64>,
    app: AppHandle,
) -> Result<(), String> {
    super::in_write_lane(&app, move |state| {
        let mut conn = state
            .db
            .lock()
            .map_err(|_| "index is unavailable".to_string())?;
        db::add_tracks_to_album(&mut conn, album_id, &track_ids).map_err(|e| e.to_string())
    })
    .await
}

/// Sets one member's position within its disc and its keep-own-cover flag. Membership only: the
/// track's edits are untouched.
#[tauri::command]
pub async fn set_member_placement(
    album_id: i64,
    track_id: i64,
    track_no: Option<i64>,
    keep_own_cover: bool,
    app: AppHandle,
) -> Result<(), String> {
    super::in_write_lane(&app, move |state| {
        let mut conn = state
            .db
            .lock()
            .map_err(|_| "index is unavailable".to_string())?;
        db::set_member_placement(&mut conn, album_id, track_id, track_no, keep_own_cover)
            .map_err(|e| e.to_string())
    })
    .await
}

/// Removes tracks from an album. They become loose again; their rows are untouched.
#[tauri::command]
pub async fn remove_tracks_from_album(
    album_id: i64,
    track_ids: Vec<i64>,
    app: AppHandle,
) -> Result<(), String> {
    super::in_write_lane(&app, move |state| {
        let mut conn = state
            .db
            .lock()
            .map_err(|_| "index is unavailable".to_string())?;
        db::remove_tracks_from_album(&mut conn, album_id, &track_ids).map_err(|e| e.to_string())
    })
    .await
}

/// Replaces an album's title, artist, year and genre with the given full set (a None clears one).
#[tauri::command]
pub async fn set_album_fields(
    album_id: i64,
    fields: AlbumFields,
    app: AppHandle,
) -> Result<(), String> {
    super::in_write_lane(&app, move |state| {
        let conn = state
            .db
            .lock()
            .map_err(|_| "index is unavailable".to_string())?;
        db::set_album_fields(
            &conn,
            album_id,
            fields.title,
            fields.album_artist,
            fields.year,
            fields.genre,
            super::now_unix(),
        )
        .map_err(|e| e.to_string())
    })
    .await
}

/// Replaces one membership row's overrides and numbering with the given full set. The raw source
/// cache stays intact.
#[tauri::command]
pub async fn set_track_overrides(
    album_id: i64,
    track_id: i64,
    over: TrackOverride,
    app: AppHandle,
) -> Result<(), String> {
    super::in_write_lane(&app, move |state| {
        let conn = state
            .db
            .lock()
            .map_err(|_| "index is unavailable".to_string())?;
        db::set_track_overrides(
            &conn,
            album_id,
            track_id,
            over.title_override,
            over.artist_override,
            over.track_no,
            over.disc_no,
        )
        .map_err(|e| e.to_string())
    })
    .await
}

/// Imports a picked image as an album's cover. The image is decoded and both cache sizes are
/// written before any DB row is touched, so an unreadable file leaves nothing half-written. The
/// manifest row and the binding land together in one transaction. Returns the peek-size cover.
#[tauri::command]
pub async fn set_album_cover(
    album_id: i64,
    src_path: String,
    state: State<'_, AppState>,
) -> Result<CoverRef, String> {
    let created_at = super::now_unix();
    let covers_dir = state.covers_dir.clone();
    let guard = Arc::clone(&state.covers_in_flight);
    let src = src_path.clone();

    let (record, detail_path, width, height) = tauri::async_runtime::spawn_blocking(move || {
        super::covers::import_from_disk(&covers_dir, &guard, &src, created_at)
    })
    .await
    .map_err(|_| "cover task failed to run".to_string())??;

    // Write only after a clean decode: the manifest row and the album binding land together.
    {
        let mut conn = state
            .db
            .lock()
            .map_err(|_| "index is unavailable".to_string())?;
        let tx = conn.transaction().map_err(|e| e.to_string())?;
        let cover_id = db::upsert_cover(&tx, &record).map_err(|e| e.to_string())?;
        db::set_album_cover(&tx, album_id, cover_id, created_at).map_err(|e| e.to_string())?;
        tx.commit().map_err(|e| e.to_string())?;
    }

    Ok(CoverRef {
        path: detail_path,
        width,
        height,
        source: CoverSource::Imported,
        library_id: None,
    })
}

/// Clears the cover the user bound to an album and bumps updated_at. An album falls back to a member
/// track's art, so it stays covered by its members rather than art-less.
#[tauri::command]
pub async fn remove_album_cover(album_id: i64, app: AppHandle) -> Result<(), String> {
    super::in_write_lane(&app, move |state| {
        let conn = state
            .db
            .lock()
            .map_err(|_| "index is unavailable".to_string())?;
        db::remove_album_cover(&conn, album_id, super::now_unix()).map_err(|e| e.to_string())
    })
    .await
}

/// Sets the keep-own-cover flag on the given memberships of one album. The list serves single-track
/// and multi-select alike. A flagged track embeds its own art on export instead of the album cover.
#[tauri::command]
pub async fn set_track_keep_own_cover(
    album_id: i64,
    track_ids: Vec<i64>,
    value: bool,
    app: AppHandle,
) -> Result<(), String> {
    super::in_write_lane(&app, move |state| {
        let mut conn = state
            .db
            .lock()
            .map_err(|_| "index is unavailable".to_string())?;
        db::set_track_keep_own_cover(&mut conn, album_id, &track_ids, value)
            .map_err(|e| e.to_string())
    })
    .await
}

/// The whole genre vocabulary, each entry with its usage count.
#[tauri::command]
pub fn list_genres(state: State<'_, AppState>) -> Result<Vec<GenreRow>, String> {
    let conn = state
        .db
        .lock()
        .map_err(|_| "index is unavailable".to_string())?;
    db::list_genres(&conn).map_err(|e| e.to_string())
}

/// Creates a genre, or returns the existing row when its folded spelling already exists.
#[tauri::command]
pub async fn create_genre(name: String, app: AppHandle) -> Result<GenreRow, String> {
    super::in_write_lane(&app, move |state| {
        let conn = state
            .db
            .lock()
            .map_err(|_| "index is unavailable".to_string())?;
        db::create_genre(&conn, &name, super::now_unix()).map_err(|e| e.to_string())
    })
    .await
}

/// Renames a genre; a rename that collides with another genre's folded key is rejected.
#[tauri::command]
pub async fn rename_genre(id: i64, name: String, app: AppHandle) -> Result<(), String> {
    super::in_write_lane(&app, move |state| {
        let conn = state
            .db
            .lock()
            .map_err(|_| "index is unavailable".to_string())?;
        db::rename_genre(&conn, id, &name).map_err(|e| e.to_string())
    })
    .await
}

/// Deletes a genre; it cascades off every track that carried it.
#[tauri::command]
pub async fn delete_genre(id: i64, app: AppHandle) -> Result<(), String> {
    super::in_write_lane(&app, move |state| {
        let conn = state
            .db
            .lock()
            .map_err(|_| "index is unavailable".to_string())?;
        db::delete_genre(&conn, id).map_err(|e| e.to_string())
    })
    .await
}

/// How many distinct tracks carry a genre, for the counted confirm before deleting it.
#[tauri::command]
pub fn genre_removal_impact(
    id: i64,
    state: State<'_, AppState>,
) -> Result<GenreRemovalImpact, String> {
    let conn = state
        .db
        .lock()
        .map_err(|_| "index is unavailable".to_string())?;
    let tracks = db::genre_removal_impact(&conn, id).map_err(|e| e.to_string())?;
    Ok(GenreRemovalImpact { tracks })
}

/// Folds one genre into another: source-carrying tracks keep the target, then the source is deleted.
#[tauri::command]
pub async fn merge_genres(
    source_id: i64,
    target_id: i64,
    app: AppHandle,
) -> Result<(), String> {
    super::in_write_lane(&app, move |state| {
        let mut conn = state
            .db
            .lock()
            .map_err(|_| "index is unavailable".to_string())?;
        db::merge_genres(&mut conn, source_id, target_id).map_err(|e| e.to_string())
    })
    .await
}

/// Replaces one track's whole genre list with `genre_ids`, in order. Works for a loose track too.
#[tauri::command]
pub async fn set_track_genres(
    track_id: i64,
    genre_ids: Vec<i64>,
    app: AppHandle,
) -> Result<(), String> {
    super::in_write_lane(&app, move |state| {
        let conn = state
            .db
            .lock()
            .map_err(|_| "index is unavailable".to_string())?;
        db::set_track_genres(&conn, track_id, &genre_ids).map_err(|e| e.to_string())
    })
    .await
}

/// Bulk-adds a genre to every member of an album, skipping members that already carry it.
#[tauri::command]
pub async fn add_album_genre(
    album_id: i64,
    genre_id: i64,
    app: AppHandle,
) -> Result<(), String> {
    super::in_write_lane(&app, move |state| {
        let mut conn = state
            .db
            .lock()
            .map_err(|_| "index is unavailable".to_string())?;
        db::add_album_genre(&mut conn, album_id, genre_id).map_err(|e| e.to_string())
    })
    .await
}

/// Bulk-removes a genre from every member of an album.
#[tauri::command]
pub async fn remove_album_genre(
    album_id: i64,
    genre_id: i64,
    app: AppHandle,
) -> Result<(), String> {
    super::in_write_lane(&app, move |state| {
        let mut conn = state
            .db
            .lock()
            .map_err(|_| "index is unavailable".to_string())?;
        db::remove_album_genre(&mut conn, album_id, genre_id).map_err(|e| e.to_string())
    })
    .await
}

/// Force-applies an album's chosen fallback fields onto every member track, overwriting each
/// member's own edit for those fields. `album_artist` and `year` overlay the album's value onto the
/// member's edit row - a None album value clears that member field - leaving title/artist/album/disc
/// and the unchosen field in place; `genre` unifies the members to the union of their genres, so no
/// member loses one. Album NAME is deliberately excluded - export already hard-replaces it. Holds the
/// DB lock once for the whole batch. Returns how many members were touched; all-false touches none.
#[tauri::command]
pub async fn apply_album_fields_to_members(
    album_id: i64,
    album_artist: bool,
    year: bool,
    genre: bool,
    app: AppHandle,
) -> Result<AppliedResult, String> {
    super::in_write_lane(&app, move |state| {
        let conn = state
            .db
            .lock()
            .map_err(|_| "index is unavailable".to_string())?;
        let tracks = apply_album_fields(&conn, album_id, album_artist, year, genre)
            .map_err(|e| e.to_string())?;
        Ok(AppliedResult { tracks })
    })
    .await
}

/// The lock-free core of the force-apply: reads the album row once for its album_artist/year, gathers
/// its members in track order, and writes each one's chosen columns. Genre unification takes the union
/// of all members' genre ids in a stable first-seen order, computed before the loop so every member
/// lands the same list; the union already holds each member's own genres, so the additive rewrite
/// loses none. Returns the member count touched; no chosen field writes nothing and returns zero.
fn apply_album_fields(
    conn: &Connection,
    album_id: i64,
    album_artist: bool,
    year: bool,
    genre: bool,
) -> rusqlite::Result<i64> {
    if !album_artist && !year && !genre {
        return Ok(0);
    }
    let Some(album) = db::get_album(conn, album_id)? else {
        return Ok(0);
    };
    let members = db::album_member_track_ids(conn, album_id)?;

    // The genre union across the members, deduped in first-seen order over the deterministic
    // load_track_genre_ids_for read, so the unified list holds steady and drops no member's genre.
    let union: Vec<i64> = if genre {
        let mut seen: HashSet<i64> = HashSet::new();
        let mut ids: Vec<i64> = Vec::new();
        for (_, genre_id) in db::load_track_genre_ids_for(conn, &members)? {
            if seen.insert(genre_id) {
                ids.push(genre_id);
            }
        }
        ids
    } else {
        Vec::new()
    };

    for &track_id in &members {
        // Overlay only the chosen release fields onto the member's edit, carrying the rest of its row -
        // title, artist, album, disc, and the unchosen field - through untouched.
        if album_artist || year {
            let current = db::get_track_edit(conn, track_id)?;
            db::set_track_edit(
                conn,
                track_id,
                current.title,
                current.artist,
                current.album,
                if album_artist {
                    album.album_artist.clone()
                } else {
                    current.album_artist
                },
                if year { album.year } else { current.year },
                current.disc_no,
            )?;
        }
        if genre {
            db::set_track_genres(conn, track_id, &union)?;
        }
    }

    Ok(members.len() as i64)
}

/// Replaces one track's whole edit-layer metadata with the given full set (a null clears one). The
/// Files-view full editor's write; works for a loose track too.
#[tauri::command]
pub async fn set_track_edit(
    track_id: i64,
    fields: TrackEditFields,
    app: AppHandle,
) -> Result<(), String> {
    super::in_write_lane(&app, move |state| {
        let conn = state
            .db
            .lock()
            .map_err(|_| "index is unavailable".to_string())?;
        db::set_track_edit(
            &conn,
            track_id,
            fields.title,
            fields.artist,
            fields.album,
            fields.album_artist,
            fields.year,
            fields.disc_no,
        )
        .map_err(|e| e.to_string())
    })
    .await
}

/// Reads one track's raw edit-layer overrides and its genres, to hydrate the Files-view editor.
#[tauri::command]
pub fn get_track_edit(track_id: i64, state: State<'_, AppState>) -> Result<TrackEdit, String> {
    let conn = state
        .db
        .lock()
        .map_err(|_| "index is unavailable".to_string())?;
    db::get_track_edit(&conn, track_id).map_err(|e| e.to_string())
}

/// Reads one track's resolved display title and artist by id, for a satellite webview that has no
/// library store to read - the tray popup and the pop-out name the current track through this.
#[tauri::command]
pub fn get_track_display(
    track_id: i64,
    state: State<'_, AppState>,
) -> Result<TrackDisplay, String> {
    resolve_track_display(state.inner(), track_id)
}

/// Resolves a track's display title and artist. An ad-hoc track has no index row: its title and
/// artist come from the stash, no DB lock taken; a missing entry reads as empty. A library track
/// coalesces the edit layer over the raw tag through the DB as before.
pub(crate) fn resolve_track_display(
    state: &AppState,
    track_id: i64,
) -> Result<TrackDisplay, String> {
    if crate::adhoc::is_ad_hoc(track_id) {
        let stash = state
            .ad_hoc
            .lock()
            .map_err(|_| "player is unavailable".to_string())?;
        return Ok(match stash.get(&track_id) {
            Some(track) => TrackDisplay {
                title: Some(track.title.clone()),
                artist: track.artist.clone(),
            },
            None => TrackDisplay {
                title: None,
                artist: None,
            },
        });
    }
    let conn = state
        .db
        .lock()
        .map_err(|_| "index is unavailable".to_string())?;
    db::get_track_display(&conn, track_id).map_err(|e| e.to_string())
}

/// Applies a whole album layout atomically: each member's disc and its per-disc track number.
#[tauri::command]
pub async fn set_album_layout(
    album_id: i64,
    placements: Vec<TrackPlacement>,
    app: AppHandle,
) -> Result<(), String> {
    super::in_write_lane(&app, move |state| {
        let mut conn = state
            .db
            .lock()
            .map_err(|_| "index is unavailable".to_string())?;
        db::set_album_layout(&mut conn, album_id, &placements).map_err(|e| e.to_string())
    })
    .await
}

/// Loads the whole organize state in one lock: every album with its track count, every membership
/// row with its per-track genres, and the genre vocabulary. Mirrors the list_tracks load-all shape.
/// Async so a wait on the index lock never holds the main thread or other IPC replies.
#[tauri::command]
pub async fn load_organization(
    state: State<'_, AppState>,
    boot_log: State<'_, BootLog>,
) -> Result<OrganizationSnapshot, String> {
    let started = Instant::now();
    let mut lock_wait = Duration::ZERO;
    let result = read_organization(&state, started, &mut lock_wait);
    boot_log.log_command(
        "load_organization",
        lock_wait,
        started.elapsed(),
        result.as_ref().err().map(String::as_str),
    );
    result
}

/// The read itself; the index lock is released before it returns.
fn read_organization(
    state: &AppState,
    started: Instant,
    lock_wait: &mut Duration,
) -> Result<OrganizationSnapshot, String> {
    let conn = state
        .db
        .lock()
        .map_err(|_| "index is unavailable".to_string());
    *lock_wait = started.elapsed();
    let conn = conn?;
    let albums = db::load_albums(&conn).map_err(|e| e.to_string())?;
    let mut membership = db::load_album_tracks(&conn).map_err(|e| e.to_string())?;
    let genres = db::list_genres(&conn).map_err(|e| e.to_string())?;

    // Group each track's genres from the vocabulary join (position order) and attach them to the
    // flat membership rows, so the drawer hydrates per-track genres in the same load-all call.
    let pairs = db::load_track_genre_ids(&conn).map_err(|e| e.to_string())?;
    let mut by_track: std::collections::HashMap<i64, Vec<i64>> = std::collections::HashMap::new();
    for (track_id, genre_id) in pairs {
        by_track.entry(track_id).or_default().push(genre_id);
    }
    for row in &mut membership {
        row.genre_ids = by_track.remove(&row.track_id).unwrap_or_default();
    }

    Ok(OrganizationSnapshot {
        albums,
        membership,
        genres,
    })
}

/// The create-time cover pre-fill: the folder cover shared by the whole selection, or None when
/// the tracks span more than one folder, a track is unknown, or that folder has no cover set. The
/// folder is derived the same way a folder cover is keyed, so the two line up.
fn resolve_prefill_cover(conn: &Connection, track_ids: &[i64]) -> rusqlite::Result<Option<i64>> {
    let mut folder: Option<String> = None;
    for &track_id in track_ids {
        let Some(source_path) = db::get_track_source_path(conn, track_id)? else {
            return Ok(None);
        };
        let this = crate::normalize::folder_of(&source_path);
        match &folder {
            None => folder = Some(this),
            Some(prev) if *prev != this => return Ok(None),
            _ => {}
        }
    }

    match folder {
        Some(f) => db::get_folder_cover(conn, &f),
        None => Ok(None),
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::covers::InFlightGuard;
    use crate::model::CoverRecord;
    use image::{DynamicImage, ImageFormat, Rgb, RgbImage};
    use std::io::Cursor;
    use std::path::{Path, PathBuf};
    use std::sync::atomic::{AtomicU32, Ordering};

    // A unique throwaway directory under the system temp dir, removed on drop.
    struct TempDir {
        path: PathBuf,
    }

    impl TempDir {
        fn new(tag: &str) -> Self {
            static COUNTER: AtomicU32 = AtomicU32::new(0);
            let n = COUNTER.fetch_add(1, Ordering::Relaxed);
            let nanos = std::time::SystemTime::now()
                .duration_since(std::time::UNIX_EPOCH)
                .unwrap()
                .as_nanos();
            let path = std::env::temp_dir().join(format!(
                "plisto_org_{tag}_{}_{n}_{nanos}",
                std::process::id()
            ));
            std::fs::create_dir_all(&path).unwrap();
            Self { path }
        }
    }

    impl Drop for TempDir {
        fn drop(&mut self) {
            let _ = std::fs::remove_dir_all(&self.path);
        }
    }

    // A solid-colour PNG of the given size, in memory.
    fn png_bytes(width: u32, height: u32, colour: [u8; 3]) -> Vec<u8> {
        let img = RgbImage::from_pixel(width, height, Rgb(colour));
        let mut buf = Cursor::new(Vec::new());
        DynamicImage::ImageRgb8(img)
            .write_to(&mut buf, ImageFormat::Png)
            .unwrap();
        buf.into_inner()
    }

    // Inserts a bare track row at the given source path and returns its id.
    fn insert_track(conn: &Connection, source_path: &str) -> i64 {
        conn.execute(
            "INSERT INTO tracks (source_path, filename, ext, size_bytes, mtime, has_embedded_cover, scanned_at)
             VALUES (?1, 'song.mp3', 'mp3', 10, 20, 0, 30)",
            rusqlite::params![source_path],
        )
        .unwrap();
        conn.last_insert_rowid()
    }

    // A manifest record with the given content hash, for seeding a folder cover.
    fn sample_cover(hash: &str) -> CoverRecord {
        CoverRecord {
            content_hash: hash.to_string(),
            source_kind: "imported".to_string(),
            origin_path: None,
            width: 10,
            height: 10,
            byte_len: 1,
            created_at: 1,
        }
    }

    // The membership as (track_id, track_no) pairs in stored order.
    fn membership_order(conn: &Connection) -> Vec<(i64, Option<i64>)> {
        db::load_album_tracks(conn)
            .unwrap()
            .iter()
            .map(|r| (r.track_id, r.track_no))
            .collect()
    }

    #[test]
    fn create_album_appends_tracks_in_order_and_prefills_cover() {
        let mut conn = db::open_in_memory().unwrap();
        let a = insert_track(&conn, "/music/album/1.mp3");
        let b = insert_track(&conn, "/music/album/2.mp3");
        let c = insert_track(&conn, "/music/album/3.mp3");

        // A folder cover on the shared parent seeds the album's cover.
        let cover = db::upsert_cover(&conn, &sample_cover("hash")).unwrap();
        db::set_folder_cover(&conn, "/music/album", cover, 5).unwrap();

        let cover_id = resolve_prefill_cover(&conn, &[a, b, c]).unwrap();
        let album = db::create_album(
            &mut conn,
            Some("T".into()),
            None,
            None,
            None,
            cover_id,
            &[a, b, c],
            "album",
            100,
        )
        .unwrap();

        assert_eq!(album.track_count, 3);
        assert_eq!(album.cover_id, Some(cover));
        assert_eq!(
            membership_order(&conn),
            vec![(a, Some(1)), (b, Some(2)), (c, Some(3))],
        );
    }

    #[test]
    fn create_album_leaves_cover_null_when_folders_differ() {
        let mut conn = db::open_in_memory().unwrap();
        let a = insert_track(&conn, "/music/one/1.mp3");
        let b = insert_track(&conn, "/music/two/2.mp3");

        // A cover on only one of the two folders must not seed a mixed-folder album.
        let cover = db::upsert_cover(&conn, &sample_cover("hash")).unwrap();
        db::set_folder_cover(&conn, "/music/one", cover, 5).unwrap();

        let cover_id = resolve_prefill_cover(&conn, &[a, b]).unwrap();
        assert_eq!(cover_id, None);
        let album = db::create_album(
            &mut conn,
            None,
            None,
            None,
            None,
            cover_id,
            &[a, b],
            "album",
            100,
        )
        .unwrap();
        assert_eq!(album.cover_id, None);
    }

    #[test]
    fn add_tracks_moves_single_membership_and_is_a_noop_when_present() {
        let mut conn = db::open_in_memory().unwrap();
        let t = insert_track(&conn, "/music/a/1.mp3");
        let album_a =
            db::create_album(&mut conn, None, None, None, None, None, &[t], "album", 1).unwrap();
        let album_b =
            db::create_album(&mut conn, None, None, None, None, None, &[], "album", 1).unwrap();

        // Moving t into B leaves it in B only: A's membership is gone.
        db::add_tracks_to_album(&mut conn, album_b.id, &[t]).unwrap();
        let rows = db::load_album_tracks(&conn).unwrap();
        assert_eq!(rows.len(), 1);
        assert_eq!(rows[0].album_id, album_b.id);
        assert_eq!(rows[0].track_id, t);
        let position = rows[0].track_no;
        let _ = album_a;

        // Adding it to B again changes nothing.
        db::add_tracks_to_album(&mut conn, album_b.id, &[t]).unwrap();
        let rows = db::load_album_tracks(&conn).unwrap();
        assert_eq!(rows.len(), 1);
        assert_eq!(rows[0].track_no, position);
    }

    #[test]
    fn delete_album_drops_membership_but_keeps_tracks() {
        let mut conn = db::open_in_memory().unwrap();
        let t = insert_track(&conn, "/m/1.mp3");
        let album =
            db::create_album(&mut conn, None, None, None, None, None, &[t], "album", 1).unwrap();

        db::delete_album(&mut conn, album.id).unwrap();

        assert!(db::load_album_tracks(&conn).unwrap().is_empty());
        let tracks: i64 = conn
            .query_row("SELECT COUNT(*) FROM tracks", [], |r| r.get(0))
            .unwrap();
        assert_eq!(tracks, 1, "the track row itself survives");
    }

    #[test]
    fn load_organization_returns_albums_with_counts_and_membership() {
        let mut conn = db::open_in_memory().unwrap();
        let a = insert_track(&conn, "/m/1.mp3");
        let b = insert_track(&conn, "/m/2.mp3");
        let album = db::create_album(
            &mut conn,
            Some("T".into()),
            None,
            None,
            None,
            None,
            &[a, b],
            "album",
            1,
        )
        .unwrap();

        let albums = db::load_albums(&conn).unwrap();
        assert_eq!(albums.len(), 1);
        assert_eq!(albums[0].id, album.id);
        assert_eq!(albums[0].track_count, 2);
        assert_eq!(db::load_album_tracks(&conn).unwrap().len(), 2);
    }

    #[test]
    fn add_tracks_to_a_single_is_rejected() {
        let mut conn = db::open_in_memory().unwrap();
        let one = insert_track(&conn, "/music/a/1.mp3");
        let two = insert_track(&conn, "/music/a/2.mp3");
        let single = db::create_single(&mut conn, one, 1).unwrap();

        let result = db::add_tracks_to_album(&mut conn, single.id, &[two]);
        assert!(matches!(result, Err(db::WriteError::AddToSingle)));

        // The single still holds only its one member; the guard rolled the add back.
        let rows = db::load_album_tracks(&conn).unwrap();
        assert_eq!(rows.len(), 1);
        assert_eq!(rows[0].track_id, one);
    }

    #[test]
    fn delete_album_on_a_single_returns_its_track_to_unsorted() {
        let mut conn = db::open_in_memory().unwrap();
        let t = insert_track(&conn, "/music/loose/hit.mp3");
        let single = db::create_single(&mut conn, t, 1).unwrap();
        assert_eq!(single.kind, "single");

        db::delete_album(&mut conn, single.id).unwrap();

        assert!(
            db::load_album_tracks(&conn).unwrap().is_empty(),
            "the single's membership is cascaded away",
        );
        let tracks: i64 = conn
            .query_row("SELECT COUNT(*) FROM tracks", [], |r| r.get(0))
            .unwrap();
        assert_eq!(tracks, 1, "the track row survives, now loose again");
    }

    #[test]
    fn load_organization_returns_albums_and_singles_each_with_kind() {
        let mut conn = db::open_in_memory().unwrap();
        let a = insert_track(&conn, "/music/album/1.mp3");
        let b = insert_track(&conn, "/music/album/2.mp3");
        let s = insert_track(&conn, "/music/loose/hit.mp3");
        let album = db::create_album(
            &mut conn,
            Some("T".into()),
            None,
            None,
            None,
            None,
            &[a, b],
            "album",
            1,
        )
        .unwrap();
        let single = db::create_single(&mut conn, s, 1).unwrap();

        let albums = db::load_albums(&conn).unwrap();
        assert_eq!(albums.len(), 2, "both buckets load in one snapshot");
        let album_row = albums.iter().find(|r| r.id == album.id).unwrap();
        let single_row = albums.iter().find(|r| r.id == single.id).unwrap();
        assert_eq!(album_row.kind, "album");
        assert_eq!(album_row.track_count, 2);
        assert_eq!(single_row.kind, "single");
        assert_eq!(single_row.track_count, 1);
    }

    #[test]
    fn set_album_cover_binds_and_caches_the_thumb() {
        let mut conn = db::open_in_memory().unwrap();
        let covers = TempDir::new("covers");
        let guard = InFlightGuard::default();
        let t = insert_track(&conn, "/m/1.mp3");
        let album =
            db::create_album(&mut conn, None, None, None, None, None, &[t], "album", 1).unwrap();

        // The picked image lives outside the music folder; import only reads it.
        let picked = covers.path.join("picked.png");
        std::fs::write(&picked, png_bytes(64, 64, [10, 20, 30])).unwrap();

        let (record, detail_path, width, height) = super::super::covers::import_from_disk(
            &covers.path,
            &guard,
            &picked.to_string_lossy(),
            100,
        )
        .unwrap();
        let cover_id = db::upsert_cover(&conn, &record).unwrap();
        db::set_album_cover(&conn, album.id, cover_id, 200).unwrap();

        let reloaded = db::get_album(&conn, album.id).unwrap().unwrap();
        assert_eq!(reloaded.cover_id, Some(cover_id));
        assert_eq!(reloaded.updated_at, 200);
        assert_eq!((width, height), (64, 64));
        assert!(
            Path::new(&detail_path).exists(),
            "the cached detail thumb exists"
        );
    }

    #[test]
    fn apply_album_fields_forces_chosen_fields_and_leaves_the_rest() {
        let mut conn = db::open_in_memory().unwrap();
        let a = insert_track(&conn, "/music/album/1.mp3");
        let b = insert_track(&conn, "/music/album/2.mp3");
        let album = db::create_album(
            &mut conn,
            Some("T".into()),
            Some("Various".into()),
            Some(2020),
            None,
            None,
            &[a, b],
            "album",
            1,
        )
        .unwrap();

        // Member a diverges: its own album_artist and year edit, and one of the two genres.
        let jazz = db::create_genre(&conn, "Jazz", 1).unwrap().id;
        let funk = db::create_genre(&conn, "Funk", 1).unwrap().id;
        db::set_track_edit(&conn, a, None, None, None, Some("Solo A".into()), Some(1999), None)
            .unwrap();
        db::set_track_genres(&conn, a, &[jazz]).unwrap();
        db::set_track_genres(&conn, b, &[funk]).unwrap();

        // Force album artist and genre, but not year.
        let touched = apply_album_fields(&conn, album.id, true, false, true).unwrap();
        assert_eq!(touched, 2);

        for id in [a, b] {
            let edit = db::get_track_edit(&conn, id).unwrap();
            assert_eq!(
                edit.album_artist.as_deref(),
                Some("Various"),
                "the album artist is forced onto every member",
            );
            let mut genres = edit.genre_ids.clone();
            genres.sort_unstable();
            let mut union = vec![jazz, funk];
            union.sort_unstable();
            assert_eq!(genres, union, "every member carries the unified genre set");
        }

        // Year was not chosen: a's own edit stands, b never gained one.
        assert_eq!(db::get_track_edit(&conn, a).unwrap().year, Some(1999));
        assert_eq!(db::get_track_edit(&conn, b).unwrap().year, None);
    }

    #[test]
    fn track_display_reads_ad_hoc_from_the_stash_and_library_from_the_db() {
        let conn = db::open_in_memory().unwrap();
        // A library track carries a raw title and artist the DB path resolves.
        conn.execute(
            "INSERT INTO tracks (source_path, filename, ext, size_bytes, mtime, has_embedded_cover, scanned_at, raw_title, raw_artist)
             VALUES ('/m/a.mp3', 'a.mp3', 'mp3', 1, 2, 0, 3, 'Library Title', 'Library Artist')",
            [],
        )
        .unwrap();
        let lib_id = conn.last_insert_rowid();

        let covers = TempDir::new("display");
        let state = AppState::for_test(conn, covers.path.clone());

        // An ad-hoc entry under a negative id, distinct from the library title.
        let neg = crate::adhoc::next_ad_hoc_id();
        state.ad_hoc.lock().unwrap().insert(
            neg,
            crate::adhoc::AdHocTrack {
                title: "Ad Hoc Title".to_string(),
                artist: Some("Ad Hoc Artist".to_string()),
                cover: None,
                path: None,
                lyrics: None,
            },
        );

        // The negative id resolves from the stash.
        let adhoc = resolve_track_display(&state, neg).unwrap();
        assert_eq!(adhoc.title.as_deref(), Some("Ad Hoc Title"));
        assert_eq!(adhoc.artist.as_deref(), Some("Ad Hoc Artist"));

        // The positive id still hits the DB path.
        let lib = resolve_track_display(&state, lib_id).unwrap();
        assert_eq!(lib.title.as_deref(), Some("Library Title"));
        assert_eq!(lib.artist.as_deref(), Some("Library Artist"));

        // A negative id with no stash entry reads as empty rather than erroring.
        let missing = resolve_track_display(&state, -999_999).unwrap();
        assert_eq!(missing.title, None);
        assert_eq!(missing.artist, None);
    }
}
