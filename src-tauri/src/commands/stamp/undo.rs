/*
 * The undo of a stamp batch, and the lookup it shares with putting a batch's originals back: each
 * undo row's file is found where its track is now and checked before it is touched. The undo writes
 * one file at a time under the lock taken for it alone, as the stamp run does, so a user command
 * waits at most for the file in flight; a file that yields is started over. A cancel stops it
 * between files, and leaves the batch open to undo the rest.
 */

// -- Library Imports --
use std::sync::atomic::Ordering;

use rusqlite::Connection;

// -- Local Imports --
use super::super::trim_replace::{index, library_track, locate, retake_lock};
use super::refusal;
use crate::commands::file_writes::write_guard;
use crate::db::file_writes::{batch_row, mark_batch_undone, undo_rows, UndoRow};
use crate::dto::{SkipReason, StampEvent, StampOutcome, StampResultGroup, StampSummary, TrackRef};
use crate::file_writes::attrs::is_read_only;
use crate::file_writes::fault::Fault;
use crate::file_writes::in_use::in_use;
use crate::file_writes::space::free_space;
use crate::file_writes::stamp::batch::add;
use crate::file_writes::stamp::undo::{unstamp, Unstamped};
use crate::file_writes::trim::{
    open_write_conn, restart_on_yield, Halt, TrimFailure, TrimFile, WriteRun,
};
use crate::state::AppState;

// Room the volume keeps past the copy itself, for the file system's own records.
const SPACE_SLACK: u64 = 1 << 20;

/// The file an undo row names, as it is on disk now, refused in order when the track is gone, its
/// file is missing or offline, or the player holds it, it is read-only, or its folder has no room
/// for a copy of `copy_bytes`.
pub(in crate::commands) fn row_file(
    state: &AppState,
    conn: &Connection,
    row: &UndoRow,
    copy_bytes: i64,
) -> Result<TrimFile, TrimFailure> {
    let track = match row.track_id {
        Some(id) => library_track(conn, id)?,
        None => None,
    }
    .ok_or(TrimFailure::Missing)?;
    let file = locate(&track)?;
    if held(state, file.track_id) {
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
    Ok(file)
}

// Whether the player holds the track open now or next.
fn held(state: &AppState, track_id: i64) -> bool {
    let status = state
        .player_status
        .lock()
        .unwrap_or_else(|e| e.into_inner())
        .clone();
    let queue = state.player_queue.lock().unwrap_or_else(|e| e.into_inner());
    in_use(&status, &queue).contains(&track_id)
}

/// The undo behind `stamp_undo`: every file of the batch that still has its prior units, after the
/// batch's restore point. Returns the track ids the re-reads changed.
pub(super) fn undo_batch(
    state: &AppState,
    batch_id: i64,
    point: impl FnOnce() -> bool,
    fault: Fault,
    emit: &mut dyn FnMut(StampEvent),
) -> Result<Vec<i64>, String> {
    let _run = write_guard(state, "stamp").map_err(refusal)?;
    let conn = open_write_conn(&state.db_path).map_err(|e| TrimFailure::of_db(&e).to_string())?;
    let db_err = |e: rusqlite::Error| TrimFailure::of_db(&e).to_string();
    let nothing = || TrimFailure::Unavailable("nothing to undo").to_string();
    let open = batch_row(&conn, batch_id)
        .map_err(db_err)?
        .is_some_and(|b| b.kind == "stamp" && b.undone_at.is_none());
    let rows: Vec<UndoRow> = undo_rows(&conn, batch_id)
        .map_err(db_err)?
        .into_iter()
        .filter(|r| r.kind == "stamp" && r.undone_at.is_none() && r.prior_json.is_some())
        .collect();
    if !open || rows.is_empty() {
        return Err(nothing());
    }
    let point_saved = {
        let _idle = index(state)?;
        point()
    };
    let now = crate::commands::now_unix();
    let cancelled = || state.file_write_cancel.load(Ordering::SeqCst);
    let mut run = WriteRun::new(&conn, fault, now);
    run.yield_flag = &state.file_write_yield;

    emit(StampEvent::Started {
        total: rows.len() as u32,
    });
    let mut groups: Vec<StampResultGroup> = Vec::new();
    let mut stopped = false;
    let mut reread = Vec::new();
    for (index, row) in rows.iter().enumerate() {
        if cancelled() {
            stopped = true;
            break;
        }
        let Ok(guard) = retake_lock(state, &cancelled) else {
            stopped = true;
            break;
        };
        let mut lock = Some(guard);
        let turn = match row_file(state, &conn, row, row.post_size) {
            Err(why) => Err(Halt::Failed(why)),
            Ok(file) => {
                let attempt = || unstamp(&mut run, &file, row);
                let retake = || {
                    drop(lock.take());
                    lock = Some(retake_lock(state, &cancelled)?);
                    Ok(())
                };
                restart_on_yield(attempt, retake)
            }
        };
        drop(lock);
        let (outcome, detail) = match turn {
            Ok(Unstamped::Reverted(ids)) => {
                reread.extend(ids);
                (StampOutcome::Reverted, None)
            }
            Ok(Unstamped::Changed) => (StampOutcome::Skipped(SkipReason::Changed), None),
            Err(halt @ Halt::Aborted(_)) => {
                state.note_write_recovery(std::mem::take(&mut run.left));
                return Err(halt.to_string());
            }
            Err(Halt::Failed(TrimFailure::Cancelled)) => {
                stopped = true;
                break;
            }
            Err(Halt::Failed(why)) => skipped(why),
            Err(halt) => (
                StampOutcome::Skipped(SkipReason::Failed),
                Some(halt.to_string()),
            ),
        };
        add(&mut groups, outcome, track_ref(row));
        emit(StampEvent::File {
            index: index as u32,
            track_id: row.track_id.unwrap_or_default(),
            outcome,
            detail,
        });
    }
    state.note_write_recovery(std::mem::take(&mut run.left));
    // An undo that ran to the end is the batch's undo, whatever each file kept; a stopped one leaves
    // the rest to undo.
    if !stopped {
        let _ = mark_batch_undone(&conn, batch_id, now);
    }
    let summary = StampSummary {
        batch_id,
        cancelled: stopped,
        groups,
        point_saved,
        stopped_for_failures: false,
    };
    emit(StampEvent::Finished { summary });
    Ok(reread)
}

// How a file the undo could not take reads in the summary.
fn skipped(why: TrimFailure) -> (StampOutcome, Option<String>) {
    let reason = match why {
        TrimFailure::Changed => SkipReason::Changed,
        TrimFailure::Missing => SkipReason::Missing,
        TrimFailure::Offline => SkipReason::Offline,
        TrimFailure::InUse => SkipReason::InUse,
        TrimFailure::Denied => SkipReason::ReadOnly,
        TrimFailure::Layout(detail) => {
            return (StampOutcome::Skipped(SkipReason::Layout), Some(detail))
        }
        other => {
            return (
                StampOutcome::Skipped(SkipReason::Failed),
                Some(other.to_string()),
            )
        }
    };
    (StampOutcome::Skipped(reason), None)
}

fn track_ref(row: &UndoRow) -> TrackRef {
    TrackRef {
        track_id: row.track_id.unwrap_or_default(),
        title: row.title.clone(),
        rel_path: row.rel_path.clone(),
        root_label: None,
    }
}
