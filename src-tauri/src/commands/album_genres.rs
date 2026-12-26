/*
 * The IPC commands of an album's tick view: the one save and the replay of its receipt.
 */

// -- Library Imports --
use tauri::AppHandle;

// -- Local Imports --
use crate::db;
use crate::dto::{NewGenre, TrackGenreChange, TrackGenreList};

/// Saves the genre lists of the album's changed tracks and returns the undo receipt.
#[tauri::command]
pub async fn save_album_genres(
    album_id: i64,
    tracks: Vec<TrackGenreList>,
    new_genres: Vec<NewGenre>,
    app: AppHandle,
) -> Result<Vec<TrackGenreChange>, String> {
    super::in_write_lane(&app, move |state| {
        let conn = state
            .db
            .lock()
            .map_err(|_| "index is unavailable".to_string())?;
        db::save_album_genres(&conn, album_id, &tracks, &new_genres, super::now_unix())
            .map_err(|e| e.to_string())
    })
    .await
}

/// Undoes (`redo` false) or redoes a save from its receipt.
#[tauri::command]
pub async fn replay_album_genres(
    changes: Vec<TrackGenreChange>,
    redo: bool,
    app: AppHandle,
) -> Result<(), String> {
    super::in_write_lane(&app, move |state| {
        let conn = state
            .db
            .lock()
            .map_err(|_| "index is unavailable".to_string())?;
        db::replay_album_genres(&conn, &changes, redo).map_err(|e| e.to_string())
    })
    .await
}
