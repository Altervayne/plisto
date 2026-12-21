/*
 * Trimming a library file in place, and putting its original back. The cut is written beside the
 * file under a temp name and swapped in with `ReplaceFileW`; the original stays under a hidden
 * backup name that the trim's undo row keeps. An Opus file goes through the Opus cutter, which
 * copies the packets and the OpusTags verbatim. A WAV, FLAC, MP3 or M4A file is planned by its writer,
 * streamed by the executor and checked by the verifier before the swap. All run in the journaled
 * frame; the trim's undo row records the cut's blake3, which its undo checks the file against. A
 * trim paces its reads and writes on the lock's yield flag; a yielded trim leaves the source
 * untouched and is restarted by its caller, up to a cap.
 */

// -- Module Declarations --
mod undo;

// -- Library Imports --
use std::cell::RefCell;
use std::fmt;
use std::fs::File;
use std::io;
use std::path::{Path, PathBuf};
use std::sync::atomic::AtomicBool;

use rusqlite::Connection;

// -- Local Imports --
use super::container::emit::{emit, EmitError};
use super::container::flac::trim::plan_trim as plan_flac;
use super::container::flac::Flac;
use super::container::mp3::trim::plan_trim as plan_mp3;
use super::container::mp3::Mp3;
use super::container::mp4::trim::plan_trim as plan_m4a;
use super::container::mp4::Mp4;
use super::container::pace::{Pace, Paused};
use super::container::riff::trim::{plan_trim as plan_wav, TrimError};
use super::container::riff::Wav;
use super::container::{Layout, WritePlan};
use super::fault::{Aborted, Fault, Step};
use super::frame::{hash_file, json, stop_if_cancelled, write_framed, WrittenFile};
use super::names::{backup_name, new_op_id, temp_name};
use super::recover::{recover_row, RowOutcome};
use super::verify::read_back::{Field, ReadBack};
use super::verify::{verify, Class, Refusal, Source, Walk};
use crate::db;
use crate::db::file_writes::{
    begin_batch, finish_batch, journal_rows, JournalRow, UndoDraft, DAY_SECS,
};
use crate::dto::{Segment, WriteRecovery};
use crate::scan::read_tags_detailed;
use crate::scan::retry::reread_paths;
use crate::splice::{cut_segment, CutError, Format};

pub use undo::undo_trim;

/// Opus always decodes at 48 kHz, the clock a segment's frames count in.
const OPUS_RATE: i64 = 48_000;

/// The yields one file may take before its trim fails as busy.
pub const MAX_YIELDS: u32 = 3;

// The yield flag of a run that no user command can preempt.
static NO_YIELD: AtomicBool = AtomicBool::new(false);

/// Why a trim or its undo did not happen. Displayed, it is the string the editor parses: the kind,
/// then any detail after a colon.
#[derive(Debug, Clone, PartialEq, Eq)]
pub enum TrimFailure {
    Locked,
    Space,
    Denied,
    Changed,
    InUse,
    Offline,
    Missing,
    /// An export or another job holds the library.
    Busy(&'static str),
    /// The switch is off, the format is not in the trim table, or it is not a library track.
    Unavailable(&'static str),
    /// The write's check found the temp differs from its plan; the detail leads with the class.
    Refused(String),
    /// The file has a shape the writer does not write, or a marker inside the cut.
    Layout(String),
    /// Anything else, led by the Windows code when there is one.
    Other(String),
    /// Cancel was asked before the swap.
    Cancelled,
}

impl fmt::Display for TrimFailure {
    fn fmt(&self, f: &mut fmt::Formatter<'_>) -> fmt::Result {
        match self {
            TrimFailure::Locked => f.write_str("locked"),
            TrimFailure::Space => f.write_str("space"),
            TrimFailure::Denied => f.write_str("denied"),
            TrimFailure::Changed => f.write_str("changed"),
            TrimFailure::InUse => f.write_str("inUse"),
            TrimFailure::Offline => f.write_str("offline"),
            TrimFailure::Missing => f.write_str("missing"),
            TrimFailure::Busy(why) => write!(f, "busy: {why}"),
            TrimFailure::Unavailable(why) => write!(f, "unavailable: {why}"),
            TrimFailure::Refused(detail) => write!(f, "refused: {detail}"),
            TrimFailure::Layout(detail) => write!(f, "layout: {detail}"),
            TrimFailure::Other(detail) => write!(f, "other: {detail}"),
            TrimFailure::Cancelled => f.write_str("cancelled"),
        }
    }
}

impl TrimFailure {
    /// The kind of a file system error, by its Windows code.
    pub fn of_io(e: &io::Error) -> TrimFailure {
        match e.raw_os_error() {
            Some(5) => TrimFailure::Denied,
            Some(32 | 33) => TrimFailure::Locked,
            Some(39 | 112) => TrimFailure::Space,
            Some(code) => TrimFailure::Other(code.to_string()),
            None => TrimFailure::Other(e.to_string()),
        }
    }

    /// The kind of an index error.
    pub fn of_db(e: &rusqlite::Error) -> TrimFailure {
        TrimFailure::Other(e.to_string())
    }

    // A cut or a replace that failed on a file another program holds. Access denied there is a
    // handle that does not share delete, so it reads as locked like a sharing violation.
    pub(super) fn of_held(code: i64) -> TrimFailure {
        match code {
            5 | 32 | 33 => TrimFailure::Locked,
            39 | 112 => TrimFailure::Space,
            _ => TrimFailure::Other(code.to_string()),
        }
    }
}

/// How a write stopped short.
#[derive(Debug, Clone, PartialEq, Eq)]
pub enum Halt {
    /// The write failed; its journal row was settled.
    Failed(TrimFailure),
    /// A user command asked for the lock before the swap; the row was settled and the source is
    /// untouched.
    Yielded,
    /// The fault seam stopped it after this step, leaving files and rows as a crash would.
    Aborted(Step),
}

impl fmt::Display for Halt {
    fn fmt(&self, f: &mut fmt::Formatter<'_>) -> fmt::Result {
        match self {
            Halt::Failed(why) => why.fmt(f),
            Halt::Yielded => f.write_str("busy: yielded"),
            Halt::Aborted(step) => write!(f, "other: stopped after {step:?}"),
        }
    }
}

impl From<TrimFailure> for Halt {
    fn from(why: TrimFailure) -> Self {
        Halt::Failed(why)
    }
}

impl From<Aborted> for Halt {
    fn from(stop: Aborted) -> Self {
        Halt::Aborted(stop.0)
    }
}

impl From<io::Error> for Halt {
    fn from(e: io::Error) -> Self {
        Halt::Failed(TrimFailure::of_io(&e))
    }
}

impl From<rusqlite::Error> for Halt {
    fn from(e: rusqlite::Error) -> Self {
        Halt::Failed(TrimFailure::of_db(&e))
    }
}

impl From<Paused> for Halt {
    fn from(why: Paused) -> Self {
        match why {
            Paused::Yielded => Halt::Yielded,
            Paused::Cancelled => Halt::Failed(TrimFailure::Cancelled),
        }
    }
}

impl From<EmitError> for Halt {
    fn from(e: EmitError) -> Self {
        match e {
            // A plan whose copies do not fit the source would lose bytes.
            EmitError::Plan(e) => {
                Halt::Failed(TrimFailure::Refused(format!("{}: {e}", Class::Loss)))
            }
            EmitError::Paused(why) => why.into(),
            EmitError::Io(e) => e.into(),
        }
    }
}

impl From<Refusal> for Halt {
    fn from(why: Refusal) -> Self {
        match why {
            Refusal::Mismatch(_) => Halt::Failed(TrimFailure::Refused(why.to_string())),
            Refusal::Changed => Halt::Failed(TrimFailure::Changed),
            Refusal::Paused(why) => why.into(),
            Refusal::Io(e) => e.into(),
        }
    }
}

/// A library file the refusals passed, as it is on disk now.
#[derive(Debug, Clone, PartialEq)]
pub struct TrimFile {
    pub track_id: i64,
    pub root_id: i64,
    pub root: PathBuf,
    /// The path below `root`, in its real case; `source` is the two joined.
    pub rel_path: String,
    pub source: PathBuf,
    /// The title snapshot an undo row shows.
    pub title: String,
    pub size: i64,
    pub mtime: i64,
    pub duration_ms: Option<i64>,
}

impl TrimFile {
    pub(super) fn name(&self) -> Result<&str, Halt> {
        self.source
            .file_name()
            .and_then(|n| n.to_str())
            .ok_or(Halt::Failed(TrimFailure::Unavailable(
                "the file has no name",
            )))
    }

    pub(super) fn dir(&self) -> Result<&Path, Halt> {
        self.source
            .parent()
            .ok_or(Halt::Failed(TrimFailure::Unavailable(
                "the file has no folder",
            )))
    }
}

/// One write's context: its index connection, the fault seam, the clock, the lock's yield flag, and
/// the rows an inline recovery could not settle, which the caller reports.
pub struct WriteRun<'a> {
    pub conn: &'a Connection,
    pub fault: Fault,
    pub now: i64,
    /// Raised when a user command waits for the lock; a run built with `new` never sees it.
    pub yield_flag: &'a AtomicBool,
    pub left: WriteRecovery,
}

impl<'a> WriteRun<'a> {
    pub fn new(conn: &'a Connection, fault: Fault, now: i64) -> Self {
        WriteRun {
            conn,
            fault,
            now,
            yield_flag: &NO_YIELD,
            left: WriteRecovery::default(),
        }
    }

    // Settles the row of a failed write as recovery does after a crash. Whatever cannot be settled
    // stays for the next launch or scan, and is reported.
    pub(super) fn settle(&mut self, file: &TrimFile, op_id: &str) {
        let row = journal_rows(self.conn, file.root_id)
            .map(|rows| rows.into_iter().find(|row| row.op_id == op_id));
        let outcome = match row {
            Ok(Some(row)) => recover_row(self.conn, &file.root, &row, self.now),
            Ok(None) => return,
            Err(e) => Err(e),
        };
        match outcome {
            Ok(RowOutcome::Dropped | RowOutcome::Restored | RowOutcome::Finished) => {}
            Ok(RowOutcome::Moved | RowOutcome::Held) => {
                let path = file.source.to_string_lossy().into_owned();
                self.left.flag(op_id, path);
            }
            Err(e) => {
                eprintln!("[file_writes] cannot settle {op_id}: {e}");
                let path = file.source.to_string_lossy().into_owned();
                self.left.flag(op_id, path);
            }
        }
    }
}

/// A committed trim.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct Trimmed {
    pub undo_id: i64,
    pub backup_name: String,
    /// Epoch seconds; None keeps the backup until it is discarded.
    pub expires_at: Option<i64>,
    /// The track ids the re-read changed.
    pub reread: Vec<i64>,
}

/// Opens the connection a write journals on, with every commit synced to the disk before the next
/// file step.
pub fn open_write_conn(db_path: &Path) -> rusqlite::Result<Connection> {
    let conn = db::open_db(db_path)?;
    conn.pragma_update(None, "synchronous", "FULL")?;
    Ok(conn)
}

/// Trims `file` to `segment` in place. `keep_days` sets the backup's expiry from the batch's start,
/// None keeps it until discarded. `cancelled` is asked at each step until the swap, and the run's
/// yield flag at each chunk until then.
pub fn trim_in_place(
    run: &mut WriteRun,
    file: &TrimFile,
    segment: &Segment,
    keep_days: Option<i64>,
    cancelled: &dyn Fn() -> bool,
) -> Result<Trimmed, Halt> {
    stop_if_cancelled(cancelled)?;
    let name = file.name()?;
    let yield_flag = run.yield_flag;
    let mut pace = Pace::new(yield_flag, cancelled);
    let planned = plan_file(file, segment, &mut pace)?;
    let op = new_op_id()?;
    let row = JournalRow {
        op_id: op.clone(),
        batch_id: begin_batch(run.conn, "trim", Some(&file.title), run.now)?,
        kind: "trim".to_string(),
        root_id: file.root_id,
        rel_path: file.rel_path.clone(),
        rel_key: String::new(),
        temp_name: temp_name(&op, name),
        backup_name: backup_name(&op, name),
        pre_size: file.size,
        pre_mtime: file.mtime,
        phase: String::new(),
        undo_json: None,
        target_undo_id: None,
        created_at: run.now,
    };
    let expires_at = keep_days.map(|days| run.now + days * DAY_SECS);
    let post_duration_ms = match &planned {
        Some(planned) => duration_ms(planned.samples, planned.sample_rate),
        None => segment.end_frame.saturating_sub(segment.start_frame) as i64 * 1000 / OPUS_RATE,
    };
    let draft = |written: &WrittenFile, (post_size, post_mtime)| {
        json(&UndoDraft {
            track_id: Some(file.track_id),
            root_id: Some(file.root_id),
            root_path: file.root.to_string_lossy().into_owned(),
            rel_path: row.rel_path.clone(),
            title: file.title.clone(),
            written_json: Some(json(written)?),
            backup_name: Some(row.backup_name.clone()),
            backup_size: Some(file.size),
            post_size,
            post_mtime,
            expires_at,
            pre_duration_ms: file.duration_ms,
            post_duration_ms: Some(post_duration_ms),
            ..UndoDraft::default()
        })
    };

    let done = match &planned {
        Some(planned) => write_planned(run, file, &row, planned, pace, cancelled, draft),
        None => {
            // The cut is checked by its hash alone: no walker reads Opus, and symphonia has no Opus
            // decoder to count samples.
            let cut = |temp: &Path| {
                cut_segment(&file.source, Format::Opus, segment, temp).map_err(|e| match e {
                    CutError::Io(code) => Halt::Failed(TrimFailure::of_held(code.into())),
                    e => Halt::Failed(TrimFailure::Other(e.to_string())),
                })
            };
            let verify = |temp: &Path| hash_file(temp, &mut pace);
            write_framed(run, file, &row, cancelled, cut, verify, draft)
        }
    };
    if matches!(done, Err(Halt::Failed(_) | Halt::Yielded)) {
        let _ = finish_batch(run.conn, row.batch_id, run.now);
    }
    let undo_id = done?;
    let _ = finish_batch(run.conn, row.batch_id, run.now);
    run.fault.check(Step::Finished)?;

    Ok(Trimmed {
        undo_id,
        backup_name: row.backup_name.clone(),
        expires_at,
        reread: reread_file(run.conn, &file.source, file.root_id, run.now),
    })
}

/// Runs `attempt` again each time it yields, after `retake` has waited out the user command and
/// taken the lock back. A file that yields `MAX_YIELDS` times fails as busy.
pub fn restart_on_yield<T>(
    mut attempt: impl FnMut() -> Result<T, Halt>,
    mut retake: impl FnMut() -> Result<(), Halt>,
) -> Result<T, Halt> {
    let mut yields = 0;
    loop {
        match attempt() {
            Err(Halt::Yielded) if yields + 1 < MAX_YIELDS => {
                yields += 1;
                retake()?;
            }
            done => return done,
        }
    }
}

/// A WAV, FLAC, MP3 or M4A trim planned before its journal row, with the walker that reads its temp and the
/// scan's read of the source it is checked against.
struct Planned {
    layout: Layout,
    plan: WritePlan,
    samples: u64,
    sample_rate: u32,
    walker: &'static dyn Walk,
    read_back: ReadBack,
}

// Plans a WAV, FLAC, MP3 or M4A trim and reads the source's tags as the scan does, before anything is
// written. None for a format the cutter writes.
fn plan_file(file: &TrimFile, segment: &Segment, pace: &mut Pace) -> Result<Option<Planned>, Halt> {
    let format = Format::from_source(&file.source);
    if !matches!(
        format,
        Some(Format::Wav | Format::Flac | Format::Mp3 | Format::M4a)
    ) {
        return Ok(None);
    }
    let mut source = File::open(&file.source)?;
    let range = segment.start_frame..segment.end_frame;
    let planned = match format {
        Some(Format::Flac) => plan_flac(&mut source, range, pace).map(|t| {
            let cut = t.preview;
            let samples = cut.kept.end - cut.kept.start;
            (
                t.layout,
                t.plan,
                cut.kept,
                cut.sample_rate,
                cut.loudness_removed,
                Some(flac_duration_secs(samples, cut.sample_rate)),
                &Flac as &'static dyn Walk,
            )
        }),
        // The scan reads an MP3's duration from its frame count or its bitrate, not its samples.
        Some(Format::Mp3) => plan_mp3(&mut source, range, pace).map(|t| {
            let cut = t.preview;
            (
                t.layout,
                t.plan,
                cut.kept,
                cut.sample_rate,
                cut.loudness_removed,
                t.duration_secs,
                &Mp3 as &'static dyn Walk,
            )
        }),
        // The scan reads an M4A's duration from its media header, which counts every kept sample.
        Some(Format::M4a) => plan_m4a(&mut source, range, pace).map(|t| {
            let cut = t.preview;
            (
                t.layout,
                t.plan,
                cut.kept,
                cut.sample_rate,
                cut.loudness_removed,
                Some(t.duration_secs),
                &Mp4 as &'static dyn Walk,
            )
        }),
        _ => plan_wav(&mut source, range, pace).map(|t| {
            let samples = t.kept.end - t.kept.start;
            (
                t.layout,
                t.plan,
                t.kept,
                t.sample_rate,
                t.loudness_removed,
                Some(samples as f64 / f64::from(t.sample_rate)),
                &Wav as &'static dyn Walk,
            )
        }),
    };
    let (layout, plan, kept, sample_rate, loudness_removed, duration_secs, walker) = planned
        .map_err(|e| match e {
            TrimError::Layout(d) => Halt::Failed(TrimFailure::Layout(d)),
            TrimError::PointInCut(d) => {
                Halt::Failed(TrimFailure::Layout(format!("pointInCut: {d}")))
            }
            TrimError::Paused(why) => why.into(),
            TrimError::Io(e) => e.into(),
        })?;
    drop(source);
    let before = read_tags_detailed(&file.source).0;
    let mut intended = before.clone();
    let samples = kept.end - kept.start;
    intended.duration_secs = duration_secs;
    let mut named = vec![Field::Duration];
    if loudness_removed {
        named.push(Field::ReplayGain);
        intended.rg_track_gain = None;
        intended.rg_track_peak = None;
        intended.rg_album_gain = None;
        intended.rg_album_peak = None;
    }
    Ok(Some(Planned {
        layout,
        plan,
        samples,
        sample_rate,
        walker,
        read_back: ReadBack {
            before,
            named,
            intended,
        },
    }))
}

// Streams the planned trim into the temp and verifies it there, in the journaled frame.
fn write_planned(
    run: &mut WriteRun,
    file: &TrimFile,
    row: &JournalRow,
    planned: &Planned,
    pace: Pace,
    cancelled: &dyn Fn() -> bool,
    draft: impl Fn(&WrittenFile, (i64, i64)) -> Result<String, Halt>,
) -> Result<i64, Halt> {
    let pace = RefCell::new(pace);
    let emitted = RefCell::new(None);
    let (layout, plan) = (&planned.layout, &planned.plan);
    let write = |temp: &Path| {
        let written = emit(&file.source, layout, plan, temp, &mut pace.borrow_mut())?;
        *emitted.borrow_mut() = Some(written);
        Ok(())
    };
    let check = |temp: &Path| {
        let written = emitted.borrow_mut().take().expect("the temp was written");
        let source = Source {
            path: &file.source,
            layout,
            pre_size: file.size,
            pre_mtime: file.mtime,
        };
        let pace = &mut pace.borrow_mut();
        let (read_back, walker) = (&planned.read_back, planned.walker);
        let verified = verify(&source, plan, &written, temp, read_back, walker, pace)?;
        eprintln!("{}", verified.classes.log_line("trim"));
        Ok(WrittenFile {
            blake3: verified.file_blake3.to_hex().to_string(),
            size: verified.size,
        })
    };
    write_framed(run, file, row, cancelled, write, check, draft)
}

fn duration_ms(samples: u64, rate: u32) -> i64 {
    (samples * 1000 / u64::from(rate)) as i64
}

/// The duration the scan reads from a FLAC STREAMINFO: whole milliseconds, rounded down.
pub(crate) fn flac_duration_secs(samples: u64, rate: u32) -> f64 {
    duration_ms(samples, rate) as f64 / 1000.0
}

/// Reads `source` back into the library and returns the track ids that changed. A write stands
/// whether or not this works: a failure is logged and the next scan reads the file.
pub fn reread_file(conn: &Connection, source: &Path, root_id: i64, now: i64) -> Vec<i64> {
    let read = conn.unchecked_transaction().and_then(|tx| {
        let ids = reread_paths(&tx, &[(source.to_path_buf(), root_id)], now)?;
        tx.commit().map(|()| ids)
    });
    read.unwrap_or_else(|e| {
        eprintln!("[file_writes] cannot re-read {}: {e}", source.display());
        Vec::new()
    })
}

#[cfg(test)]
mod fault_tests;
#[cfg(test)]
mod flac_tests;
#[cfg(test)]
mod mp3_tests;
#[cfg(test)]
pub(crate) mod tests;
#[cfg(test)]
mod wav_tests;
