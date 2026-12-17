/*
 * Putting a trimmed file's kept original back. The kept backup is copied to a fresh temp with its
 * mtime and swapped in, so the backup itself never moves: a crash before the swap leaves it whole,
 * and recovery takes an interrupted undo as committed only when the source matches it on disk. Once
 * the trim's row is marked undone, the backup and the trimmed file swapped out are swept.
 */

// -- Library Imports --
use std::fs;
use std::path::Path;
use std::sync::atomic::AtomicBool;

// -- Local Imports --
use super::{Halt, TrimFailure, TrimFile, WriteRun};
use crate::db::file_writes::{
    mark_batch_undone, undo_row, JournalRow, SweepEntry, UndoMark, UndoRow,
};
use crate::file_writes::attrs::clear_hidden;
use crate::file_writes::container::pace::Pace;
use crate::file_writes::fault::Step;
use crate::file_writes::frame::{holds_written, json, write_framed};
use crate::file_writes::names::{backup_name, new_op_id, temp_name};
use crate::file_writes::recover::sweep_row;

/// Puts the original of the trim `undo` back over `file`, which the caller found still has the
/// trimmed file's size and mtime. A row that records the trimmed file's hash refuses a file that no
/// longer holds it. Returns the track ids the re-read changed.
pub fn undo_trim(run: &mut WriteRun, file: &TrimFile, undo: &UndoRow) -> Result<Vec<i64>, Halt> {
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
        kind: "trim_undo".to_string(),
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
    let mark = UndoMark {
        sweep: vec![
            SweepEntry {
                name: kept.to_string(),
                size: kept_size,
            },
            SweepEntry {
                name: row.backup_name.clone(),
                size: file.size,
            },
        ],
    };
    let dir = file.dir()?;
    let kept = dir.join(kept);
    let put_back = |temp: &Path| copy_kept(&kept, kept_size, temp);
    let check = |temp: &Path| check_copied(temp, kept_size);
    let record = |_: &(), _| json(&mark);
    let undo_id = write_framed(run, file, &row, &|| false, put_back, check, record)?;
    let _ = mark_batch_undone(run.conn, undo.batch_id, run.now);
    run.fault.check(Step::Finished)?;

    // A file the sweep cannot delete now stays listed, and the next sweep retries it.
    let swept = undo_row(run.conn, undo_id)
        .and_then(|marked| marked.map_or(Ok(()), |marked| sweep_row(run.conn, &marked, dir)));
    if let Err(e) = swept {
        eprintln!("[file_writes] cannot sweep after undo {}: {e}", undo.id);
    }
    run.fault.check(Step::Swept)?;

    Ok(super::reread_file(
        run.conn,
        &file.source,
        file.root_id,
        run.now,
    ))
}

// Copies the kept backup to `temp` as a visible file with the backup's mtime.
fn copy_kept(kept: &Path, kept_size: i64, temp: &Path) -> Result<(), Halt> {
    // A backup of another size is no longer the original the trim set aside.
    let kept_md = fs::metadata(kept)
        .ok()
        .filter(|md| md.is_file() && md.len() as i64 == kept_size)
        .ok_or(Halt::Failed(TrimFailure::Missing))?;
    fs::copy(kept, temp)?;
    clear_hidden(temp)?;
    // Recovery recognises the put-back file by the backup's size and mtime.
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
