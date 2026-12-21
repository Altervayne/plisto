/*
 * The unit undo of a lyrics tag save. The file as it is now is walked, and the lyrics unit the save
 * wrote goes back to its prior bytes, or is removed when the save added it, only while it still
 * hashes to what the save wrote; any other edit of the file since is left as it is. The revert is
 * planned with the format's tag writer and written in the journaled frame, checked by the verifier,
 * and must read as the lyrics the scan read before the save.
 */

// -- Library Imports --
use std::cell::RefCell;
use std::fs::File;
use std::path::Path;

// -- Local Imports --
use super::{settle_library, LyricsTagWritten};
use crate::db::file_writes::{
    mark_batch_undone, undo_row, JournalRow, SweepEntry, UndoMark, UndoRow,
};
use crate::file_writes::container::emit::emit;
use crate::file_writes::container::pace::Pace;
use crate::file_writes::fault::Step;
use crate::file_writes::frame::{json, write_framed, WrittenFile};
use crate::file_writes::names::{backup_name, new_op_id, temp_name};
use crate::file_writes::recover::sweep_row;
use crate::file_writes::stamp::plan_edits;
use crate::file_writes::stamp::undo::{edits_of, reverts, walk_halt, walker_of};
use crate::file_writes::stamp::write::{halt_of, UnitPrior};
use crate::file_writes::trim::{Halt, TrimFailure, TrimFile, WriteRun};
use crate::file_writes::verify::read_back::{Field, ReadBack};
use crate::file_writes::verify::{verify, Source};
use crate::scan::read_tags_detailed;

/// Undoes the lyrics tag save `undo` recorded on `file` and returns the track ids the re-read
/// changed. Refused with `changed` once the unit it wrote has changed since.
pub fn undo_lyrics_tag(
    run: &mut WriteRun,
    file: &TrimFile,
    undo: &UndoRow,
) -> Result<Vec<i64>, Halt> {
    let nothing = || Halt::Failed(TrimFailure::Unavailable("no lyrics save to undo"));
    let priors: Vec<UnitPrior> = undo
        .prior_json
        .as_deref()
        .and_then(|j| serde_json::from_str(j).ok())
        .ok_or_else(nothing)?;
    let written: LyricsTagWritten = undo
        .written_json
        .as_deref()
        .and_then(|j| serde_json::from_str(j).ok())
        .ok_or_else(nothing)?;
    let walker = walker_of(&file.source)?;
    let never = || false;
    let mut pace = Pace::new(run.yield_flag, &never);
    let layout = walker
        .walk(&mut File::open(&file.source)?, &mut pace)
        .map_err(walk_halt)?;
    let (reverts, changed) = reverts(&layout, &priors, &written.units);
    if reverts.is_empty() || !changed.is_empty() {
        return Err(Halt::Failed(TrimFailure::Changed));
    }
    let edits = edits_of(&file.source, &reverts)?;
    let planned = plan_edits(&mut File::open(&file.source)?, &edits, &mut pace).map_err(halt_of)?;
    let before = read_tags_detailed(&file.source).0;

    let name = file.name()?;
    let op = new_op_id()?;
    let row = JournalRow {
        op_id: op.clone(),
        batch_id: undo.batch_id,
        kind: "lyrics_tag_undo".to_string(),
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
    let sweep = vec![SweepEntry {
        name: row.backup_name.clone(),
        size: file.size,
    }];

    let pace = RefCell::new(pace);
    let emitted = RefCell::new(None);
    let (layout, plan) = (&planned.layout, &planned.plan);
    let write = |temp: &Path| {
        let written = emit(&file.source, layout, plan, temp, &mut pace.borrow_mut())?;
        *emitted.borrow_mut() = Some(written);
        Ok(())
    };
    let check = |temp: &Path| {
        let emitted = emitted.borrow_mut().take().expect("the temp was written");
        let source = Source {
            path: &file.source,
            layout,
            pre_size: file.size,
            pre_mtime: file.mtime,
        };
        let mut intended = before.clone();
        // A row that predates the recorded kind has its units as the only proof.
        intended.lyrics = match written.lyrics_before {
            Some(kind) => Some(kind),
            None => read_tags_detailed(temp).0.lyrics,
        };
        let expect = ReadBack {
            before: before.clone(),
            named: vec![Field::Lyrics],
            intended,
        };
        let pace = &mut pace.borrow_mut();
        let verified = verify(&source, plan, &emitted, temp, &expect, planned.walker, pace)?;
        eprintln!("{}", verified.classes.log_line("lyrics tag undo"));
        Ok(WrittenFile {
            blake3: verified.file_blake3.to_hex().to_string(),
            size: verified.size,
        })
    };
    let record = |done: &WrittenFile, _| {
        json(&UndoMark {
            sweep: sweep.clone(),
            written_blake3: Some(done.blake3.clone()),
        })
    };
    let undo_id = write_framed(run, file, &row, &never, write, check, record)?;
    let _ = mark_batch_undone(run.conn, undo.batch_id, run.now);
    run.fault.check(Step::Finished)?;

    let dir = file.dir()?;
    let swept = undo_row(run.conn, undo_id)
        .and_then(|marked| marked.map_or(Ok(()), |marked| sweep_row(run.conn, &marked, dir)));
    if let Err(e) = swept {
        eprintln!(
            "[file_writes] cannot sweep after lyrics tag undo {}: {e}",
            undo.id
        );
    }
    run.fault.check(Step::Swept)?;
    Ok(settle_library(run.conn, file, run.now))
}
