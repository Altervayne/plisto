/*
 * The IPC command surface for the Kept backups sheet: the list is a read and takes no lock; a
 * discard takes the user lock and refuses while a file write runs. Discarding is not gated on the
 * trim switch: it deletes Plisto's own hidden copy, not a music file. Putting a stamp batch's
 * originals back writes music files, so it passes the stamp's write guard and takes the lock per
 * file, and puts back only a file that still holds exactly what the stamp wrote.
 */

// -- Library Imports --
use tauri::{AppHandle, Emitter, Manager};

// -- Local Imports --
use super::file_writes::{refuse_while_writing, write_guard};
use super::stamp::refusal;
use super::stamp::undo::row_file;
use super::trim_replace::{index, retake_lock};
use crate::db;
use crate::db::file_writes::{kept_backups, mark_batch_undone};
use crate::dto::{
    KeptBackup, KeptDiscardAllOutcome, KeptDiscardOutcome, KeptPutBackOutcome, LibraryDelta,
};
use crate::file_writes::backups::{describe, discard, discard_all, discard_batch, kept_places};
use crate::file_writes::fault::Fault;
use crate::file_writes::put_back::put_back;
use crate::file_writes::recover::reach_check;
use crate::file_writes::trim::{open_write_conn, Halt, TrimFailure, WriteRun};
use crate::scan_lock::{acquire_scan_lock, Holder};
use crate::state::AppState;

/// Every kept backup with where it stands. The index is held only to read the rows; the file
/// checks run after it is released.
#[tauri::command]
pub async fn kept_backups_list(app: AppHandle) -> Result<Vec<KeptBackup>, String> {
    run_blocking(app, list).await
}

/// Deletes one kept backup. Refused with `offline` when its folder does not answer; a file changed
/// since it was kept is left in place and its entry removed.
#[tauri::command]
pub async fn kept_backup_discard(
    undo_id: i64,
    app: AppHandle,
) -> Result<KeptDiscardOutcome, String> {
    run_blocking(app, move |state| discard_one(state, undo_id)).await
}

/// Deletes every kept backup it can reach; rows on an offline folder are skipped and counted.
#[tauri::command]
pub async fn kept_backups_discard_all(app: AppHandle) -> Result<KeptDiscardAllOutcome, String> {
    run_blocking(app, discard_every).await
}

/// Puts back the originals the stamp batch `batch_id` kept. A file changed since the write is left
/// as it is and counted; a backup that is gone, or whose folder does not answer, counts as missing;
/// a file that cannot be written now counts as failed.
#[tauri::command]
pub async fn kept_backups_put_back(
    batch_id: i64,
    app: AppHandle,
) -> Result<KeptPutBackOutcome, String> {
    let worker = app.clone();
    let (result, ids) = tauri::async_runtime::spawn_blocking(move || {
        let state = worker.state::<AppState>();
        let mut ids = Vec::new();
        let result = put_back_batch(&state, batch_id, Fault::NONE, &mut ids);
        (result, ids)
    })
    .await
    .map_err(|_| "kept backups task failed to run".to_string())?;
    if !ids.is_empty() {
        let _ = app.emit("library:delta", &LibraryDelta::Ids { ids });
    }
    result
}

/// Deletes every kept backup of the stamp batch `batch_id` it can reach, as Discard all does.
#[tauri::command]
pub async fn kept_backups_discard_batch(
    batch_id: i64,
    app: AppHandle,
) -> Result<KeptDiscardAllOutcome, String> {
    run_blocking(app, move |state| discard_one_batch(state, batch_id)).await
}

async fn run_blocking<T: Send + 'static>(
    app: AppHandle,
    work: impl FnOnce(&AppState) -> Result<T, String> + Send + 'static,
) -> Result<T, String> {
    tauri::async_runtime::spawn_blocking(move || work(&app.state::<AppState>()))
        .await
        .map_err(|_| "kept backups task failed to run".to_string())?
}

fn list(state: &AppState) -> Result<Vec<KeptBackup>, String> {
    let (rows, trim_on) = {
        let conn = index(state)?;
        let rows = kept_places(&conn).map_err(|e| e.to_string())?;
        let on = db::get_setting(&conn, "trimReplace")
            .ok()
            .flatten()
            .as_deref()
            == Some("1");
        (rows, on)
    };
    Ok(describe(rows, trim_on, reach_check()))
}

// The user lock and the write check come first, as for every command that touches kept files; the
// work then runs on a connection of its own, so the shared index is free during the file checks.
fn discard_one(state: &AppState, undo_id: i64) -> Result<KeptDiscardOutcome, String> {
    let _lock = acquire_scan_lock(state, Holder::User)?;
    refuse_while_writing(state)?;
    let conn = open_write_conn(&state.db_path).map_err(|e| TrimFailure::of_db(&e).to_string())?;
    let left_in_place = discard(&conn, undo_id, reach_check())?;
    Ok(KeptDiscardOutcome { left_in_place })
}

fn discard_every(state: &AppState) -> Result<KeptDiscardAllOutcome, String> {
    let _lock = acquire_scan_lock(state, Holder::User)?;
    refuse_while_writing(state)?;
    let conn = open_write_conn(&state.db_path).map_err(|e| TrimFailure::of_db(&e).to_string())?;
    discard_all(&conn, reach_check()).map_err(|e| TrimFailure::of_db(&e).to_string())
}

fn discard_one_batch(state: &AppState, batch_id: i64) -> Result<KeptDiscardAllOutcome, String> {
    let _lock = acquire_scan_lock(state, Holder::User)?;
    refuse_while_writing(state)?;
    let conn = open_write_conn(&state.db_path).map_err(|e| TrimFailure::of_db(&e).to_string())?;
    discard_batch(&conn, batch_id, reach_check()).map_err(|e| TrimFailure::of_db(&e).to_string())
}

/// The put back behind `kept_backups_put_back`; the ids the re-reads changed land in `changed`.
pub(super) fn put_back_batch(
    state: &AppState,
    batch_id: i64,
    fault: Fault,
    changed: &mut Vec<i64>,
) -> Result<KeptPutBackOutcome, String> {
    let _run = write_guard(state, "stamp").map_err(refusal)?;
    let conn = open_write_conn(&state.db_path).map_err(|e| TrimFailure::of_db(&e).to_string())?;
    let db_err = |e: rusqlite::Error| TrimFailure::of_db(&e).to_string();
    let of_batch = |conn: &rusqlite::Connection| {
        kept_backups(conn).map(|rows| {
            rows.into_iter()
                .filter(|r| r.kind == "stamp" && r.batch_id == batch_id)
                .collect::<Vec<_>>()
        })
    };
    let rows = of_batch(&conn).map_err(db_err)?;
    let now = super::now_unix();
    let mut run = WriteRun::new(&conn, fault, now);
    let mut out = KeptPutBackOutcome::default();
    let never = || false;
    for row in &rows {
        let _lock = retake_lock(state, &never).map_err(|halt| halt.to_string())?;
        // Only a file that holds what the stamp wrote is put back, so a row with no hash cannot be.
        let done = match row.written_json {
            None => Err(Halt::Failed(TrimFailure::Changed)),
            Some(_) => row_file(state, &conn, row, row.backup_size.unwrap_or_default())
                .map_err(Halt::Failed)
                .and_then(|file| put_back(&mut run, &file, row, "stamp_undo", false)),
        };
        match done {
            Ok(ids) => {
                out.restored += 1;
                changed.extend(ids);
            }
            Err(Halt::Failed(
                TrimFailure::Missing | TrimFailure::Offline | TrimFailure::Unavailable(_),
            )) => out.missing += 1,
            Err(halt @ Halt::Aborted(_)) => {
                state.note_write_recovery(std::mem::take(&mut run.left));
                return Err(halt.to_string());
            }
            Err(Halt::Failed(TrimFailure::Changed)) => out.changed += 1,
            Err(Halt::Failed(TrimFailure::InUse)) => out.in_use += 1,
            Err(_) => out.failed += 1,
        }
    }
    state.note_write_recovery(std::mem::take(&mut run.left));
    if out.restored > 0 && of_batch(&conn).map_err(db_err)?.is_empty() {
        let _ = mark_batch_undone(&conn, batch_id, now);
    }
    Ok(out)
}

#[cfg(test)]
mod tests;
