/*
 * A stamp run: one batch's files written in turn, each under the lock taken for it alone, so a user
 * command waits at most for the file in flight. Before each write the file's values are resolved
 * again from the index (a file whose values moved since the confirm is `edited`), and its folder,
 * the player, its read-only attribute and the room beside it are checked again. A file that yields
 * the lock mid-write is restarted once the user command is done, up to a cap. A cancel stops the run
 * between files. The run stops itself, as a cancel, once 20 files were attempted and more than one
 * in twenty failed.
 */

// -- Library Imports --
use std::io;
use std::path::Path;
use std::sync::atomic::AtomicBool;

use rusqlite::{params, Connection, OptionalExtension};

// -- Local Imports --
use super::preview::{rel_path_of, PlannedFile, SPACE_SLACK};
use super::write::{stamp_in_place, StampJob};
use super::{diff_file, FileSkip};
use crate::db::file_writes::finish_batch;
use crate::db::stamp_diff::{stamp_target, StampTarget};
use crate::dto::{SkipReason, StampEvent, StampOutcome, StampResultGroup, StampSummary, TrackRef};
use crate::file_writes::attrs::is_read_only;
use crate::file_writes::container::pace::Pace;
use crate::file_writes::trim::{restart_on_yield, Halt, TrimFailure, TrimFile, WriteRun};
use crate::scan::file_stats_checked;

/// Files attempted before the failure stop may fire.
pub const FAILURE_FLOOR: usize = 20;

/// One file a run takes a turn on: a planned file of the preview, or a track a retry names, which is
/// resolved from the index alone.
#[derive(Debug, Clone)]
pub enum RunFile {
    Planned(Box<PlannedFile>),
    Retry(i64),
}

impl RunFile {
    fn track_id(&self) -> i64 {
        match self {
            RunFile::Planned(p) => p.target.track_id,
            RunFile::Retry(id) => *id,
        }
    }
}

/// The checks a run asks the app for, per file.
pub struct Checks<'a> {
    /// Whether a library folder answers.
    pub reachable: &'a dyn Fn(&Path) -> bool,
    /// Whether the player holds the track open now or next.
    pub in_use: &'a dyn Fn(i64) -> bool,
    /// The free bytes of the volume holding a folder.
    pub free: &'a dyn Fn(&Path) -> io::Result<u64>,
}

/// A run's batch and settings.
pub struct BatchRun<'a> {
    pub batch_id: i64,
    pub keep_days: Option<i64>,
    /// Asked between files; a raised flag ends the run before the next one.
    pub cancelled: &'a dyn Fn() -> bool,
    pub checks: Checks<'a>,
    /// Whether the run's restore point was saved, for its summary.
    pub point_saved: bool,
}

/// How one file's turn ended.
struct Turn {
    outcome: StampOutcome,
    detail: Option<String>,
    reread: Vec<i64>,
}

impl Turn {
    fn skip(reason: SkipReason) -> Self {
        Turn {
            outcome: StampOutcome::Skipped(reason),
            detail: None,
            reread: Vec::new(),
        }
    }

    fn failed(detail: String) -> Self {
        Turn {
            outcome: StampOutcome::Skipped(SkipReason::Failed),
            detail: Some(detail),
            reread: Vec::new(),
        }
    }
}

/// Writes `files` into the batch, emitting a `started` event, one `file` event per file and the
/// `finished` summary, whose groups also hold `skips`, the preview's files left alone. `hold` takes
/// the lock for one file and waits out a user command; its error ends the run as cancelled. Returns
/// the summary and the track ids the re-reads changed; only a test's fault seam ends it early.
pub fn run_files<G>(
    run: &mut WriteRun,
    batch: &BatchRun,
    files: &[RunFile],
    skips: &[(SkipReason, TrackRef)],
    mut hold: impl FnMut() -> Result<G, Halt>,
    emit: &mut dyn FnMut(StampEvent),
) -> Result<(StampSummary, Vec<i64>), Halt> {
    emit(StampEvent::Started {
        total: files.len() as u32,
    });
    let mut groups: Vec<StampResultGroup> = Vec::new();
    for (reason, track) in skips {
        add(&mut groups, StampOutcome::Skipped(*reason), track.clone());
    }
    let (mut cancelled, mut stopped) = (false, false);
    let (mut attempted, mut failed) = (0usize, 0usize);
    let mut reread = Vec::new();
    for (index, file) in files.iter().enumerate() {
        if (batch.cancelled)() {
            cancelled = true;
            break;
        }
        let Ok(guard) = hold() else {
            cancelled = true;
            break;
        };
        let mut lock = Some(guard);
        let attempt = || take_turn(run, batch, file);
        let retake = || {
            drop(lock.take());
            lock = Some(hold()?);
            Ok(())
        };
        let turn = match restart_on_yield(attempt, retake) {
            Ok(turn) => turn,
            Err(halt @ Halt::Aborted(_)) => return Err(halt),
            // Only the wait for the lock after a yield can see the cancel; the file is untouched.
            Err(Halt::Failed(TrimFailure::Cancelled)) => {
                cancelled = true;
                break;
            }
            Err(halt) => Turn::failed(halt.to_string()),
        };
        drop(lock);
        attempted += 1;
        if turn.outcome == StampOutcome::Skipped(SkipReason::Failed) {
            failed += 1;
        }
        reread.extend(&turn.reread);
        let track_ref = track_ref(run.conn, file);
        add(&mut groups, turn.outcome, track_ref);
        emit(StampEvent::File {
            index: index as u32,
            track_id: file.track_id(),
            outcome: turn.outcome,
            detail: turn.detail,
        });
        if stops_for_failures(attempted, failed) {
            cancelled = true;
            stopped = true;
            break;
        }
    }
    let _ = finish_batch(run.conn, batch.batch_id, run.now);
    let summary = StampSummary {
        batch_id: batch.batch_id,
        cancelled,
        groups,
        point_saved: batch.point_saved,
        stopped_for_failures: stopped,
    };
    emit(StampEvent::Finished {
        summary: summary.clone(),
    });
    Ok((summary, reread))
}

/// Whether a run stops itself: at least `FAILURE_FLOOR` files attempted, more than one in twenty failed.
fn stops_for_failures(attempted: usize, failed: usize) -> bool {
    attempted >= FAILURE_FLOOR && failed * 20 > attempted
}

/// Adds `track` to the group of its outcome, opening the group on its first track.
pub fn add(groups: &mut Vec<StampResultGroup>, outcome: StampOutcome, track: TrackRef) {
    match groups.iter_mut().find(|g| g.outcome == outcome) {
        Some(group) => group.tracks.push(track),
        None => groups.push(StampResultGroup {
            outcome,
            tracks: vec![track],
        }),
    }
}

// One attempt at one file with the lock held. A yield comes back as `Halt::Yielded` for the caller
// to restart; every other end of the file is a turn.
fn take_turn(run: &mut WriteRun, batch: &BatchRun, file: &RunFile) -> Result<Turn, Halt> {
    let Some(target) = stamp_target(run.conn, file.track_id())? else {
        return Ok(Turn::skip(SkipReason::Edited));
    };
    if let RunFile::Planned(planned) = file {
        if planned.target.values != target.values || planned.target.path != target.path {
            return Ok(Turn::skip(SkipReason::Edited));
        }
    }
    let checks = &batch.checks;
    if let Some(reason) = target.index_skip(checks.reachable) {
        return Ok(Turn::skip(reason));
    }
    if (checks.in_use)(target.track_id) {
        return Ok(Turn::skip(SkipReason::InUse));
    }
    let file = match on_disk(&target) {
        Ok(file) => file,
        Err(e) if e.kind() == io::ErrorKind::NotFound => {
            return Ok(Turn::skip(SkipReason::Missing))
        }
        Err(e) => return Ok(Turn::failed(TrimFailure::of_io(&e).to_string())),
    };
    match is_read_only(&file.source) {
        Ok(true) => return Ok(Turn::skip(SkipReason::ReadOnly)),
        Ok(false) => {}
        Err(e) => return Ok(Turn::failed(TrimFailure::of_io(&e).to_string())),
    }
    // The diff is a read: it never yields, so a user command only waits on the write itself.
    let still = AtomicBool::new(false);
    let never = || false;
    let diff = match diff_file(&file.source, &target.values, &mut Pace::new(&still, &never)) {
        Ok(diff) => diff,
        Err(FileSkip::Layout(detail)) => {
            return Ok(Turn {
                detail: Some(detail),
                ..Turn::skip(SkipReason::Layout)
            })
        }
        Err(FileSkip::Failed(detail)) => return Ok(Turn::failed(detail)),
        Err(skip) => return Ok(Turn::skip(skip.reason())),
    };
    let dir = file.dir()?;
    match (checks.free)(dir) {
        Ok(free) if free < file.size.max(0) as u64 + SPACE_SLACK => {
            return Ok(Turn::failed(TrimFailure::Space.to_string()))
        }
        Ok(_) => {}
        Err(e) => return Ok(Turn::failed(TrimFailure::of_io(&e).to_string())),
    }
    let job = StampJob {
        batch_id: batch.batch_id,
        edits: &diff.edits,
        changes: &diff.changes,
        values: &target.values,
        keep_days: batch.keep_days,
    };
    match stamp_in_place(run, &file, &job) {
        Ok(stamped) => Ok(Turn {
            outcome: StampOutcome::Written,
            detail: None,
            reread: stamped.reread,
        }),
        Err(Halt::Failed(TrimFailure::Layout(detail))) => Ok(Turn {
            detail: Some(detail),
            ..Turn::skip(SkipReason::Layout)
        }),
        Err(Halt::Failed(why)) => Ok(Turn::failed(why.to_string())),
        Err(halt) => Err(halt),
    }
}

// The target's file as it is on disk now.
fn on_disk(target: &StampTarget) -> io::Result<TrimFile> {
    let (size, mtime) = file_stats_checked(&target.path)?;
    Ok(TrimFile {
        track_id: target.track_id,
        root_id: target.root_id,
        root: target.root.clone(),
        rel_path: rel_path_of(target),
        source: target.path.clone(),
        title: target.title.clone(),
        size,
        mtime,
        duration_ms: None,
    })
}

// How a result group names the file: from its plan, else from the index as it is now.
fn track_ref(conn: &Connection, file: &RunFile) -> TrackRef {
    let id = match file {
        RunFile::Planned(planned) => return planned.track_ref(),
        RunFile::Retry(id) => *id,
    };
    let row = conn
        .query_row(
            "SELECT COALESCE(te.title, t.raw_title, t.filename), r.path,
                    COALESCE(t.display_path, t.source_path)
             FROM tracks t JOIN roots r ON r.id = t.root_id
             LEFT JOIN track_edits te ON te.track_id = t.id
             WHERE t.id = ?1",
            params![id],
            |r| {
                Ok((
                    r.get::<_, String>(0)?,
                    r.get::<_, String>(1)?,
                    r.get::<_, String>(2)?,
                ))
            },
        )
        .optional()
        .ok()
        .flatten();
    let (title, rel_path) = match row {
        Some((title, root, path)) => {
            let rel = crate::paths::relative_under(Path::new(&path), Path::new(&root))
                .map(|rel| rel.to_string_lossy().into_owned())
                .unwrap_or(path);
            (title, rel)
        }
        None => (id.to_string(), String::new()),
    };
    TrackRef {
        track_id: id,
        title,
        rel_path,
        root_label: None,
    }
}

#[cfg(test)]
mod tests;
