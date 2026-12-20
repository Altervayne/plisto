/*
 * The IPC reads behind the back of an album sleeve: its history from the play log, and its credits
 * from the member files. The credits read holds the index lock only for the path query; the files
 * are opened on a blocking thread after it is released.
 */

// -- Library Imports --
use std::path::PathBuf;

use rusqlite::params;
use tauri::{AppHandle, Manager};

// -- Local Imports --
use crate::credits::read_credits;
use crate::db::year_review;
use crate::dto::{AlbumCredits, AlbumHistory};
use crate::state::AppState;

/// When the album was filed, first and last played, and how many times it was listened to.
#[tauri::command]
pub async fn get_album_history(album_id: i64, app: AppHandle) -> Result<AlbumHistory, String> {
    read(app, move |conn| {
        year_review::album_sleeve_history(conn, album_id)
    })
    .await
}

/// The distinct composers and labels of the album's files, read on demand.
#[tauri::command]
pub async fn get_album_credits(album_id: i64, app: AppHandle) -> Result<AlbumCredits, String> {
    let paths = read(app, move |conn| member_paths(conn, album_id)).await?;
    tauri::async_runtime::spawn_blocking(move || read_credits(&paths))
        .await
        .map_err(|_| "credits task failed to run".to_string())
}

// The member files in album order, by the path the player opens.
fn member_paths(conn: &rusqlite::Connection, album_id: i64) -> rusqlite::Result<Vec<PathBuf>> {
    let mut stmt = conn.prepare(
        "SELECT COALESCE(t.display_path, t.source_path)
         FROM album_tracks at JOIN tracks t ON t.id = at.track_id
         WHERE at.album_id = ?1 ORDER BY at.track_no, t.id",
    )?;
    let rows = stmt.query_map(params![album_id], |r| r.get::<_, String>(0))?;
    rows.map(|p| p.map(PathBuf::from)).collect()
}

// Runs `query` on a blocking thread under the index lock.
async fn read<T: Send + 'static>(
    app: AppHandle,
    query: impl FnOnce(&rusqlite::Connection) -> rusqlite::Result<T> + Send + 'static,
) -> Result<T, String> {
    tauri::async_runtime::spawn_blocking(move || {
        let state = app.state::<AppState>();
        let conn = state
            .db
            .lock()
            .map_err(|_| "index is unavailable".to_string())?;
        query(&conn).map_err(|e| e.to_string())
    })
    .await
    .map_err(|_| "album back task failed to run".to_string())?
}
