/*
 * The IPC commands for album notes. A note touches the database only, so the save takes the plain db
 * lock and no scan lock, through the write lane so two saves land in the order they were made.
 */

// -- Library Imports --
use tauri::{AppHandle, State};

// -- Local Imports --
use crate::db;
use crate::dto::AlbumNote;
use crate::state::AppState;

/// The album's note, None when it has none.
#[tauri::command]
pub fn get_album_note(
    album_id: i64,
    state: State<'_, AppState>,
) -> Result<Option<AlbumNote>, String> {
    let conn = state
        .db
        .lock()
        .map_err(|_| "index is unavailable".to_string())?;
    db::album_note(&conn, album_id).map_err(|e| e.to_string())
}

/// Saves the album's note, trimmed, and returns it as stored; a None or blank body clears it and
/// returns None. Refused for an unknown album or a body past 500 characters.
#[tauri::command]
pub async fn set_album_note(
    album_id: i64,
    body: Option<String>,
    app: AppHandle,
) -> Result<Option<AlbumNote>, String> {
    super::in_write_lane(&app, move |state| {
        let conn = state
            .db
            .lock()
            .map_err(|_| "index is unavailable".to_string())?;
        db::set_album_note(&conn, album_id, body.as_deref(), super::now_unix())
    })
    .await
}
