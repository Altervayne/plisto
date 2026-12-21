/*
 * Saving lyrics into a music file's own tags: one unit edit, written in the journaled frame and
 * checked by the verifier like a stamp. The edit goes back into the field the lyrics were read from
 * (a USLT frame with its language and description, a Vorbis LYRICS or UNSYNCEDLYRICS entry, the
 * iTunes lyrics item), or adds a USLT frame, a LYRICS entry or a lyrics item. A SYLT frame is never
 * written. The temp must read back, through the app's own lyrics reader, as the document saved.
 * The undo row records the unit's prior bytes for a unit undo; the original swapped out is swept
 * once the save is recorded, never kept as a backup.
 */

// -- Module Declarations --
pub mod field;
#[cfg(test)]
pub(crate) mod tests;
#[cfg(windows)]
mod undo;

// -- Library Imports --
#[cfg(windows)]
use std::cell::RefCell;
#[cfg(windows)]
use std::fs::File;
#[cfg(windows)]
use std::path::Path;
#[cfg(windows)]
use std::sync::atomic::AtomicBool;

#[cfg(windows)]
use rusqlite::Connection;
#[cfg(windows)]
use serde::{Deserialize, Serialize};

// -- Local Imports --
#[cfg(windows)]
use super::container::emit::emit;
#[cfg(windows)]
use super::container::pace::Pace;
#[cfg(windows)]
use super::frame::WrittenFile;
#[cfg(windows)]
use super::frame::{json, write_framed};
#[cfg(windows)]
use super::lyrics::Saved;
#[cfg(windows)]
use super::names::{backup_name, new_op_id, temp_name};
#[cfg(windows)]
use super::recover::sweep_row;
#[cfg(windows)]
use super::stamp::write::UnitWritten;
#[cfg(windows)]
use super::stamp::write::{halt_of, unit_record};
#[cfg(windows)]
use super::stamp::{plan_edits, PlannedTags};
#[cfg(windows)]
use super::trim::{Halt, TrimFailure, TrimFile, WriteRun};
#[cfg(windows)]
use super::verify::read_back::{Field, ReadBack};
#[cfg(windows)]
use super::verify::{verify, Source};
#[cfg(windows)]
use crate::db::file_writes::{undo_row, JournalRow, SweepEntry, UndoDraft};
#[cfg(windows)]
use crate::lyrics::lrc::parse_str;
#[cfg(windows)]
use crate::lyrics::model::LyricsKind;
#[cfg(windows)]
use crate::lyrics::source::read_embedded;
#[cfg(windows)]
use crate::scan::read_tags_detailed;
#[cfg(windows)]
use crate::scan::retry::reread_paths;
use field::{Fields, LyricsUnit};

#[cfg(windows)]
pub use undo::undo_lyrics_tag;

/// A lyrics tag save's `written_json`: the written file, as a trim records it, the edited unit,
/// the save's random op id, the token of its undo handle, and the lyrics kind the scan read from
/// the tags before the save, which an undo expects back.
#[cfg(windows)]
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct LyricsTagWritten {
    #[serde(flatten)]
    pub file: WrittenFile,
    pub units: Vec<UnitWritten>,
    pub op: String,
    #[serde(default)]
    pub lyrics_before: Option<LyricsKind>,
}

/// The op id a lyrics tag save's `written_json` records, the token its undo handle carries.
#[cfg(windows)]
pub fn written_op(written_json: &str) -> Option<String> {
    serde_json::from_str::<LyricsTagWritten>(written_json)
        .ok()
        .map(|w| w.op)
}

/// Which field of a file a save writes, from the hash of the field the caller read. A hash no field
/// has is `None` in the outer option: the file changed. No hash means a new field, which a file
/// that has a writable field already refuses the same way.
pub fn target<'a>(fields: &'a Fields, hash: Option<&str>) -> Option<Option<&'a LyricsUnit>> {
    match hash {
        Some(hash) => fields.units.iter().find(|u| u.hash == hash).map(Some),
        None => (!fields.units.iter().any(|u| !u.synced)).then_some(None),
    }
}

/// A lyrics tag edit planned against the file it was read from. Nothing is written.
#[cfg(windows)]
pub struct PlannedLyrics {
    planned: PlannedTags,
    text: String,
}

/// Plans writing `text` into `unit` of the file `file`, or into a new field when `unit` is None.
/// Refuses a SYLT frame, and a field or tag the writers cannot edit.
#[cfg(windows)]
pub fn plan_lyrics(
    file: &TrimFile,
    fields: &Fields,
    unit: Option<&LyricsUnit>,
    text: &str,
) -> Result<PlannedLyrics, Halt> {
    if unit.is_some_and(|u| u.synced) {
        return Err(layout("synced lyrics frames are read-only"));
    }
    let edits = field::edits(fields, unit, text).map_err(layout_of)?;
    let (flag, never) = (AtomicBool::new(false), || false);
    let mut pace = Pace::new(&flag, &never);
    let planned = plan_edits(&mut File::open(&file.source)?, &edits, &mut pace).map_err(halt_of)?;
    Ok(PlannedLyrics {
        planned,
        text: text.to_string(),
    })
}

/// Writes the planned lyrics into `file` in place under the batch `batch_id`.
#[cfg(windows)]
pub fn save_lyrics_tag(
    run: &mut WriteRun,
    file: &TrimFile,
    batch_id: i64,
    lyrics: &PlannedLyrics,
) -> Result<Saved, Halt> {
    let planned = &lyrics.planned;
    let name = file.name()?;
    let (priors, units) = unit_record(&mut File::open(&file.source)?, planned)?;
    let before = read_tags_detailed(&file.source).0;
    let lyrics_before = before.lyrics;

    let op = new_op_id()?;
    let row = JournalRow {
        op_id: op.clone(),
        batch_id,
        kind: "lyrics_tag".to_string(),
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
    let draft = |written: &WrittenFile, (post_size, post_mtime)| {
        let written = LyricsTagWritten {
            file: written.clone(),
            units: units.clone(),
            op: op.clone(),
            lyrics_before,
        };
        json(&UndoDraft {
            track_id: Some(file.track_id),
            root_id: Some(file.root_id),
            root_path: file.root.to_string_lossy().into_owned(),
            rel_path: row.rel_path.clone(),
            title: file.title.clone(),
            prior_json: Some(prior_json.clone()),
            written_json: Some(json(&written)?),
            post_size,
            post_mtime,
            // The original lands under the backup name, and goes once the save is recorded.
            sweep: vec![SweepEntry {
                name: row.backup_name.clone(),
                size: file.size,
            }],
            ..UndoDraft::default()
        })
    };

    let never = || false;
    let pace = RefCell::new(Pace::new(run.yield_flag, &never));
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
        // The lyrics kind is proven by the document check below; every other field must hold.
        let mut intended = before.clone();
        intended.lyrics = read_tags_detailed(temp).0.lyrics;
        let expect = ReadBack {
            before: before.clone(),
            named: vec![Field::Lyrics],
            intended,
        };
        let pace = &mut pace.borrow_mut();
        let verified = verify(&source, plan, &written, temp, &expect, planned.walker, pace)?;
        reads_back(temp, &lyrics.text)?;
        eprintln!("{}", verified.classes.log_line("lyrics tag"));
        Ok(WrittenFile {
            blake3: verified.file_blake3.to_hex().to_string(),
            size: verified.size,
        })
    };
    let undo_id = write_framed(run, file, &row, &never, write, check, draft)?;
    sweep(run.conn, file, undo_id, &op);
    Ok(Saved { undo_id, op })
}

/// Reads `file` back into the library and returns the track ids that changed. The write stands
/// either way: a failure is logged and the next scan reads the file.
#[cfg(windows)]
pub fn settle_library(conn: &Connection, file: &TrimFile, now: i64) -> Vec<i64> {
    let settled = conn.unchecked_transaction().and_then(|tx| {
        let ids = reread_paths(&tx, &[(file.source.clone(), file.root_id)], now)?;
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

// The temp's lyrics as the app reads them must hold the saved document.
#[cfg(windows)]
fn reads_back(temp: &Path, text: &str) -> Result<(), Halt> {
    let want = parse_str(text);
    if read_embedded(temp).iter().any(|found| found.doc == want) {
        return Ok(());
    }
    Err(Halt::Failed(TrimFailure::Refused(
        "loss: the lyrics read back differently".to_string(),
    )))
}

// A file the sweep cannot delete now stays listed, and the next sweep retries it.
#[cfg(windows)]
fn sweep(conn: &Connection, file: &TrimFile, undo_id: i64, op: &str) {
    let Ok(dir) = file.dir() else {
        return;
    };
    let swept = undo_row(conn, undo_id)
        .and_then(|saved| saved.map_or(Ok(()), |saved| sweep_row(conn, &saved, dir)));
    if let Err(e) = swept {
        eprintln!("[file_writes] cannot sweep after lyrics tag save {op}: {e}");
    }
}

#[cfg(windows)]
fn layout(detail: &str) -> Halt {
    Halt::Failed(TrimFailure::Layout(detail.to_string()))
}

#[cfg(windows)]
fn layout_of(detail: String) -> Halt {
    Halt::Failed(TrimFailure::Layout(detail))
}
