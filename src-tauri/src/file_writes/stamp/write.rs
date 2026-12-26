/*
 * One stamped file. The planned tag edits are streamed into a temp beside the file in the journaled
 * frame, the verifier checks the temp against the plan and the scan's read of the source, and the
 * swap keeps the original under its backup name as the file's kept backup. The undo row records, for
 * each edited unit, its prior bytes and the hash of the unit written in its place, which a unit undo
 * puts back by, and the whole file's hash, which putting the kept backup back checks. Once swapped,
 * the file is read back into the library and the edits it now holds are cleared, in one transaction.
 */

// -- Library Imports --
use std::cell::RefCell;
use std::fs::File;
use std::io::{Read, Seek, SeekFrom};
use std::path::Path;

use base64::engine::general_purpose::STANDARD as BASE64;
use base64::Engine;
use rusqlite::Connection;
use serde::{Deserialize, Serialize};

// -- Local Imports --
use super::{plan_edits, read_back, PlannedTags, StampEdits, StampValues};
use crate::db::file_writes::{set_cleared_edits, JournalRow, UndoDraft, DAY_SECS};
use crate::db::stamp_diff::clear_stamped_edits;
use crate::dto::StampChange;
use crate::file_writes::container::emit::emit;
use crate::file_writes::container::pace::Pace;
use crate::file_writes::container::riff::tags::{TagsError, WavShape};
use crate::file_writes::container::{EditOp, Layout, UnitKey};
use crate::file_writes::frame::{json, write_framed, WrittenFile};
use crate::file_writes::names::{backup_name, new_op_id, temp_name};
use crate::file_writes::trim::{Halt, TrimFailure, TrimFile, WriteRun};
use crate::file_writes::verify::{verify, Source};
use crate::model::RawTags;
use crate::scan::read_tags_detailed;
use crate::scan::retry::reread_paths;

/// One edited unit as the undo row's `prior_json` lists it: its key, and its bytes before the write
/// in base64, None for a unit the write inserted.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct UnitPrior {
    pub path: String,
    /// The unit's id bytes, in base64.
    pub id: String,
    pub occurrence: u32,
    pub prior: Option<String>,
}

/// One edited unit as `written_json` lists it: the blake3 of the unit written, None for a unit the
/// write removed.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct UnitWritten {
    pub path: String,
    pub id: String,
    pub occurrence: u32,
    pub blake3: Option<String>,
}

/// A stamp's `written_json`: the written file, as a trim records it, its edited units, and the
/// managed fields as the scan read them from the file before the write, which a unit undo expects
/// back. None on a row that predates it.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct StampWritten {
    #[serde(flatten)]
    pub file: WrittenFile,
    pub units: Vec<UnitWritten>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub before: Option<ManagedBefore>,
    /// A WAV's shape before the write, which a unit undo gives back.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub wav: Option<WavShape>,
}

/// The managed fields of a file's tags as the scan read them, as stored.
#[derive(Debug, Clone, Default, PartialEq, Eq, Serialize, Deserialize)]
pub struct ManagedBefore {
    pub title: Option<String>,
    pub artist: Option<String>,
    pub album: Option<String>,
    pub album_artist: Option<String>,
    pub year: Option<String>,
    pub track_no: Option<String>,
    pub disc_no: Option<String>,
    pub genre: Option<String>,
    pub genres: Option<Vec<String>>,
}

impl ManagedBefore {
    pub fn of(raw: &RawTags) -> Self {
        ManagedBefore {
            title: raw.title.clone(),
            artist: raw.artist.clone(),
            album: raw.album.clone(),
            album_artist: raw.album_artist.clone(),
            year: raw.year.clone(),
            track_no: raw.track_no.clone(),
            disc_no: raw.disc_no.clone(),
            genre: raw.genre.clone(),
            genres: raw.genres.clone(),
        }
    }
}

/// A committed stamp of one file.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct Stamped {
    pub undo_id: i64,
    /// The track ids the re-read changed.
    pub reread: Vec<i64>,
}

/// What one stamp writes: the format's unit edits, the fields they change and the library's values.
pub struct StampJob<'a> {
    pub batch_id: i64,
    pub edits: &'a StampEdits,
    pub changes: &'a [StampChange],
    pub values: &'a StampValues,
    /// The kept backup's lifetime from the run's start; None keeps it until discarded.
    pub keep_days: Option<i64>,
}

/// Writes `job` into `file` in place. A user command waiting for the lock makes the write yield
/// before the swap; the source is then untouched.
pub fn stamp_in_place(
    run: &mut WriteRun,
    file: &TrimFile,
    job: &StampJob,
) -> Result<Stamped, Halt> {
    let name = file.name()?;
    let never = || false;
    let mut pace = Pace::new(run.yield_flag, &never);
    let mut reader = File::open(&file.source)?;
    let planned = plan_edits(&mut reader, job.edits, &mut pace).map_err(halt_of)?;
    let (priors, units) = unit_record(&mut reader, &planned)?;
    drop(reader);
    let wav = planned.wav;
    let before = read_tags_detailed(&file.source).0;
    let managed = ManagedBefore::of(&before);
    let expect = read_back(before, job.changes, job.values);

    let op = new_op_id()?;
    let row = JournalRow {
        op_id: op.clone(),
        batch_id: job.batch_id,
        kind: "stamp".to_string(),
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
    let prior_json = json(&priors)?;
    let expires_at = job.keep_days.map(|days| run.now + days * DAY_SECS);
    let draft = |written: &WrittenFile, (post_size, post_mtime)| {
        let written = StampWritten {
            file: written.clone(),
            units: units.clone(),
            before: Some(managed.clone()),
            wav,
        };
        json(&UndoDraft {
            track_id: Some(file.track_id),
            root_id: Some(file.root_id),
            root_path: file.root.to_string_lossy().into_owned(),
            rel_path: row.rel_path.clone(),
            title: file.title.clone(),
            prior_json: Some(prior_json.clone()),
            written_json: Some(json(&written)?),
            backup_name: Some(row.backup_name.clone()),
            backup_size: Some(file.size),
            post_size,
            post_mtime,
            expires_at,
            ..UndoDraft::default()
        })
    };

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
        let verified = verify(&source, plan, &written, temp, &expect, planned.walker, pace)?;
        eprintln!("{}", verified.classes.log_line("stamp"));
        Ok(WrittenFile {
            blake3: verified.file_blake3.to_hex().to_string(),
            size: verified.size,
        })
    };
    let undo_id = write_framed(run, file, &row, &never, write, check, draft)?;
    Ok(Stamped {
        undo_id,
        reread: settle_library(run.conn, file, undo_id, run.now),
    })
}

pub(in crate::file_writes) fn halt_of(e: TagsError) -> Halt {
    match e {
        TagsError::Layout(detail) | TagsError::Change(detail) => {
            Halt::Failed(TrimFailure::Layout(detail))
        }
        TagsError::Paused(why) => why.into(),
        TagsError::Io(e) => e.into(),
    }
}

// The prior bytes of each unit the plan replaces or removes, read from the source, and the hash of
// each unit it writes.
pub(in crate::file_writes) fn unit_record<R: Read + Seek>(
    reader: &mut R,
    planned: &PlannedTags,
) -> Result<(Vec<UnitPrior>, Vec<UnitWritten>), Halt> {
    let mut priors = Vec::new();
    let mut written = Vec::new();
    for edit in &planned.plan.edits {
        let prior = match edit.op {
            EditOp::Insert(_) => None,
            EditOp::Replace(_) | EditOp::Remove => {
                Some(BASE64.encode(unit_bytes(reader, &planned.layout, &edit.key)?))
            }
        };
        let hash = match edit.op {
            EditOp::Replace(hash) | EditOp::Insert(hash) => Some(hash.to_hex().to_string()),
            EditOp::Remove => None,
        };
        let id = BASE64.encode(&edit.key.id);
        priors.push(UnitPrior {
            path: edit.key.path.clone(),
            id: id.clone(),
            occurrence: edit.key.occurrence,
            prior,
        });
        written.push(UnitWritten {
            path: edit.key.path.clone(),
            id,
            occurrence: edit.key.occurrence,
            blake3: hash,
        });
    }
    Ok((priors, written))
}

fn unit_bytes<R: Read + Seek>(
    reader: &mut R,
    layout: &Layout,
    key: &UnitKey,
) -> Result<Vec<u8>, Halt> {
    let unit = layout.units.iter().find(|u| &u.key == key).ok_or_else(|| {
        Halt::Failed(TrimFailure::Other(format!(
            "the plan edits a unit the walk did not find: {}",
            key.path
        )))
    })?;
    let mut bytes = vec![0u8; (unit.range.end - unit.range.start) as usize];
    reader.seek(SeekFrom::Start(unit.range.start))?;
    reader.read_exact(&mut bytes)?;
    Ok(bytes)
}

// Reads the stamped file back into the library, clears the edits it now holds and records them on
// the undo row, in one transaction. The write stands either way: a failure is logged and the next
// scan reads the file.
fn settle_library(conn: &Connection, file: &TrimFile, undo_id: i64, now: i64) -> Vec<i64> {
    let settled = conn.unchecked_transaction().and_then(|tx| {
        let ids = reread_paths(&tx, &[(file.source.clone(), file.root_id)], now)?;
        if let Some(cleared) = clear_stamped_edits(&tx, file.track_id)? {
            let cleared = serde_json::to_string(&cleared)
                .map_err(|e| rusqlite::Error::ToSqlConversionFailure(Box::new(e)))?;
            set_cleared_edits(&tx, undo_id, &cleared)?;
        }
        tx.commit().map(|()| ids)
    });
    settled.unwrap_or_else(|e| {
        eprintln!(
            "[file_writes] cannot re-read {}: {e}",
            file.source.display()
        );
        Vec::new()
    })
}
