/*
 * The IPC command surface for pinned Home boxes: the load-all read, create (empty or from a playlist),
 * rename, delete, add tracks, albums or a playlist, remove and restore items, and reorder. Each write
 * takes the shared index lock like the playlist commands, and the multi-statement ones run in one
 * transaction. Adds return the new item ids and a removal returns the rows it took, so the frontend's
 * undo can reverse either without an entry on the organize stack.
 */

// -- Library Imports --
use std::time::{Duration, Instant};

use tauri::State;

// -- Local Imports --
use crate::bootlog::BootLog;
use crate::db;
use crate::dto::{PinCopyResult, PinItemRow, PinRow};
use crate::state::AppState;

/// Every pinned box and every item across them, in one lock. Async so a wait on the index lock never
/// holds the main thread or other IPC replies.
#[tauri::command]
pub async fn list_pins(
    state: State<'_, AppState>,
    boot_log: State<'_, BootLog>,
) -> Result<(Vec<PinRow>, Vec<PinItemRow>), String> {
    let started = Instant::now();
    let mut lock_wait = Duration::ZERO;
    let result = read_pins(&state, started, &mut lock_wait);
    boot_log.log_command(
        "list_pins",
        lock_wait,
        started.elapsed(),
        result.as_ref().err().map(String::as_str),
    );
    result
}

/// The read itself; the index lock is released before it returns.
fn read_pins(
    state: &AppState,
    started: Instant,
    lock_wait: &mut Duration,
) -> Result<(Vec<PinRow>, Vec<PinItemRow>), String> {
    let conn = state
        .db
        .lock()
        .map_err(|_| "index is unavailable".to_string());
    *lock_wait = started.elapsed();
    let conn = conn?;
    db::list_pins(&conn).map_err(|e| e.to_string())
}

/// Creates an empty box, returning its row.
#[tauri::command]
pub fn create_pin(
    label: String,
    mode: String,
    state: State<'_, AppState>,
) -> Result<PinRow, String> {
    let conn = state
        .db
        .lock()
        .map_err(|_| "index is unavailable".to_string())?;
    db::create_pin(&conn, &label, &mode, super::now_unix()).map_err(|e| e.to_string())
}

/// Creates a box holding a playlist's tracks and albums in playlist order. Refuses an empty playlist.
#[tauri::command]
pub fn create_pin_from_playlist(
    label: String,
    mode: String,
    playlist_id: i64,
    state: State<'_, AppState>,
) -> Result<PinRow, String> {
    let mut conn = state
        .db
        .lock()
        .map_err(|_| "index is unavailable".to_string())?;
    db::create_pin_from_playlist(&mut conn, &label, &mode, playlist_id, super::now_unix())
        .map_err(|e| e.to_string())
}

/// Renames a box and bumps its updated_at.
#[tauri::command]
pub fn rename_pin(pin_id: i64, label: String, state: State<'_, AppState>) -> Result<(), String> {
    let conn = state
        .db
        .lock()
        .map_err(|_| "index is unavailable".to_string())?;
    db::rename_pin(&conn, pin_id, &label, super::now_unix()).map_err(|e| e.to_string())
}

/// Deletes a box and its items. The tracks and albums themselves stay.
#[tauri::command]
pub fn delete_pin(pin_id: i64, state: State<'_, AppState>) -> Result<(), String> {
    let conn = state
        .db
        .lock()
        .map_err(|_| "index is unavailable".to_string())?;
    db::delete_pin(&conn, pin_id).map_err(|e| e.to_string())
}

/// Appends tracks the box does not hold yet, returning the new item ids.
#[tauri::command]
pub fn add_pin_tracks(
    pin_id: i64,
    track_ids: Vec<i64>,
    state: State<'_, AppState>,
) -> Result<Vec<i64>, String> {
    let mut conn = state
        .db
        .lock()
        .map_err(|_| "index is unavailable".to_string())?;
    db::add_pin_tracks(&mut conn, pin_id, &track_ids, super::now_unix()).map_err(|e| e.to_string())
}

/// Appends albums the box does not hold yet, returning the new item ids. A single lands as its track.
#[tauri::command]
pub fn add_pin_albums(
    pin_id: i64,
    album_ids: Vec<i64>,
    state: State<'_, AppState>,
) -> Result<Vec<i64>, String> {
    let mut conn = state
        .db
        .lock()
        .map_err(|_| "index is unavailable".to_string())?;
    db::add_pin_albums(&mut conn, pin_id, &album_ids, super::now_unix()).map_err(|e| e.to_string())
}

/// Appends a playlist's tracks and albums the box does not hold yet, in playlist order.
#[tauri::command]
pub fn add_playlist_to_pin(
    pin_id: i64,
    playlist_id: i64,
    state: State<'_, AppState>,
) -> Result<PinCopyResult, String> {
    let mut conn = state
        .db
        .lock()
        .map_err(|_| "index is unavailable".to_string())?;
    db::add_playlist_to_pin(&mut conn, pin_id, playlist_id, super::now_unix())
        .map_err(|e| e.to_string())
}

/// Removes items by id, returning the rows as they stood for `restore_pin_items`.
#[tauri::command]
pub fn remove_pin_items(
    item_ids: Vec<i64>,
    state: State<'_, AppState>,
) -> Result<Vec<PinItemRow>, String> {
    let mut conn = state
        .db
        .lock()
        .map_err(|_| "index is unavailable".to_string())?;
    db::remove_pin_items(&mut conn, &item_ids, super::now_unix()).map_err(|e| e.to_string())
}

/// Puts removed rows back at their positions.
#[tauri::command]
pub fn restore_pin_items(rows: Vec<PinItemRow>, state: State<'_, AppState>) -> Result<(), String> {
    let mut conn = state
        .db
        .lock()
        .map_err(|_| "index is unavailable".to_string())?;
    db::restore_pin_items(&mut conn, &rows, super::now_unix()).map_err(|e| e.to_string())
}

/// Rewrites a box's order to `item_ids` (positions 1..K).
#[tauri::command]
pub fn reorder_pin(
    pin_id: i64,
    item_ids: Vec<i64>,
    state: State<'_, AppState>,
) -> Result<(), String> {
    let mut conn = state
        .db
        .lock()
        .map_err(|_| "index is unavailable".to_string())?;
    db::reorder_pin(&mut conn, pin_id, &item_ids, super::now_unix()).map_err(|e| e.to_string())
}
