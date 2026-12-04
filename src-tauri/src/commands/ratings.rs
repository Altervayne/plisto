/*
 * The IPC commands for ratings and hearts. Every write emits `library:ratings` with the rows as now
 * stored, so each window patches the same tracks whichever one made the change. The writes touch the
 * database only, so they take the plain db lock and no scan lock, through the write lane so a set
 * and its undo land in the order they were made.
 */

// -- Library Imports --
use std::sync::MutexGuard;

use rusqlite::Connection;
use tauri::{AppHandle, Emitter, State};

// -- Local Imports --
use crate::db;
use crate::dto::{RatingPrior, RatingRow, TrackRating};
use crate::state::AppState;

/// The event every rating write emits, carrying the written rows.
pub(super) const RATINGS_EVENT: &str = "library:ratings";

/// Sets the user's stars on each present library track in `track_ids`; 0 clears the rating, so the
/// file's own no longer shows. Returns each touched track's row before and after.
#[tauri::command]
pub async fn set_track_stars(
    track_ids: Vec<i64>,
    stars: u8,
    app: AppHandle,
) -> Result<Vec<RatingPrior>, String> {
    let events = app.clone();
    super::in_write_lane(&app, move |state| {
        let priors = {
            let conn = index(state)?;
            db::set_stars(&conn, &track_ids, stars, super::now_unix())?
        };
        emit_written(&events, &priors);
        Ok(priors)
    })
    .await
}

/// Hearts (`on`) or un-hearts each present library track in `track_ids`. Returns each touched track's
/// row before and after.
#[tauri::command]
pub async fn set_track_favourite(
    track_ids: Vec<i64>,
    on: bool,
    app: AppHandle,
) -> Result<Vec<RatingPrior>, String> {
    let events = app.clone();
    super::in_write_lane(&app, move |state| {
        let priors = {
            let conn = index(state)?;
            db::set_favourite(&conn, &track_ids, on, super::now_unix())
                .map_err(|e| e.to_string())?
        };
        emit_written(&events, &priors);
        Ok(priors)
    })
    .await
}

/// Writes each prior back verbatim, the undo of a set. Returns the rows as now stored.
#[tauri::command]
pub async fn restore_track_ratings(
    priors: Vec<RatingPrior>,
    app: AppHandle,
) -> Result<Vec<RatingRow>, String> {
    let events = app.clone();
    super::in_write_lane(&app, move |state| {
        let rows = {
            let conn = index(state)?;
            db::restore_ratings(&conn, &priors, super::now_unix()).map_err(|e| e.to_string())?
        };
        let _ = events.emit(RATINGS_EVENT, &rows);
        Ok(rows)
    })
    .await
}

/// One track's resolved rating, heart and whether it can be rated, for a surface that holds no row.
#[tauri::command]
pub fn get_track_rating(track_id: i64, state: State<'_, AppState>) -> Result<TrackRating, String> {
    let conn = state
        .db
        .lock()
        .map_err(|_| "index is unavailable".to_string())?;
    db::track_rating(&conn, track_id).map_err(|e| e.to_string())
}

fn index(state: &AppState) -> Result<MutexGuard<'_, Connection>, String> {
    state
        .db
        .lock()
        .map_err(|_| "index is unavailable".to_string())
}

// Emits the after rows of a set, once the db lock is released.
fn emit_written(app: &AppHandle, priors: &[RatingPrior]) {
    let rows: Vec<&RatingRow> = priors.iter().map(|p| &p.after).collect();
    let _ = app.emit(RATINGS_EVENT, &rows);
}
