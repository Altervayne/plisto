/*
 * Putting a kept original back over its file, for a trim's undo and a stamp batch's put back. The
 * kept backup is copied to a fresh temp with its mtime and swapped in, so the backup itself never
 * moves: a crash before the swap leaves it whole. The undo row records the copy's blake3, which
 * recovery takes an interrupted put back as committed by. Once the target row is marked undone, the
 * backup and the file swapped out are swept.
 */

// -- Library Imports --
use std::fs;
use std::path::Path;
use std::sync::atomic::AtomicBool;

// -- Local Imports --
use super::attrs::clear_hidden;
use super::container::pace::Pace;
use super::fault::Step;
use super::frame::{hash_file, holds_written, json, write_framed, WrittenFile};
use super::names::{backup_name, new_op_id, temp_name};
use super::recover::sweep_row;
use super::trim::{reread_file, Halt, TrimFailure, TrimFile, WriteRun};
use crate::db::file_writes::{
    mark_batch_undone, undo_row, JournalRow, SweepEntry, UndoMark, UndoRow,
};

/// Puts the original `undo` kept back over `file`, journaled as `kind`. A row that records the
/// written file's hash refuses a file that no longer holds it as `changed`; a backup gone or of
/// another size is `missing`. `batch_done` marks the row's batch undone once the file is back.
/// Returns the track ids the re-read changed.
pub fn put_back(
    run: &mut WriteRun,
    file: &TrimFile,
    undo: &UndoRow,
    kind: &str,
    batch_done: bool,
) -> Result<Vec<i64>, Halt> {
    let (Some(kept), Some(kept_size)) = (undo.backup_name.as_deref(), undo.backup_size) else {
        return Err(Halt::Failed(TrimFailure::Unavailable("no kept backup")));
    };
    let (no_yield, no_cancel) = (AtomicBool::new(false), || false);
    let mut pace = Pace::new(&no_yield, &no_cancel);
    if !holds_written(&file.source, undo.written_json.as_deref(), &mut pace)? {
        return Err(Halt::Failed(TrimFailure::Changed));
    }
    let name = file.name()?;
    let op = new_op_id()?;
    let row = JournalRow {
        op_id: op.clone(),
        batch_id: undo.batch_id,
        kind: kind.to_string(),
        root_id: file.root_id,
        rel_path: file.rel_path.clone(),
        rel_key: String::new(),
        temp_name: temp_name(&op, name),
        backup_name: backup_name(&op, name),
        pre_size: file.size,
        pre_mtime: file.mtime,
        phase: String::new(),
        undo_json: None,
        target_undo_id: Some(undo.id),
        created_at: run.now,
    };
    let sweep = vec![
        SweepEntry {
            name: kept.to_string(),
            size: kept_size,
        },
        SweepEntry {
            name: row.backup_name.clone(),
            size: file.size,
        },
    ];
    let dir = file.dir()?;
    let kept = dir.join(kept);
    let copy = |temp: &Path| copy_kept(&kept, kept_size, temp);
    let check = |temp: &Path| {
        check_copied(temp, kept_size)?;
        hash_file(temp, &mut pace)
    };
    let record = |copied: &WrittenFile, _| {
        json(&UndoMark {
            sweep: sweep.clone(),
            written_blake3: Some(copied.blake3.clone()),
        })
    };
    let undo_id = write_framed(run, file, &row, &|| false, copy, check, record)?;
    if batch_done {
        let _ = mark_batch_undone(run.conn, undo.batch_id, run.now);
    }
    run.fault.check(Step::Finished)?;

    // A file the sweep cannot delete now stays listed, and the next sweep retries it.
    let swept = undo_row(run.conn, undo_id)
        .and_then(|marked| marked.map_or(Ok(()), |marked| sweep_row(run.conn, &marked, dir)));
    if let Err(e) = swept {
        eprintln!("[file_writes] cannot sweep after undo {}: {e}", undo.id);
    }
    run.fault.check(Step::Swept)?;

    Ok(reread_file(run.conn, &file.source, file.root_id, run.now))
}

// Copies the kept backup to `temp` as a visible file with the backup's mtime.
fn copy_kept(kept: &Path, kept_size: i64, temp: &Path) -> Result<(), Halt> {
    // A backup of another size is no longer the original that was set aside.
    let kept_md = fs::metadata(kept)
        .ok()
        .filter(|md| md.is_file() && md.len() as i64 == kept_size)
        .ok_or(Halt::Failed(TrimFailure::Missing))?;
    fs::copy(kept, temp)?;
    clear_hidden(temp)?;
    fs::File::options()
        .write(true)
        .open(temp)?
        .set_modified(kept_md.modified()?)?;
    Ok(())
}

/// Refuses a put-back copy that is not as long as the backup it was copied from, which then changed
/// or was cut short under it.
pub(super) fn check_copied(temp: &Path, kept_size: i64) -> Result<(), Halt> {
    if fs::metadata(temp)?.len() as i64 != kept_size {
        return Err(Halt::Failed(TrimFailure::Missing));
    }
    Ok(())
}
