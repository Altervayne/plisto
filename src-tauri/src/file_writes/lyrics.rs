/*
 * Saving a library track's `.lrc` lyrics file beside its audio file, and putting back what was
 * there. The text goes to a temp beside the file and is synced. An existing file is swapped out
 * with `ReplaceFileW` under a hidden backup name, and the save is rolled back unless that backup
 * holds the bytes the caller read; the sweep deletes it once the save is recorded. A new file is
 * moved in under a name that must still be free, so a file that appeared meanwhile is never
 * replaced. The prior bytes live in the undo row rather than in a kept backup. The audio file is
 * never opened for writing. Every step is journaled as for the trim, and recovery leaves the prior
 * file or no file, never a partial one.
 */

// -- Module Declarations --
mod undo;

// -- Library Imports --
use std::fs;
use std::io::{self, Write};
use std::path::Path;

use base64::engine::general_purpose::STANDARD as BASE64;
use base64::Engine;
use serde::{Deserialize, Serialize};

// -- Local Imports --
use super::attrs::set_hidden;
use super::fault::Step;
use super::frame::{json, swap};
use super::names::{backup_name, new_op_id, temp_name};
use super::recover::sweep_row;
use super::replace::{move_new, sync_path};
use super::trim::{Halt, TrimFailure, TrimFile, WriteRun};
use crate::db::file_writes::{
    begin_batch, finish_batch, finish_file, insert_journal, set_phase, undo_row, JournalRow,
    SweepEntry, UndoDraft,
};
use crate::lyrics::content_hash;
use crate::scan::file_stats_checked;

pub use undo::undo_lyrics;

/// A track's lyrics file as the refusals found it. `file.source` is the `.lrc` path; its size and
/// mtime are 0 when there is no file yet, and `prior` holds the bytes of the one there is.
#[derive(Debug, Clone, PartialEq)]
pub struct LyricsFile {
    pub file: TrimFile,
    pub prior: Option<Vec<u8>>,
}

/// What a save wrote, stored as the undo row's `written_json`: the bytes' blake3 hash and length,
/// which an undo and a recovery compare the file against, and the save's random op id, the token
/// of its undo handle, which two saves of the same bytes never share.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
struct Written {
    hash: String,
    size: i64,
    op: String,
}

/// The bytes a save replaced, in base64, stored as the undo row's `prior_json`. A save that created
/// the file stores none.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
struct Prior {
    bytes: String,
}

/// A recorded save: its undo row and the op id its undo handle carries.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct Saved {
    pub undo_id: i64,
    pub op: String,
}

/// Writes `bytes` as the lyrics file `side`, replacing the file there is or creating it.
pub fn save_lyrics(run: &mut WriteRun, side: &LyricsFile, bytes: &[u8]) -> Result<Saved, Halt> {
    let batch_id = begin_batch(run.conn, "lyrics", Some(&side.file.title), run.now)?;
    save_lyrics_in(run, batch_id, side, bytes)
}

/// `save_lyrics` as one write of the batch `batch_id`.
pub fn save_lyrics_in(
    run: &mut WriteRun,
    batch_id: i64,
    side: &LyricsFile,
    bytes: &[u8],
) -> Result<Saved, Halt> {
    let file = &side.file;
    let name = file.name()?;
    let op = new_op_id()?;
    let row = JournalRow {
        op_id: op.clone(),
        batch_id,
        kind: "lyrics".to_string(),
        root_id: file.root_id,
        rel_path: file.rel_path.clone(),
        rel_key: String::new(),
        temp_name: temp_name(&op, name),
        // An empty backup name marks a create, which recovery undoes by removing the new file.
        backup_name: match side.prior {
            Some(_) => backup_name(&op, name),
            None => String::new(),
        },
        pre_size: file.size,
        pre_mtime: file.mtime,
        phase: String::new(),
        undo_json: None,
        target_undo_id: None,
        created_at: run.now,
    };
    insert_journal(run.conn, &row)?;
    run.fault.check(Step::Journaled)?;

    match write_lyrics(run, side, &row, bytes) {
        Err(Halt::Failed(why)) => {
            run.settle(file, &row.op_id);
            let _ = finish_batch(run.conn, row.batch_id, run.now);
            Err(Halt::Failed(why))
        }
        done => done,
    }
}

fn write_lyrics(
    run: &mut WriteRun,
    side: &LyricsFile,
    row: &JournalRow,
    bytes: &[u8],
) -> Result<Saved, Halt> {
    let file = &side.file;
    let dir = file.dir()?;
    let (temp, backup) = (dir.join(&row.temp_name), dir.join(&row.backup_name));
    write_new(&temp, bytes)?;
    run.fault.check(Step::TempWritten)?;

    sync_path(&temp)?;
    run.fault.check(Step::Verified)?;
    let (post_size, post_mtime) = file_stats_checked(&temp)?;
    let mut draft = UndoDraft {
        track_id: Some(file.track_id),
        root_id: Some(file.root_id),
        root_path: file.root.to_string_lossy().into_owned(),
        rel_path: row.rel_path.clone(),
        title: file.title.clone(),
        prior_json: side.prior.as_deref().map(prior_json).transpose()?,
        written_json: Some(json(&written(bytes, &row.op_id))?),
        post_size,
        post_mtime,
        // The replaced file lands under the backup name, and goes once the save is recorded.
        sweep: match side.prior {
            Some(_) => vec![SweepEntry {
                name: row.backup_name.clone(),
                size: file.size,
            }],
            None => Vec::new(),
        },
        ..UndoDraft::default()
    };
    set_phase(run.conn, &row.op_id, "temp_synced", Some(&json(&draft)?))?;
    run.fault.check(Step::TempSynced)?;

    match &side.prior {
        Some(prior) => {
            swap(&file.source, &temp, &backup)?;
            // A backup left visible is still safe: the scan skips the staging prefix.
            let _ = set_hidden(&backup);
            set_phase(run.conn, &row.op_id, "replaced", None)?;
            // The file swapped out must be the one the caller read. One rewritten in between is put
            // back by the failure's recovery, and the save is refused.
            let swapped = fs::read(&backup).map(|b| content_hash(&b));
            if swapped.ok() != Some(content_hash(prior)) {
                return Err(Halt::Failed(TrimFailure::Changed));
            }
        }
        None => {
            move_new(&temp, &file.source).map_err(|e| match e.raw_os_error() {
                Some(80 | 183) => TrimFailure::Changed,
                _ => TrimFailure::of_io(&e),
            })?;
            set_phase(run.conn, &row.op_id, "replaced", None)?;
        }
    }
    run.fault.check(Step::Replaced)?;

    sync_path(&file.source)?;
    let synced = file_stats_checked(&file.source)?;
    if synced != (post_size, post_mtime) {
        (draft.post_size, draft.post_mtime) = synced;
        set_phase(run.conn, &row.op_id, "replaced", Some(&json(&draft)?))?;
    }
    run.fault.check(Step::SourceSynced)?;

    let finished = finish_file(run.conn, &row.op_id, run.now)?;
    let _ = finish_batch(run.conn, row.batch_id, run.now);
    run.fault.check(Step::Finished)?;

    // A backup the sweep cannot delete now stays listed, and the next sweep retries it.
    let swept = undo_row(run.conn, finished.undo_id)
        .and_then(|saved| saved.map_or(Ok(()), |saved| sweep_row(run.conn, &saved, dir)));
    if let Err(e) = swept {
        eprintln!(
            "[file_writes] cannot sweep after lyrics save {}: {e}",
            row.op_id
        );
    }
    run.fault.check(Step::Swept)?;

    Ok(Saved {
        undo_id: finished.undo_id,
        op: row.op_id.clone(),
    })
}

/// Creates `path`, which must not exist yet, holding `bytes`.
fn write_new(path: &Path, bytes: &[u8]) -> io::Result<()> {
    fs::File::options()
        .write(true)
        .create_new(true)
        .open(path)?
        .write_all(bytes)
}

fn written(bytes: &[u8], op: &str) -> Written {
    Written {
        hash: content_hash(bytes),
        size: bytes.len() as i64,
        op: op.to_string(),
    }
}

fn prior_json(bytes: &[u8]) -> Result<String, Halt> {
    json(&Prior {
        bytes: BASE64.encode(bytes),
    })
}

/// The bytes an undo row's `prior_json` holds. None when it holds none or cannot be read.
fn prior_bytes(prior_json: &str) -> Option<Vec<u8>> {
    let prior: Prior = serde_json::from_str(prior_json).ok()?;
    BASE64.decode(prior.bytes).ok()
}

/// Whether `path` holds exactly the bytes recorded in `written_json`. False for a missing or
/// unreadable file.
pub fn holds_written(path: &Path, written_json: &str) -> bool {
    let Ok(want) = serde_json::from_str::<Written>(written_json) else {
        return false;
    };
    let same_size = fs::metadata(path).is_ok_and(|md| md.is_file() && md.len() as i64 == want.size);
    same_size && fs::read(path).is_ok_and(|bytes| content_hash(&bytes) == want.hash)
}

/// The op id recorded in `written_json`, the token an undo handle carries.
pub fn written_op(written_json: &str) -> Option<String> {
    serde_json::from_str::<Written>(written_json)
        .ok()
        .map(|w| w.op)
}

/// `holds_written` for the draft a journal row carries in its `undo_json`.
pub(super) fn holds_draft(path: &Path, undo_json: &str) -> bool {
    serde_json::from_str::<UndoDraft>(undo_json)
        .ok()
        .and_then(|draft| draft.written_json)
        .is_some_and(|written| holds_written(path, &written))
}

#[cfg(test)]
mod fault_tests;
#[cfg(test)]
pub(crate) mod tests;
