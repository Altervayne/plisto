/*
 * The IPC command surface for writing the library's tag values into music files. The count and the
 * preview are reads on a connection of their own, so a library-wide preview never holds the index
 * other commands read. The preview's snapshot is kept in the app state; a run commits it whole, its
 * sample alone, or the rest into the sample's batch, and a retry writes named tracks again inside a
 * batch. An undo puts a batch's units back. Runs pass the file-write guard, take the stamp's or the
 * undo's restore point when a batch begins, and write each file under the lock taken for it alone.
 * They resolve once the `finished` event is out; a refusal before any file rejects with the string
 * the trim's failures display.
 */

// -- Module Declarations --
pub(super) mod undo;

// -- Library Imports --
use std::cell::RefCell;
use std::collections::HashMap;
use std::path::{Path, PathBuf};
use std::sync::atomic::Ordering;

use tauri::ipc::Channel;
use tauri::{AppHandle, Emitter, Manager, State};

// -- Local Imports --
use super::file_writes::{write_guard, WriteRefusal};
use super::restore_points::point_before;
use super::trim_replace::{cancel_write, index, retake_lock};
use crate::bootlog::BootLog;
use crate::db;
use crate::db::file_writes::{backup_days, batch_row, begin_batch};
use crate::db::stamp_diff::differ_count;
use crate::dto::{
    LibraryDelta, SkipReason, StampCount, StampEvent, StampMode, StampPreview, StampScope, TrackRef,
};
use crate::file_writes::fault::Fault;
use crate::file_writes::in_use::in_use;
use crate::file_writes::space::free_space;
use crate::file_writes::stamp::batch::{run_files, BatchRun, Checks, RunFile};
use crate::file_writes::stamp::preview::{build, space_short, PlannedFile, Snapshot};
use crate::file_writes::trim::{open_write_conn, TrimFailure, WriteRun};
use crate::scan::root_reachable;
use crate::scan_lock::WRITE_BUSY;
use crate::state::AppState;

/// How many previews are kept. Two asked for close together can finish in either order, so the one the
/// sheet shows is not always the last to finish.
const KEPT_PREVIEWS: usize = 3;

/// How many files in `scope` differ from their last scan, without opening any.
#[tauri::command]
pub async fn stamp_differ_count(scope: StampScope, app: AppHandle) -> Result<StampCount, String> {
    super::after_lane_writes(&app).await;
    blocking(app, move |state| {
        let conn = db::open_db(&state.db_path).map_err(|e| e.to_string())?;
        let files = differ_count(&conn, &scope).map_err(|e| e.to_string())?;
        Ok(StampCount { files })
    })
    .await
}

/// The dry run of a stamp over `scope`: every file read and diffed, nothing written. Its snapshot
/// is kept with the few before it.
#[tauri::command]
pub async fn stamp_preview(scope: StampScope, app: AppHandle) -> Result<StampPreview, String> {
    super::after_lane_writes(&app).await;
    blocking(app, move |state| preview_scope(state, &scope)).await
}

fn preview_scope(state: &AppState, scope: &StampScope) -> Result<StampPreview, String> {
    let conn = db::open_db(&state.db_path).map_err(|e| e.to_string())?;
    // Each folder is asked once: a share that does not answer would hold every file under it.
    let answers: RefCell<HashMap<PathBuf, bool>> = RefCell::default();
    let reachable = |root: &Path| {
        let known = answers.borrow().get(root).copied();
        known.unwrap_or_else(|| {
            let answer = root_reachable(root);
            answers.borrow_mut().insert(root.to_path_buf(), answer);
            answer
        })
    };
    let snapshot = build(&conn, scope, &reachable).map_err(|e| e.to_string())?;
    let export_running = state.export_running.load(Ordering::SeqCst)
        || state.playlist_export_running.load(Ordering::SeqCst);
    let preview = snapshot.to_dto(export_running, free_space);
    let mut kept = lock_previews(state);
    kept.push(snapshot);
    let extra = kept.len().saturating_sub(KEPT_PREVIEWS);
    kept.drain(..extra);
    Ok(preview)
}

/// Writes the preview `preview_id` as `mode` says, streaming its events on `on_event`.
#[tauri::command]
pub async fn stamp_run(
    preview_id: String,
    mode: StampMode,
    on_event: Channel<StampEvent>,
    app: AppHandle,
) -> Result<(), String> {
    let worker = app.clone();
    blocking(app, move |state| {
        let boot_log = worker.state::<BootLog>();
        let mut send = |event: StampEvent| {
            let _ = on_event.send(event);
        };
        let point = || point_before(state, &boot_log, "stamp");
        let reread = run_preview(state, &preview_id, mode, point, Fault::NONE, &mut send)?;
        announce(&worker, reread);
        Ok(())
    })
    .await
}

/// Asks the running stamp to stop after the file it is on.
#[tauri::command]
pub fn stamp_cancel(state: State<'_, AppState>) {
    cancel_write(&state);
}

/// Writes `track_ids` again inside the stamp batch `batch_id`, so one undo covers the run and its
/// retries. Each file's values are resolved from the index as it is now.
#[tauri::command]
pub async fn stamp_retry(
    batch_id: i64,
    track_ids: Vec<i64>,
    on_event: Channel<StampEvent>,
    app: AppHandle,
) -> Result<(), String> {
    let worker = app.clone();
    blocking(app, move |state| {
        let mut send = |event: StampEvent| {
            let _ = on_event.send(event);
        };
        let files: Vec<RunFile> = track_ids.into_iter().map(RunFile::Retry).collect();
        let joined = Batch::<fn() -> bool>::Join(batch_id);
        let reread = run_batch(state, joined, &files, &[], Fault::NONE, &mut send)?;
        announce(&worker, reread);
        Ok(())
    })
    .await
}

/// Puts back what the stamp batch `batch_id` wrote, unit by unit, after its restore point, streaming
/// one event per file. A file whose units all changed since keeps what it holds.
#[tauri::command]
pub async fn stamp_undo(
    batch_id: i64,
    on_event: Channel<StampEvent>,
    app: AppHandle,
) -> Result<(), String> {
    let worker = app.clone();
    blocking(app, move |state| {
        let boot_log = worker.state::<BootLog>();
        let mut send = |event: StampEvent| {
            let _ = on_event.send(event);
        };
        let point = || point_before(state, &boot_log, "stamp_undo");
        let reread = undo::undo_batch(state, batch_id, point, Fault::NONE, &mut send)?;
        announce(&worker, reread);
        Ok(())
    })
    .await
}

async fn blocking<T: Send + 'static>(
    app: AppHandle,
    work: impl FnOnce(&AppState) -> Result<T, String> + Send + 'static,
) -> Result<T, String> {
    tauri::async_runtime::spawn_blocking(move || work(&app.state::<AppState>()))
        .await
        .map_err(|_| "stamp task failed to run".to_string())?
}

fn announce(app: &AppHandle, ids: Vec<i64>) {
    if !ids.is_empty() {
        let _ = app.emit("library:delta", &LibraryDelta::Ids { ids });
    }
}

fn lock_previews(state: &AppState) -> std::sync::MutexGuard<'_, Vec<Snapshot>> {
    state
        .stamp_previews
        .lock()
        .unwrap_or_else(|e| e.into_inner())
}

/// The batch a run writes into: a new one, after its restore point, or one a sample or a run
/// already began.
enum Batch<P: FnOnce() -> bool> {
    Begin { label: Option<String>, point: P },
    Join(i64),
}

/// The run behind `stamp_run`: the files of the kept snapshot `preview_id` that `mode` names.
fn run_preview(
    state: &AppState,
    preview_id: &str,
    mode: StampMode,
    point: impl FnOnce() -> bool,
    fault: Fault,
    emit: &mut dyn FnMut(StampEvent),
) -> Result<Vec<i64>, String> {
    let gone = || TrimFailure::Unavailable("the preview is gone").to_string();
    let snapshot = lock_previews(state)
        .iter()
        .find(|s| s.id == preview_id)
        .cloned()
        .ok_or_else(gone)?;
    let planned = |keep: &dyn Fn(&PlannedFile) -> bool| -> Vec<RunFile> {
        let kept = snapshot.files.iter().filter(|f| keep(f));
        kept.map(|f| RunFile::Planned(Box::new(f.clone())))
            .collect()
    };
    let begin = Batch::Begin {
        label: snapshot.label.clone(),
        point,
    };
    match mode {
        StampMode::All => {
            let files = planned(&|_| true);
            run_batch(state, begin, &files, &snapshot.skips, fault, emit)
        }
        StampMode::Sample { track_id } => {
            let files = planned(&|f| f.target.track_id == track_id);
            if files.is_empty() {
                return Err(gone());
            }
            run_batch(state, begin, &files, &[], fault, emit)
        }
        StampMode::Rest { batch_id } => {
            let sample = snapshot.sample.ok_or_else(gone)?;
            let files = planned(&|f| f.target.track_id != sample);
            run_batch(
                state,
                Batch::<fn() -> bool>::Join(batch_id),
                &files,
                &snapshot.skips,
                fault,
                emit,
            )
        }
    }
}

/// Passes the guard, checks the room for every planned file's kept copy, opens or joins the batch
/// and writes `files` into it. Returns the track ids the re-reads changed.
fn run_batch<P: FnOnce() -> bool>(
    state: &AppState,
    batch: Batch<P>,
    files: &[RunFile],
    skips: &[(SkipReason, TrackRef)],
    fault: Fault,
    emit: &mut dyn FnMut(StampEvent),
) -> Result<Vec<i64>, String> {
    let _run = write_guard(state, "stamp").map_err(refusal)?;
    let planned: Vec<&PlannedFile> = files
        .iter()
        .filter_map(|f| match f {
            RunFile::Planned(p) => Some(p.as_ref()),
            RunFile::Retry(_) => None,
        })
        .collect();
    if !space_short(&planned, free_space).is_empty() {
        return Err(TrimFailure::Space.to_string());
    }
    let conn = open_write_conn(&state.db_path).map_err(|e| TrimFailure::of_db(&e).to_string())?;
    let db_err = |e: rusqlite::Error| TrimFailure::of_db(&e).to_string();
    let now = super::now_unix();
    let (batch_id, point_saved) = match batch {
        Batch::Begin { label, point } => {
            let saved = {
                let _idle = index(state)?;
                point()
            };
            let id = begin_batch(&conn, "stamp", label.as_deref(), now).map_err(db_err)?;
            (id, saved)
        }
        Batch::Join(id) => {
            let joinable = batch_row(&conn, id)
                .map_err(db_err)?
                .is_some_and(|b| b.kind == "stamp" && b.undone_at.is_none());
            if !joinable {
                return Err(TrimFailure::Unavailable("no stamp batch to join").to_string());
            }
            (id, true)
        }
    };
    let keep_days = backup_days(&conn);
    let cancelled = || state.file_write_cancel.load(Ordering::SeqCst);
    let held = |track_id: i64| {
        let status = state
            .player_status
            .lock()
            .unwrap_or_else(|e| e.into_inner())
            .clone();
        let queue = state.player_queue.lock().unwrap_or_else(|e| e.into_inner());
        in_use(&status, &queue).contains(&track_id)
    };
    let batch = BatchRun {
        batch_id,
        keep_days,
        cancelled: &cancelled,
        checks: Checks {
            reachable: &root_reachable,
            in_use: &held,
            free: &free_space,
        },
        point_saved,
    };
    let mut run = WriteRun::new(&conn, fault, now);
    run.yield_flag = &state.file_write_yield;
    let hold = || retake_lock(state, &cancelled);
    let done = run_files(&mut run, &batch, files, skips, hold, emit);
    state.note_write_recovery(std::mem::take(&mut run.left));
    done.map(|(_, reread)| reread)
        .map_err(|halt| halt.to_string())
}

pub(super) fn refusal(why: WriteRefusal) -> String {
    match why {
        WriteRefusal::Off => TrimFailure::Unavailable("tag writes are off").to_string(),
        WriteRefusal::Running => WRITE_BUSY.to_string(),
        WriteRefusal::ExportRunning => TrimFailure::Busy("an export is running").to_string(),
    }
}

#[cfg(test)]
mod tests;
#[cfg(test)]
mod undo_tests;
