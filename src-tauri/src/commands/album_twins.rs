/*
 * The IPC command surface for same-named albums: the dismissed-twin set. Detection runs in the
 * frontend; these only persist its outcome, holding the index lock briefly.
 */

// -- Library Imports --
use tauri::State;

// -- Local Imports --
use crate::db;
use crate::dto::AlbumPair;
use crate::state::AppState;

/// Marks every pair among the given plain albums as not twins.
#[tauri::command]
pub fn dismiss_album_twins(album_ids: Vec<i64>, state: State<'_, AppState>) -> Result<(), String> {
    let mut conn = state
        .db
        .lock()
        .map_err(|_| "index is unavailable".to_string())?;
    db::dismiss_album_twins(&mut conn, &album_ids, super::now_unix()).map_err(|e| e.to_string())
}

/// Clears every dismissed pair among the given albums.
#[tauri::command]
pub fn undismiss_album_twins(
    album_ids: Vec<i64>,
    state: State<'_, AppState>,
) -> Result<(), String> {
    let mut conn = state
        .db
        .lock()
        .map_err(|_| "index is unavailable".to_string())?;
    db::undismiss_album_twins(&mut conn, &album_ids).map_err(|e| e.to_string())
}

/// Every dismissed pair, lower id first.
#[tauri::command]
pub fn list_album_twin_dismissals(state: State<'_, AppState>) -> Result<Vec<AlbumPair>, String> {
    let conn = state
        .db
        .lock()
        .map_err(|_| "index is unavailable".to_string())?;
    db::list_album_twin_dismissals(&conn).map_err(|e| e.to_string())
}
