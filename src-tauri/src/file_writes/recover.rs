/*
 * Recovery of writes a crash or a failed step left half done. Each journal row is settled from what
 * the disk holds: the source, its temp and its backup are read, and the row is rolled back, completed
 * or left for the user. A file an undo row keeps as its backup is never deleted or renamed away. A
 * lyrics file Plisto was creating is removed only while it holds exactly the bytes it wrote. The
 * sweep then deletes the files committed writes listed, each only while its size still matches.
 */

// -- Module Declarations --
mod sweep;

// -- Library Imports --
use std::collections::HashMap;
use std::fs;
use std::io;
use std::path::{Component, Path, PathBuf};
use std::sync::atomic::AtomicBool;
use std::sync::mpsc;
use std::thread;
use std::time::Duration;

use rusqlite::Connection;

// -- Local Imports --
use super::attrs::{clear_hidden, set_hidden};
use super::container::pace::Pace;
use super::frame::{hash_file, WrittenFile};
use super::lyrics::holds_draft;
use super::replace::{replace, ReplaceOutcome};
use crate::db;
use crate::db::file_writes::{
    backup_names, drop_journal, finish_file, journal_roots, journal_rows, undo_row, JournalRow,
    UndoDraft, UndoMark,
};
use crate::dto::WriteRecovery;
use crate::scan::{file_stats_checked, root_reachable};

pub use sweep::sweep_pending;
pub(super) use sweep::{sweep_place, sweep_row};

// A dead network share can hang a folder listing for tens of seconds; launch never waits that long.
const BOOT_REACH_DEADLINE: Duration = Duration::from_secs(2);

/// What recovery did with one journal row.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum RowOutcome {
    /// The replace never ran: the temp is gone and so is the row.
    Dropped,
    /// The original is back under the source name. The row stays only when the temp could not be
    /// deleted, which the next run settles as `Dropped`.
    Restored,
    /// The write had committed on disk; its undo row was recorded.
    Finished,
    /// The finished temp was moved into place with no original left; the row is gone.
    Moved,
    /// Nothing safe could be done; the row and the files are kept as they are.
    Held,
}

/// Settles one journal row under `root`. Also the inline path a writer takes when a step fails.
pub fn recover_row(
    conn: &Connection,
    root: &Path,
    row: &JournalRow,
    now: i64,
) -> rusqlite::Result<RowOutcome> {
    // An empty path, one that could leave the root or replace it outright, or a temp or backup name
    // that is more than a file name, is never acted on.
    let rel = Path::new(&row.rel_path);
    let inside = rel.components().next().is_some()
        && rel.components().all(|c| matches!(c, Component::Normal(_)));
    let creating = row.kind == "lyrics" && row.backup_name.is_empty();
    let backup_ok = creating || file_name_only(&row.backup_name);
    if !inside || !file_name_only(&row.temp_name) || !backup_ok {
        eprintln!(
            "[file_writes] holding {}: {:?} or its names leave the folder",
            row.op_id, row.rel_path
        );
        return Ok(RowOutcome::Held);
    }
    let protected = backup_names(conn)?;
    let source = root.join(rel);
    let Some(dir) = source.parent().map(Path::to_path_buf) else {
        return Ok(RowOutcome::Held);
    };
    if creating {
        return recover_create(conn, &source, &dir.join(&row.temp_name), row);
    }
    let place = Place {
        temp: dir.join(&row.temp_name),
        backup: dir.join(&row.backup_name),
        temp_kept: protected.contains(&row.temp_name),
        backup_kept: protected.contains(&row.backup_name),
        source,
    };
    let (Ok(source_now), Ok(temp_now), Ok(backup_now)) =
        (stat(&place.source), stat(&place.temp), stat(&place.backup))
    else {
        return Ok(RowOutcome::Held);
    };
    let synced = row.phase != "journaled";
    // A write that keeps the length and lands in the same second reads as the original on both; the
    // hash the row records of the written file tells them apart.
    let matches_pre = match source_now == Some((row.pre_size, row.pre_mtime)) {
        false => false,
        true => match holds_recorded(&place.source, row) {
            Some(written) => !written,
            None => return Ok(RowOutcome::Held),
        },
    };
    let (has_temp, has_backup) = (temp_now.is_some(), backup_now.is_some());

    // In order: the replace never ran; it ran; the source is gone and the original waits; only the
    // finished temp is left; the write committed and its backup was lost. Anything else is held.
    let outcome = match (source_now.is_some(), has_temp, has_backup) {
        (true, _, false) if matches_pre => {
            if has_temp && !place.temp_kept && !remove(&place.temp) {
                return Ok(RowOutcome::Held);
            }
            RowOutcome::Dropped
        }
        (true, false, true) if !matches_pre && !place.backup_kept => swap_back(&place),
        (false, _, true) if !place.backup_kept => rename_back(&place),
        // A lyrics file deleted under a write stays deleted: the finished temp is not moved in.
        (false, true, false) if matches!(row.kind.as_str(), "lyrics" | "lyrics_undo") => {
            if !remove(&place.temp) {
                return Ok(RowOutcome::Held);
            }
            RowOutcome::Dropped
        }
        (false, true, false) if synced && !place.temp_kept => {
            if fs::rename(&place.temp, &place.source).is_err() {
                return Ok(RowOutcome::Held);
            }
            RowOutcome::Moved
        }
        (true, false, false)
            if synced && row.undo_json.is_some() && committed(conn, row, &dir, source_now)? =>
        {
            return Ok(match finish_file(conn, &row.op_id, now) {
                Ok(_) => RowOutcome::Finished,
                Err(e) => {
                    eprintln!(
                        "[file_writes] cannot finish {}: {e}",
                        place.source.display()
                    );
                    RowOutcome::Held
                }
            });
        }
        _ => RowOutcome::Held,
    };
    if outcome != RowOutcome::Held && !place.temp_left() {
        drop_journal(conn, &row.op_id)?;
    }
    Ok(outcome)
}

// A lyrics file that did not exist before the write. The move from the temp is atomic, so a temp
// still on disk means it never ran and whatever holds the name is not Plisto's; with the temp gone,
// the file is removed only while it holds exactly the recorded bytes.
fn recover_create(
    conn: &Connection,
    source: &Path,
    temp: &Path,
    row: &JournalRow,
) -> rusqlite::Result<RowOutcome> {
    let moved = !temp.exists();
    if !moved && !remove(temp) {
        return Ok(RowOutcome::Held);
    }
    let ours = moved
        && row
            .undo_json
            .as_deref()
            .is_some_and(|json| holds_draft(source, json));
    if ours && !remove(source) {
        return Ok(RowOutcome::Held);
    }
    drop_journal(conn, &row.op_id)?;
    Ok(if ours {
        RowOutcome::Restored
    } else {
        RowOutcome::Dropped
    })
}

// Whether a changed source with no temp or backup left can be taken as the written file. A forward
// write is. An undo is when the source holds the file it recorded writing. An undo row without that
// hash is a trim undo only when the source has the recorded size of the kept backup it puts back and
// the size and mtime of that backup on disk, which the undo's copy keeps; finishing it sweeps the
// backup. Any other undo, or one whose backup is gone, is held.
fn committed(
    conn: &Connection,
    row: &JournalRow,
    dir: &Path,
    source_now: Option<(i64, i64)>,
) -> rusqlite::Result<bool> {
    if row.kind.ends_with("_undo") && recorded_hash(row).is_some() {
        return Ok(holds_recorded(&dir.join(file_name_of(row)), row) == Some(true));
    }
    if row.kind != "trim_undo" {
        return Ok(!row.kind.ends_with("_undo"));
    }
    let undo = match row.target_undo_id {
        Some(id) => undo_row(conn, id)?,
        None => None,
    };
    let kept = undo.and_then(|u| u.backup_size.zip(u.backup_name));
    let Some((size, name)) = kept.filter(|(_, name)| file_name_only(name)) else {
        return Ok(false);
    };
    let kept_now = stat(&dir.join(&name)).ok().flatten();
    Ok(kept_now.is_some_and(|(kept_size, _)| kept_size == size) && kept_now == source_now)
}

// The blake3 in hex of the file the row's write produced, as its undo data records it: a forward
// write's `written_json`, an undo's mark. None for a row that records none.
fn recorded_hash(row: &JournalRow) -> Option<String> {
    let json = row.undo_json.as_deref()?;
    match row.kind.ends_with("_undo") {
        true => serde_json::from_str::<UndoMark>(json).ok()?.written_blake3,
        false => {
            let draft: UndoDraft = serde_json::from_str(json).ok()?;
            let written: WrittenFile = serde_json::from_str(draft.written_json.as_deref()?).ok()?;
            Some(written.blake3)
        }
    }
}

// Whether `path` holds the file the row recorded writing: false when the row records no hash, None
// when the file cannot be read.
fn holds_recorded(path: &Path, row: &JournalRow) -> Option<bool> {
    let Some(want) = recorded_hash(row) else {
        return Some(false);
    };
    let (no_yield, no_cancel) = (AtomicBool::new(false), || false);
    let found = hash_file(path, &mut Pace::new(&no_yield, &no_cancel)).ok()?;
    Some(found.blake3 == want)
}

// The source's name within its folder.
fn file_name_of(row: &JournalRow) -> &std::ffi::OsStr {
    Path::new(&row.rel_path).file_name().unwrap_or_default()
}

// True for a single file name: one normal component and no separator.
pub(super) fn file_name_only(name: &str) -> bool {
    let mut parts = Path::new(name).components();
    matches!(parts.next(), Some(Component::Normal(_)))
        && parts.next().is_none()
        && !name.contains(['\\', '/'])
}

/// The three names of one row, and which of them an undo row keeps as its backup.
struct Place {
    source: PathBuf,
    temp: PathBuf,
    backup: PathBuf,
    temp_kept: bool,
    backup_kept: bool,
}

impl Place {
    /// True while a temp recovery must delete is still on disk; its row then stays for the next run.
    fn temp_left(&self) -> bool {
        !self.temp_kept && self.temp.exists()
    }
}

// The replace ran: the backup goes back over the source, and the written file lands under the temp
// name, which is then deleted. An error 1177 leaves the source gone, which `rename_back` settles.
fn swap_back(place: &Place) -> RowOutcome {
    match replace(&place.source, &place.backup, &place.temp) {
        Ok(ReplaceOutcome::Replaced) => {
            let _ = clear_hidden(&place.source);
            if place.temp_kept {
                // An undo's temp is a kept backup, and the swap has just put its bytes back.
                let _ = set_hidden(&place.temp);
            } else {
                remove(&place.temp);
            }
            RowOutcome::Restored
        }
        Ok(ReplaceOutcome::OriginalAtBackup) => rename_back(place),
        _ => RowOutcome::Held,
    }
}

// The source is gone and the original waits under the backup name.
fn rename_back(place: &Place) -> RowOutcome {
    if fs::rename(&place.backup, &place.source).is_err() {
        return RowOutcome::Held;
    }
    let _ = clear_hidden(&place.source);
    if !place.temp_kept {
        remove(&place.temp);
    }
    RowOutcome::Restored
}

/// Settles every journal row of one reachable root into `report`. On an error, `report` keeps what
/// the rows before it settled.
pub fn recover_root(
    conn: &Connection,
    root_id: i64,
    root: &Path,
    now: i64,
    report: &mut WriteRecovery,
) -> rusqlite::Result<()> {
    for row in journal_rows(conn, root_id)? {
        match recover_row(conn, root, &row, now)? {
            RowOutcome::Dropped => {}
            RowOutcome::Restored => report.restored += 1,
            RowOutcome::Finished => report.finished += 1,
            RowOutcome::Moved | RowOutcome::Held => report.flag(
                &row.op_id,
                root.join(&row.rel_path).to_string_lossy().into_owned(),
            ),
        }
    }
    Ok(())
}

/// Counts every journal row of a root that does not answer as held offline.
pub fn held_offline(
    conn: &Connection,
    root_id: i64,
    report: &mut WriteRecovery,
) -> rusqlite::Result<()> {
    for row in journal_rows(conn, root_id)? {
        report.flag_offline(&row.op_id);
    }
    Ok(())
}

/// The scan's run for one root: its rows are settled when it is reachable and counted as held
/// offline otherwise. What was found goes to `found` before any error returns; an error means a
/// reachable root sits the pass out.
pub fn recover_for_scan(
    conn: &Connection,
    root_id: i64,
    root: &Path,
    reachable: bool,
    now: i64,
    found: impl FnOnce(WriteRecovery),
) -> rusqlite::Result<()> {
    let mut report = WriteRecovery::default();
    let settled = if reachable {
        recover_root(conn, root_id, root, now, &mut report)
    } else {
        held_offline(conn, root_id, &mut report)
    };
    if !report.is_empty() {
        found(report);
    }
    settled
}

/// The launch run: every root with journal rows is recovered into `report` when it answers within
/// the deadline, and counted as held offline otherwise. The sweep follows, reusing what was learned
/// of each root; the caller's `reachable` keeps those answers for whatever runs next. On an error,
/// `report` keeps what was settled before it.
pub fn recover_at_boot(
    conn: &Connection,
    now: i64,
    report: &mut WriteRecovery,
    reachable: &mut impl FnMut(&Path) -> bool,
) -> rusqlite::Result<()> {
    for root_id in journal_roots(conn)? {
        match db::root_target(conn, root_id)? {
            Some((_, path)) if reachable(Path::new(&path)) => {
                recover_root(conn, root_id, Path::new(&path), now, report)?;
            }
            _ => held_offline(conn, root_id, report)?,
        }
    }
    sweep_pending(conn, reachable)
}

/// A root check that asks each path once and gives up on a share that does not answer in time.
pub fn reach_check() -> impl FnMut(&Path) -> bool {
    let mut seen: HashMap<PathBuf, bool> = HashMap::new();
    move |path: &Path| {
        *seen
            .entry(path.to_path_buf())
            .or_insert_with(|| reachable_within(path, BOOT_REACH_DEADLINE, root_reachable))
    }
}

/// Whether `probe` answers true for the root within `deadline`. The probe runs on its own thread,
/// which is left to finish on its own when the deadline passes.
fn reachable_within(path: &Path, deadline: Duration, probe: fn(&Path) -> bool) -> bool {
    let (tx, rx) = mpsc::channel();
    let path = path.to_path_buf();
    thread::spawn(move || {
        let _ = tx.send(probe(&path));
    });
    rx.recv_timeout(deadline).unwrap_or(false)
}

// Size and mtime as the scan reads them, None when the file is absent. Any other error is returned,
// and the caller then holds the row rather than act on a guess.
fn stat(path: &Path) -> io::Result<Option<(i64, i64)>> {
    match file_stats_checked(path) {
        Ok(found) => Ok(Some(found)),
        Err(e) if e.kind() == io::ErrorKind::NotFound => Ok(None),
        Err(e) => Err(e),
    }
}

// Deletes a file; true when it is gone, whether deleted now or already absent.
pub(super) fn remove(path: &Path) -> bool {
    match fs::remove_file(path) {
        Ok(()) => true,
        Err(e) => e.kind() == io::ErrorKind::NotFound,
    }
}

#[cfg(test)]
mod fault_tests;
#[cfg(test)]
mod sweep_tests;
#[cfg(test)]
mod tests;
#[cfg(test)]
mod undo_tests;
