/*
 * Putting a trimmed file's kept original back, through the put back every kept backup shares. The
 * trim is a batch of one file, so the batch is marked undone with it.
 */

// -- Local Imports --
use super::{Halt, TrimFile, WriteRun};
use crate::db::file_writes::UndoRow;
#[cfg(test)]
pub(super) use crate::file_writes::put_back::check_copied;
use crate::file_writes::put_back::put_back;

/// Puts the original of the trim `undo` back over `file`, which the caller found still has the
/// trimmed file's size and mtime. A row that records the trimmed file's hash refuses a file that no
/// longer holds it. Returns the track ids the re-read changed.
pub fn undo_trim(run: &mut WriteRun, file: &TrimFile, undo: &UndoRow) -> Result<Vec<i64>, Halt> {
    put_back(run, file, undo, "trim_undo", true)
}
