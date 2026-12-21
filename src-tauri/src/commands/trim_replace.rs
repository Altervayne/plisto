/*
 * The IPC command surface for trimming a library file in place, planning that trim, and undoing it.
 * The trim and its undo run on a blocking thread under the file-write guard and the scan lock, check
 * their refusals in a fixed order with the lock held, then hand the file to `file_writes::trim` on a
 * connection of their own. A trim that yields the lock to a user command waits it out and starts the
 * file over. A refusal or failure rejects with the string `TrimFailure` displays; a held lock passes
 * its own busy string through. The track ids a re-read changed go out on `library:delta`, failures
 * included.
 */

// -- Library Imports --
use std::io;
use std::path::PathBuf;
use std::sync::atomic::Ordering;
use std::sync::MutexGuard;
use std::time::Duration;

use rusqlite::{params, Connection, OptionalExtension};
use tauri::ipc::Channel;
use tauri::{AppHandle, Emitter, Manager, State};

// -- Local Imports --
use super::file_writes::{write_guard, WriteRefusal};
use super::restore_points::point_before;
use crate::bootlog::BootLog;
use crate::db::file_writes::{backup_days, parse_undo_handle, undo_handle, undo_row, UndoRow};
use crate::dto::{
    LibraryDelta, Segment, SplicePhase, SpliceProgress, TrimPlan, TrimReplaceJob, TrimReplaceResult,
};
use crate::file_writes::attrs::is_read_only;
use crate::file_writes::fault::Fault;
use crate::file_writes::formats::{writable, WriteKind};
use crate::file_writes::in_use::in_use;
use crate::file_writes::space::free_space;
use crate::file_writes::trim::{
    open_write_conn, reread_file, restart_on_yield, trim_in_place, undo_trim, Halt, TrimFailure,
    TrimFile, Trimmed, WriteRun,
};
use crate::file_writes::trim_plan::plan_trim;
use crate::paths::relative_under;
use crate::scan::{file_stats_checked, root_reachable};
use crate::scan_lock::{acquire_scan_lock, Holder, ScanLockGuard, WRITE_BUSY};
use crate::splice::Format;
use crate::state::AppState;

// Room the volume keeps past the copy itself, for the file system's own records.
const SPACE_SLACK: u64 = 1 << 20;

// How often a yielded trim checks whether the user command let the lock go.
const RETAKE_POLL: Duration = Duration::from_millis(20);

/// Trims the library track `job.track_id` to `job.segment` in place, keeping the original as a
/// hidden backup, and returns the undo it can take. Progress ticks Preparing, Cutting, then Done.
#[tauri::command]
pub async fn trim_replace(
    job: TrimReplaceJob,
    on_progress: Channel<SpliceProgress>,
    app: AppHandle,
) -> Result<TrimReplaceResult, String> {
    let worker = app.clone();
    let (result, changed) = tauri::async_runtime::spawn_blocking(move || {
        let state = worker.state::<AppState>();
        let boot_log = worker.state::<BootLog>();
        let mut changed = Vec::new();
        let result = replace_track(
            &state,
            &job,
            |tick| {
                let _ = on_progress.send(tick);
            },
            || {
                point_before(&state, &boot_log, "trim_replace");
            },
            Fault::NONE,
            &mut changed,
        );
        (result, changed)
    })
    .await
    .map_err(|_| "trim task failed to run".to_string())?;
    announce(&app, changed);
    result
}

/// What trimming the library track `job.track_id` to `job.segment` in place would write, asked before
/// the confirm. The track meets the trim's index and disk refusals as it stands; nothing is locked
/// or written.
#[tauri::command]
pub async fn trim_replace_plan(job: TrimReplaceJob, app: AppHandle) -> Result<TrimPlan, String> {
    tauri::async_runtime::spawn_blocking(move || {
        let state = app.state::<AppState>();
        plan_track(&state, &job).map_err(|why| why.to_string())
    })
    .await
    .map_err(|_| "trim task failed to run".to_string())?
}

fn plan_track(state: &AppState, job: &TrimReplaceJob) -> Result<TrimPlan, TrimFailure> {
    let track = {
        let conn = index(state).map_err(TrimFailure::Other)?;
        trim_row(&conn, job)?
    };
    let file = locate(&track)?;
    plan_trim(&file.source, &job.segment)
}

/// Asks a running trim to stop. It is honoured until the swap; past it the trim finishes. With no
/// write running there is nothing to stop, and the ask is dropped.
#[tauri::command]
pub fn trim_replace_cancel(state: State<'_, AppState>) {
    cancel_write(&state);
}

// The flag is raised, then lowered again when no write runs, so a cancel never outlives its run: a
// run ending in between clears the flag after it was raised.
pub(super) fn cancel_write(state: &AppState) {
    state.file_write_cancel.store(true, Ordering::SeqCst);
    if !state.file_write_running.load(Ordering::SeqCst) {
        state.file_write_cancel.store(false, Ordering::SeqCst);
    }
}

/// Puts back the original a trim kept, from the editor or from Kept backups. `undo` is the handle the
/// trim or the Kept backups list gave.
#[tauri::command]
pub async fn trim_undo(undo: String, app: AppHandle) -> Result<(), String> {
    let worker = app.clone();
    let (result, changed) = tauri::async_runtime::spawn_blocking(move || {
        let state = worker.state::<AppState>();
        let mut changed = Vec::new();
        let result = undo_track(&state, &undo, Fault::NONE, &mut changed);
        (result, changed)
    })
    .await
    .map_err(|_| "trim task failed to run".to_string())?;
    announce(&app, changed);
    result
}

fn announce(app: &AppHandle, ids: Vec<i64>) {
    if !ids.is_empty() {
        let _ = app.emit("library:delta", &LibraryDelta::Ids { ids });
    }
}

fn tick(phase: SplicePhase, completed: u32, done: bool) -> SpliceProgress {
    SpliceProgress {
        phase,
        completed,
        total: 1,
        errors: 0,
        done,
    }
}

/// The trim behind `trim_replace`. `point` takes the restore point once the refusals pass; the ids
/// any re-read changed land in `changed`.
fn replace_track(
    state: &AppState,
    job: &TrimReplaceJob,
    mut progress: impl FnMut(SpliceProgress),
    point: impl FnOnce(),
    fault: Fault,
    changed: &mut Vec<i64>,
) -> Result<TrimReplaceResult, String> {
    let _run = write_guard(state, "trim").map_err(refusal)?;
    progress(tick(SplicePhase::Preparing, 0, false));
    let mut lock = Some(acquire_scan_lock(state, Holder::FileWrite)?);
    let cancelled = || state.file_write_cancel.load(Ordering::SeqCst);
    let mut point = Some(point);
    let attempt = || {
        attempt_trim(
            state,
            job,
            &mut point,
            &mut progress,
            fault,
            &cancelled,
            changed,
        )
    };
    let retake = || {
        drop(lock.take());
        lock = Some(retake_lock(state, &cancelled)?);
        Ok(())
    };
    let trimmed = restart_on_yield(attempt, retake).map_err(|halt| halt.to_string())?;
    changed.extend(&trimmed.reread);
    progress(tick(SplicePhase::Done, 1, true));
    Ok(TrimReplaceResult {
        undo_id: trimmed.undo_id,
        undo_handle: undo_handle(trimmed.undo_id, &trimmed.backup_name),
        backup_name: trimmed.backup_name,
        expires_at: trimmed.expires_at.map(|secs| secs * 1000),
    })
}

// One run of the trim with the lock held: the refusals, the restore point on the first run only,
// then the write, which a user command may make yield.
fn attempt_trim(
    state: &AppState,
    job: &TrimReplaceJob,
    point: &mut Option<impl FnOnce()>,
    progress: &mut impl FnMut(SpliceProgress),
    fault: Fault,
    cancelled: &dyn Fn() -> bool,
    changed: &mut Vec<i64>,
) -> Result<Trimmed, Halt> {
    // The index is locked only to read it, so a share that stops answering during the file checks
    // holds no other command.
    let (track, keep_days) = {
        let conn = index(state).map_err(TrimFailure::Other)?;
        (trim_row(&conn, job)?, backup_days(&conn))
    };
    let file = check_trim(state, &track, changed)?;
    let segment = planned_segment(&file, job)?;
    if let Some(point) = point.take() {
        let idle = index(state).map_err(TrimFailure::Other)?;
        point();
        drop(idle);
    }
    let conn = open_write_conn(&state.db_path).map_err(|e| TrimFailure::of_db(&e))?;
    let mut run = WriteRun::new(&conn, fault, super::now_unix());
    run.yield_flag = &state.file_write_yield;
    progress(tick(SplicePhase::Cutting, 0, false));
    let done = trim_in_place(&mut run, &file, &segment, keep_days, cancelled);
    state.note_write_recovery(std::mem::take(&mut run.left));
    done
}

// The segment the trim writes: the job's, on the frames the file's own plan keeps. A job carrying
// the frames the user confirmed is refused as changed when the plan now keeps others. A file the
// plan refuses keeps the job's frames, and the writer refuses it with its detail.
fn planned_segment(file: &TrimFile, job: &TrimReplaceJob) -> Result<Segment, TrimFailure> {
    let plan = plan_trim(&file.source, &job.segment)?;
    let frames = (plan.start_frame, plan.end_frame);
    if let Some(confirmed) = job.plan.filter(|_| plan.refusal.is_none()) {
        if (confirmed.start_frame, confirmed.end_frame) != frames {
            return Err(TrimFailure::Changed);
        }
    }
    Ok(Segment {
        start_frame: plan.start_frame,
        end_frame: plan.end_frame,
        ..job.segment.clone()
    })
}

// Waits out the user command a trim yielded to, then takes the lock again. Only a cancel ends the
// wait early.
pub(super) fn retake_lock<'a>(
    state: &'a AppState,
    cancelled: &dyn Fn() -> bool,
) -> Result<ScanLockGuard<'a>, Halt> {
    loop {
        if cancelled() {
            return Err(Halt::Failed(TrimFailure::Cancelled));
        }
        if let Ok(guard) = acquire_scan_lock(state, Holder::FileWrite) {
            return Ok(guard);
        }
        std::thread::sleep(RETAKE_POLL);
    }
}

/// The undo behind `trim_undo`.
fn undo_track(
    state: &AppState,
    handle: &str,
    fault: Fault,
    changed: &mut Vec<i64>,
) -> Result<(), String> {
    let _run = write_guard(state, "trim").map_err(refusal)?;
    let _lock = acquire_scan_lock(state, Holder::FileWrite)?;
    let (undo, track) = {
        let conn = index(state)?;
        undo_target(&conn, handle).map_err(|why| why.to_string())?
    };
    let file = check_undo(state, &undo, &track).map_err(|why| why.to_string())?;
    let conn = open_write_conn(&state.db_path).map_err(|e| TrimFailure::of_db(&e).to_string())?;
    let mut run = WriteRun::new(&conn, fault, super::now_unix());
    let done = undo_trim(&mut run, &file, &undo);
    state.note_write_recovery(std::mem::take(&mut run.left));
    changed.extend(done.map_err(|halt| halt.to_string())?);
    Ok(())
}

fn refusal(why: WriteRefusal) -> String {
    match why {
        WriteRefusal::Off => TrimFailure::Unavailable("trim in place is off").to_string(),
        WriteRefusal::Running => WRITE_BUSY.to_string(),
        WriteRefusal::ExportRunning => TrimFailure::Busy("an export is running").to_string(),
    }
}

pub(super) fn index(state: &AppState) -> Result<MutexGuard<'_, Connection>, String> {
    state
        .db
        .lock()
        .map_err(|_| "index is unavailable".to_string())
}

// The trim's refusals from the index, in order: not a library track, a format the trim table does
// not list, and a library row that moved on since the analysis.
fn trim_row(conn: &Connection, job: &TrimReplaceJob) -> Result<LibraryTrack, TrimFailure> {
    let track = library_track(conn, job.track_id)?
        .ok_or(TrimFailure::Unavailable("not a library track"))?;
    if !Format::from_source(&track.path).is_some_and(|format| writable(WriteKind::Trim, format)) {
        return Err(TrimFailure::Unavailable("not a format trimmed in place"));
    }
    if (track.size, track.mtime) != (job.expect.size_bytes, job.expect.mtime) {
        return Err(TrimFailure::Changed);
    }
    Ok(track)
}

// The trim's refusals from the disk, in order: missing, offline, a file that differs from its row,
// in use, read-only, and too little space for the cut beside the original. A file that differs from
// its row is read back first, so the editor's next analysis expects what is on disk.
fn check_trim(
    state: &AppState,
    track: &LibraryTrack,
    changed: &mut Vec<i64>,
) -> Result<TrimFile, TrimFailure> {
    let file = locate(track)?;
    if (file.size, file.mtime) != (track.size, track.mtime) {
        if let Ok(conn) = state.db.lock() {
            let now = super::now_unix();
            changed.extend(reread_file(&conn, &file.source, file.root_id, now));
        }
        return Err(TrimFailure::Changed);
    }
    check_writable(state, &file, file.size)?;
    Ok(file)
}

// The undo's refusals from the index: no kept backup to put back under that handle, whose token is
// the backup's name, or no library track.
fn undo_target(conn: &Connection, handle: &str) -> Result<(UndoRow, LibraryTrack), TrimFailure> {
    let gone = TrimFailure::Unavailable("no kept backup to put back");
    let (id, token) = parse_undo_handle(handle).ok_or(gone.clone())?;
    let undo = undo_row(conn, id)
        .map_err(|e| TrimFailure::of_db(&e))?
        .filter(|u| u.kind == "trim" && u.undone_at.is_none() && u.backup_size.is_some())
        .filter(|u| {
            u.backup_name
                .as_deref()
                .is_some_and(|n| n == token && !n.contains(['\\', '/']))
        })
        .ok_or(gone)?;
    let track = match undo.track_id {
        Some(id) => library_track(conn, id)?,
        None => None,
    }
    .ok_or(TrimFailure::Unavailable("not a library track"))?;
    Ok((undo, track))
}

// The undo's refusals from the disk, in order: missing, offline, the backup gone, a file that is no
// longer the trimmed one, in use, read-only, and too little space for the copy of the backup.
fn check_undo(
    state: &AppState,
    undo: &UndoRow,
    track: &LibraryTrack,
) -> Result<TrimFile, TrimFailure> {
    let file = locate(track)?;
    let kept = file
        .source
        .with_file_name(undo.backup_name.as_deref().unwrap_or_default());
    if !kept.is_file() {
        return Err(TrimFailure::Missing);
    }
    if (file.size, file.mtime) != (undo.post_size, undo.post_mtime) {
        return Err(TrimFailure::Changed);
    }
    check_writable(state, &file, undo.backup_size.unwrap_or_default())?;
    Ok(file)
}

/// A track row with its root, as the refusals read it.
pub(super) struct LibraryTrack {
    id: i64,
    root_id: i64,
    root: PathBuf,
    path: PathBuf,
    size: i64,
    mtime: i64,
    duration_secs: Option<f64>,
    missing: bool,
    title: String,
}

pub(super) fn library_track(
    conn: &Connection,
    track_id: i64,
) -> Result<Option<LibraryTrack>, TrimFailure> {
    conn.query_row(
        "SELECT t.root_id, r.path, COALESCE(t.display_path, t.source_path), t.size_bytes, t.mtime,
                t.duration_secs, t.missing_at IS NOT NULL,
                COALESCE(te.title, t.raw_title, t.filename)
         FROM tracks t
         JOIN roots r ON r.id = t.root_id
         LEFT JOIN track_edits te ON te.track_id = t.id
         WHERE t.id = ?1",
        params![track_id],
        |r| {
            Ok(LibraryTrack {
                id: track_id,
                root_id: r.get(0)?,
                root: PathBuf::from(r.get::<_, String>(1)?),
                path: PathBuf::from(r.get::<_, String>(2)?),
                size: r.get(3)?,
                mtime: r.get(4)?,
                duration_secs: r.get(5)?,
                missing: r.get(6)?,
                title: r.get(7)?,
            })
        },
    )
    .optional()
    .map_err(|e| TrimFailure::of_db(&e))
}

// The track's file as it is on disk: refused when the scan flagged it gone, when its folder does
// not answer, or when the file is not there.
pub(super) fn locate(track: &LibraryTrack) -> Result<TrimFile, TrimFailure> {
    if track.missing {
        return Err(TrimFailure::Missing);
    }
    if !root_reachable(&track.root) {
        return Err(TrimFailure::Offline);
    }
    let rel_path = relative_under(&track.path, &track.root)
        .and_then(|rel| rel.to_str().map(str::to_string))
        .filter(|rel| !rel.is_empty())
        .ok_or(TrimFailure::Unavailable(
            "the file is not in its library folder",
        ))?;
    let source = track.root.join(&rel_path);
    let (size, mtime) = file_stats_checked(&source).map_err(|e| match e.kind() {
        io::ErrorKind::NotFound => TrimFailure::Missing,
        _ => TrimFailure::of_io(&e),
    })?;
    Ok(TrimFile {
        track_id: track.id,
        root_id: track.root_id,
        root: track.root.clone(),
        rel_path,
        source,
        title: track.title.clone(),
        size,
        mtime,
        duration_ms: track
            .duration_secs
            .map(|secs| (secs * 1000.0).round() as i64),
    })
}

// In use, read-only, then free space for a copy of `copy_bytes` beside the file.
fn check_writable(state: &AppState, file: &TrimFile, copy_bytes: i64) -> Result<(), TrimFailure> {
    if sounding(state, file.track_id) {
        return Err(TrimFailure::InUse);
    }
    if is_read_only(&file.source).map_err(|e| TrimFailure::of_io(&e))? {
        return Err(TrimFailure::Denied);
    }
    let dir = file.source.parent().unwrap_or(&file.root);
    let free = free_space(dir).map_err(|e| TrimFailure::of_io(&e))?;
    if free < copy_bytes.max(0) as u64 + SPACE_SLACK {
        return Err(TrimFailure::Space);
    }
    Ok(())
}

// Whether the player holds the track open to sound it now or next. While nothing plays, the track
// the cursor rests on, paused there or with its seat cleared by a stopped preview, is the one the
// editor has open, and the swap leaves a paused handle reading the original. A playing preview of
// it is refused like playback.
fn sounding(state: &AppState, track_id: i64) -> bool {
    let status = state
        .player_status
        .lock()
        .unwrap_or_else(|e| e.into_inner())
        .clone();
    let queue = state.player_queue.lock().unwrap_or_else(|e| e.into_inner());
    let ids = in_use(&status, &queue);
    match ids.first() {
        Some(&current) if current == track_id => status.playing,
        _ => ids.contains(&track_id),
    }
}

#[cfg(test)]
mod tests;
