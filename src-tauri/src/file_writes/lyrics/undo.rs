/*
 * Undoing a lyrics save. A save that replaced a file writes the prior bytes from its undo row back
 * through a temp and `ReplaceFileW`; a save that created the file moves it to a hidden backup name.
 * Either way the saved file ends under the backup name, listed for the sweep, so a crash before the
 * undo is recorded puts the saved file back and one after leaves the undo whole.
 */

// -- Local Imports --
use super::{prior_bytes, write_new};
use crate::db::file_writes::{
    finish_file, insert_journal, mark_batch_undone, set_phase, undo_row, JournalRow, SweepEntry,
    UndoMark, UndoRow,
};
use crate::file_writes::attrs::set_hidden;
use crate::file_writes::fault::Step;
use crate::file_writes::frame::{json, swap};
use crate::file_writes::names::{backup_name, new_op_id, temp_name};
use crate::file_writes::recover::sweep_row;
use crate::file_writes::replace::{move_new, sync_path};
use crate::file_writes::trim::{Halt, TrimFailure, TrimFile, WriteRun};

/// Puts back what the lyrics save `undo` replaced, or removes the file it created. The caller found
/// that `file` still holds exactly what the save wrote.
pub fn undo_lyrics(run: &mut WriteRun, file: &TrimFile, undo: &UndoRow) -> Result<(), Halt> {
    let prior = match undo.prior_json.as_deref() {
        Some(json) => Some(
            prior_bytes(json).ok_or(Halt::Failed(TrimFailure::Unavailable(
                "the saved lyrics cannot be read back",
            )))?,
        ),
        None => None,
    };
    let name = file.name()?;
    let op = new_op_id()?;
    let row = JournalRow {
        op_id: op.clone(),
        batch_id: undo.batch_id,
        kind: "lyrics_undo".to_string(),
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
    insert_journal(run.conn, &row)?;
    run.fault.check(Step::Journaled)?;

    let mark = UndoMark {
        sweep: vec![SweepEntry {
            name: row.backup_name.clone(),
            size: file.size,
        }],
        written_blake3: None,
    };
    match write_undo(run, file, undo, &row, &mark, prior.as_deref()) {
        Err(Halt::Failed(why)) => {
            run.settle(file, &row.op_id);
            Err(Halt::Failed(why))
        }
        done => done,
    }
}

fn write_undo(
    run: &mut WriteRun,
    file: &TrimFile,
    undo: &UndoRow,
    row: &JournalRow,
    mark: &UndoMark,
    prior: Option<&[u8]>,
) -> Result<(), Halt> {
    let dir = file.dir()?;
    let (temp, backup) = (dir.join(&row.temp_name), dir.join(&row.backup_name));
    if let Some(bytes) = prior {
        write_new(&temp, bytes)?;
        run.fault.check(Step::TempWritten)?;
        sync_path(&temp)?;
        run.fault.check(Step::Verified)?;
    }
    set_phase(run.conn, &row.op_id, "temp_synced", Some(&json(mark)?))?;
    run.fault.check(Step::TempSynced)?;

    match prior {
        Some(_) => swap(&file.source, &temp, &backup)?,
        None => move_new(&file.source, &backup).map_err(|e| TrimFailure::of_io(&e))?,
    }
    // The saved file is swept next; hidden, it stays out of sight if that delete fails.
    let _ = set_hidden(&backup);
    set_phase(run.conn, &row.op_id, "replaced", None)?;
    run.fault.check(Step::Replaced)?;

    if prior.is_some() {
        sync_path(&file.source)?;
        run.fault.check(Step::SourceSynced)?;
    }

    let finished = finish_file(run.conn, &row.op_id, run.now)?;
    let _ = mark_batch_undone(run.conn, undo.batch_id, run.now);
    run.fault.check(Step::Finished)?;

    // A file the sweep cannot delete now stays listed, and the next sweep retries it.
    let swept = undo_row(run.conn, finished.undo_id)
        .and_then(|marked| marked.map_or(Ok(()), |marked| sweep_row(run.conn, &marked, dir)));
    if let Err(e) = swept {
        eprintln!(
            "[file_writes] cannot sweep after lyrics undo {}: {e}",
            undo.id
        );
    }
    run.fault.check(Step::Swept)?;
    Ok(())
}
