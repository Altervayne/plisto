/*
 * The journaled frame every write over a library audio file runs in. It journals the file, has the
 * write fill a temp beside it, syncs the temp and has the write check it, records the undo data,
 * swaps the temp in with `ReplaceFileW` while the original stays under the backup name, syncs the
 * source and records the file as finished. The write brings only its temp, its check and its undo
 * data. A failure or a yield settles the row through recovery before it returns, so the source is
 * whole; a crash leaves the row for the next launch or scan.
 */

// -- Library Imports --
use std::fs::File;
use std::path::Path;

use serde::{Deserialize, Serialize};
use windows::Win32::Foundation::ERROR_UNABLE_TO_MOVE_REPLACEMENT_2;

// -- Local Imports --
use super::attrs::set_hidden;
use super::container::hash::hash_range;
use super::container::pace::Pace;
use super::fault::Step;
use super::replace::{replace, sync_path, ReplaceOutcome};
use super::trim::{Halt, TrimFailure, TrimFile, WriteRun};
use crate::db::file_writes::{finish_file, insert_journal, set_phase, JournalRow};
use crate::scan::file_stats_checked;

/// A written file as an undo row's `written_json` records it: its blake3 in hex and its length.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct WrittenFile {
    pub blake3: String,
    pub size: u64,
}

/// Runs one write of `file` under the journal row `row`. `write` creates the temp at the path it is
/// given, `verify` checks it once synced, and `record` builds the phase's undo data from that check
/// and a size and mtime: the temp's, then the source's when the swap moved them. `cancelled` is asked
/// before the write and before the swap. Returns the file's undo row.
pub fn write_framed<T>(
    run: &mut WriteRun,
    file: &TrimFile,
    row: &JournalRow,
    cancelled: &dyn Fn() -> bool,
    write: impl FnOnce(&Path) -> Result<(), Halt>,
    verify: impl FnOnce(&Path) -> Result<T, Halt>,
    record: impl Fn(&T, (i64, i64)) -> Result<String, Halt>,
) -> Result<i64, Halt> {
    insert_journal(run.conn, row)?;
    run.fault.check(Step::Journaled)?;
    match frame_steps(run, file, row, cancelled, write, verify, record) {
        Err(halt @ (Halt::Failed(_) | Halt::Yielded)) => {
            run.settle(file, &row.op_id);
            Err(halt)
        }
        done => done,
    }
}

fn frame_steps<T>(
    run: &mut WriteRun,
    file: &TrimFile,
    row: &JournalRow,
    cancelled: &dyn Fn() -> bool,
    write: impl FnOnce(&Path) -> Result<(), Halt>,
    verify: impl FnOnce(&Path) -> Result<T, Halt>,
    record: impl Fn(&T, (i64, i64)) -> Result<String, Halt>,
) -> Result<i64, Halt> {
    let dir = file.dir()?;
    let (temp, backup) = (dir.join(&row.temp_name), dir.join(&row.backup_name));
    stop_if_cancelled(cancelled)?;
    write(&temp)?;
    run.fault.check(Step::TempWritten)?;

    sync_path(&temp)?;
    let checked = verify(&temp)?;
    run.fault.check(Step::Verified)?;

    let post = file_stats_checked(&temp)?;
    let undo_json = record(&checked, post)?;
    set_phase(run.conn, &row.op_id, "temp_synced", Some(&undo_json))?;
    run.fault.check(Step::TempSynced)?;
    stop_if_cancelled(cancelled)?;

    swap(&file.source, &temp, &backup)?;
    // A backup left visible is still safe: the scan skips the staging prefix.
    let _ = set_hidden(&backup);
    set_phase(run.conn, &row.op_id, "replaced", None)?;
    run.fault.check(Step::Replaced)?;

    sync_path(&file.source)?;
    // An undo compares the file against these values, so they are read off the source itself.
    let synced = file_stats_checked(&file.source)?;
    if synced != post {
        let moved = record(&checked, synced)?;
        if moved != undo_json {
            set_phase(run.conn, &row.op_id, "replaced", Some(&moved))?;
        }
    }
    run.fault.check(Step::SourceSynced)?;

    Ok(finish_file(run.conn, &row.op_id, run.now)?.undo_id)
}

/// The blake3 and length of the file at `path`, read through `pace`.
pub fn hash_file(path: &Path, pace: &mut Pace) -> Result<WrittenFile, Halt> {
    let mut file = File::open(path)?;
    let size = file.metadata()?.len();
    let hash = hash_range::<_, Halt>(&mut file, 0..size, pace)?;
    Ok(WrittenFile {
        blake3: hash.to_hex().to_string(),
        size,
    })
}

/// Whether `path` still holds the file a row's `written_json` records. True when the row records no
/// hash, as rows written before it was kept do: their size and mtime are the only check.
pub fn holds_written(
    path: &Path,
    written_json: Option<&str>,
    pace: &mut Pace,
) -> Result<bool, Halt> {
    let Some(want) = written_json.and_then(|json| serde_json::from_str::<WrittenFile>(json).ok())
    else {
        return Ok(true);
    };
    Ok(hash_file(path, pace)? == want)
}

pub(super) fn stop_if_cancelled(cancelled: &dyn Fn() -> bool) -> Result<(), Halt> {
    if cancelled() {
        return Err(Halt::Failed(TrimFailure::Cancelled));
    }
    Ok(())
}

pub(super) fn json<T: Serialize>(value: &T) -> Result<String, Halt> {
    serde_json::to_string(value).map_err(|e| Halt::Failed(TrimFailure::Other(e.to_string())))
}

/// Replaces `source` with `temp`, keeping the original under `backup`.
pub(super) fn swap(source: &Path, temp: &Path, backup: &Path) -> Result<(), Halt> {
    let code = match replace(source, temp, backup)? {
        ReplaceOutcome::Replaced => return Ok(()),
        ReplaceOutcome::NothingMoved { code } | ReplaceOutcome::Failed { code } => code,
        ReplaceOutcome::OriginalAtBackup => ERROR_UNABLE_TO_MOVE_REPLACEMENT_2.0,
    };
    Err(Halt::Failed(TrimFailure::of_held(code.into())))
}
