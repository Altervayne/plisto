/*
 * The unit undo of one stamped file. The file as it is now is walked, and each unit the stamp edited
 * is found by its key: it goes back to its prior bytes, or is removed when the stamp added it, only
 * while it still hashes to what the stamp wrote; a unit the stamp removed comes back only while
 * nothing took its place. Every other unit is left as it is, so a later edit elsewhere in the tag
 * never blocks the undo. The reverts are planned with the format's own tag writer and written in the
 * journaled frame, checked by the verifier like any write: a field whose units all went back must
 * read as the scan read it before the stamp. A content credential the stamp dropped
 * stays dropped, since the format cannot carry it back as it was.
 */

// -- Library Imports --
use std::cell::RefCell;
use std::fs::File;
use std::path::Path;

use base64::engine::general_purpose::STANDARD as BASE64;
use base64::Engine;

// -- Local Imports --
use super::write::{halt_of, ManagedBefore, StampWritten, UnitPrior, UnitWritten};
use super::{plan_edits, FileValues, StampEdits};
use crate::db::file_writes::{undo_row, JournalRow, SweepEntry, UndoMark, UndoRow};
use crate::db::stamp_diff::{reapply_cleared_edits, ClearedEdits};
use crate::file_writes::container::emit::emit;
use crate::file_writes::container::flac::Flac;
use crate::file_writes::container::id3v2::rebuild::{Change as FrameChange, FrameEdit};
use crate::file_writes::container::id3v2::PATH as ID3_PATH;
use crate::file_writes::container::mp3::tags::TagChanges as Mp3Changes;
use crate::file_writes::container::mp3::{Mp3, PATH as MP3_PATH, V1_ID};
use crate::file_writes::container::mp4::ilst::{ItemChange, ItemEdit};
use crate::file_writes::container::mp4::{Mp4, ILST_PATH};
use crate::file_writes::container::pace::Pace;
use crate::file_writes::container::riff::info::{InfoChange, InfoEdit};
use crate::file_writes::container::riff::tags::TagChanges as WavChanges;
use crate::file_writes::container::riff::{Wav, INFO_PATH};
use crate::file_writes::container::vorbis::{
    Change as CommentChange, CommentEdit, PATH as VORBIS_PATH,
};
use crate::file_writes::container::{Layout, UnitKey};
use crate::file_writes::fault::Step;
use crate::file_writes::frame::{json, write_framed, WrittenFile};
use crate::file_writes::names::{backup_name, new_op_id, temp_name};
use crate::file_writes::recover::sweep_row;
use crate::file_writes::trim::{Halt, TrimFailure, TrimFile, WriteRun};
use crate::file_writes::verify::read_back::{Field, ReadBack};
use crate::file_writes::verify::{verify, Source, Walk, WalkError};
use crate::model::RawTags;
use crate::scan::read_tags_detailed;
use crate::scan::retry::reread_paths;
use crate::splice::Format;

/// How the undo of one file ended.
#[derive(Debug, Clone, PartialEq, Eq)]
pub enum Unstamped {
    /// At least one unit went back; the track ids the re-read changed.
    Reverted(Vec<i64>),
    /// Every unit the stamp wrote has changed since; nothing was written.
    Changed,
}

/// What putting one unit back does to it.
#[derive(Debug, Clone, PartialEq, Eq)]
pub(in crate::file_writes) enum Revert {
    Raw(Vec<u8>),
    Remove,
}

/// Undoes the stamp `undo` recorded on `file`, unit by unit. The stamp's row is marked undone once
/// the file is back, and its kept backup and the stamped file swapped out are swept.
pub fn unstamp(run: &mut WriteRun, file: &TrimFile, undo: &UndoRow) -> Result<Unstamped, Halt> {
    let nothing = || Halt::Failed(TrimFailure::Unavailable("nothing to undo"));
    let priors: Vec<UnitPrior> = undo
        .prior_json
        .as_deref()
        .and_then(|j| serde_json::from_str(j).ok())
        .ok_or_else(nothing)?;
    let written: StampWritten = undo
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
    if reverts.is_empty() {
        return Ok(Unstamped::Changed);
    }
    // The scan reads INFO only in a file with no ID3 tag, so beside one it names no field.
    let tagged = layout.units.iter().any(|u| u.key.path == ID3_PATH);
    let expected = Expected::of(&reverts, &changed, written.before.clone(), tagged);
    let mut edits = edits_of(&file.source, &reverts)?;
    if let StampEdits::Wav(changes) = &mut edits {
        changes.restore = written.wav;
    }
    let planned = plan_edits(&mut File::open(&file.source)?, &edits, &mut pace).map_err(halt_of)?;
    let before = read_tags_detailed(&file.source).0;

    let name = file.name()?;
    let op = new_op_id()?;
    let row = JournalRow {
        op_id: op.clone(),
        batch_id: undo.batch_id,
        kind: "stamp_undo".to_string(),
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
    let mut sweep = vec![SweepEntry {
        name: row.backup_name.clone(),
        size: file.size,
    }];
    // The stamp's kept original is redundant once its units are back.
    if let (Some(kept), Some(size)) = (&undo.backup_name, undo.backup_size) {
        sweep.push(SweepEntry {
            name: kept.clone(),
            size,
        });
    }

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
        let expect = expected.read_back(before.clone(), read_tags_detailed(temp).0);
        let pace = &mut pace.borrow_mut();
        let verified = verify(&source, plan, &written, temp, &expect, planned.walker, pace)?;
        eprintln!("{}", verified.classes.log_line("stamp undo"));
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
    run.fault.check(Step::Finished)?;

    let dir = file.dir()?;
    let swept = undo_row(run.conn, undo_id)
        .and_then(|marked| marked.map_or(Ok(()), |marked| sweep_row(run.conn, &marked, dir)));
    if let Err(e) = swept {
        eprintln!("[file_writes] cannot sweep after undo {}: {e}", undo.id);
    }
    run.fault.check(Step::Swept)?;

    let reverted = FileValues::from_raw(&read_tags_detailed(&file.source).0);
    let reverted = Reverted {
        before: FileValues::from_raw(&before),
        after: reverted,
    };
    Ok(Unstamped::Reverted(settle_library(
        run, file, undo, &reverted,
    )))
}

pub fn walk_halt(e: WalkError) -> Halt {
    match e {
        WalkError::Unparsed(detail) => Halt::Failed(TrimFailure::Layout(detail)),
        WalkError::Paused(why) => why.into(),
        WalkError::Io(e) => e.into(),
    }
}

/// What the undone file must read as. A field whose units all went back reads as the stamp found it;
/// one with a unit left changed is proven by its units alone, so its read is taken as it comes.
struct Expected {
    named: Vec<Field>,
    as_read: Vec<Field>,
    before: Option<ManagedBefore>,
}

impl Expected {
    fn of(
        reverts: &[(UnitKey, Revert)],
        changed: &[UnitKey],
        before: Option<ManagedBefore>,
        tagged: bool,
    ) -> Self {
        // A row that predates the recorded fields has its units as the only proof.
        if before.is_none() {
            return Expected {
                named: STAMP_FIELDS.to_vec(),
                as_read: STAMP_FIELDS.to_vec(),
                before,
            };
        }
        let read = |key: &UnitKey| !(tagged && key.path == INFO_PATH);
        let as_read: Vec<Field> = changed
            .iter()
            .filter(|k| read(k))
            .flat_map(fields_of)
            .copied()
            .collect();
        let mut named = as_read.clone();
        let reverted = reverts.iter().map(|(key, _)| key).filter(|k| read(k));
        named.extend(reverted.flat_map(fields_of));
        named.sort_by_key(|f| STAMP_FIELDS.iter().position(|s| s == f));
        named.dedup();
        Expected {
            named,
            as_read,
            before,
        }
    }

    /// The read-back of a temp the scan reads as `temp`, against `source`, the read of the file
    /// before the undo.
    fn read_back(&self, source: RawTags, temp: RawTags) -> ReadBack {
        let mut intended = temp;
        if let Some(b) = &self.before {
            for field in self.named.iter().filter(|f| !self.as_read.contains(f)) {
                match field {
                    Field::Title => intended.title = b.title.clone(),
                    Field::Artist => intended.artist = b.artist.clone(),
                    Field::Album => intended.album = b.album.clone(),
                    Field::AlbumArtist => intended.album_artist = b.album_artist.clone(),
                    Field::Year => intended.year = b.year.clone(),
                    Field::TrackNo => intended.track_no = b.track_no.clone(),
                    Field::DiscNo => intended.disc_no = b.disc_no.clone(),
                    Field::Genres => {
                        intended.genre = b.genre.clone();
                        intended.genres = b.genres.clone();
                    }
                    _ => {}
                }
            }
        }
        ReadBack {
            before: source,
            named: self.named.clone(),
            intended,
        }
    }
}

// The managed fields a stamped unit holds, by its container and stored id.
fn fields_of(key: &UnitKey) -> &'static [Field] {
    use Field::*;
    let id = key.id.as_slice();
    match key.path.as_str() {
        ID3_PATH => match id {
            b"TIT2" => &[Title],
            b"TPE1" => &[Artist],
            b"TALB" => &[Album],
            b"TPE2" | b"TXXX" => &[AlbumArtist],
            b"TDRC" | b"TYER" => &[Year],
            b"TRCK" => &[TrackNo],
            b"TPOS" => &[DiscNo],
            b"TCON" => &[Genres],
            _ => &[],
        },
        VORBIS_PATH => match id.to_ascii_uppercase().as_slice() {
            b"TITLE" => &[Title],
            b"ARTIST" => &[Artist],
            b"ALBUM" => &[Album],
            b"ALBUMARTIST" | b"ALBUM ARTIST" => &[AlbumArtist],
            b"DATE" | b"YEAR" => &[Year],
            b"TRACKNUMBER" => &[TrackNo],
            b"DISCNUMBER" => &[DiscNo],
            b"GENRE" => &[Genres],
            _ => &[],
        },
        ILST_PATH => match id {
            b"\xA9nam" => &[Title],
            b"\xA9ART" => &[Artist],
            b"\xA9alb" => &[Album],
            b"aART" => &[AlbumArtist],
            b"\xA9day" => &[Year],
            b"trkn" => &[TrackNo],
            b"disk" => &[DiscNo],
            b"\xA9gen" | b"gnre" => &[Genres],
            _ => &[],
        },
        INFO_PATH => match id {
            b"INAM" => &[Title],
            b"IART" => &[Artist],
            b"IPRD" => &[Album],
            b"ICRD" => &[Year],
            b"IPRT" | b"ITRK" => &[TrackNo],
            b"IGNR" => &[Genres],
            _ => &[],
        },
        MP3_PATH if id == V1_ID => &[Title, Artist, Album, Year, TrackNo, Genres],
        _ => &[],
    }
}

const STAMP_FIELDS: [Field; 8] = [
    Field::Title,
    Field::Artist,
    Field::Album,
    Field::AlbumArtist,
    Field::Year,
    Field::TrackNo,
    Field::DiscNo,
    Field::Genres,
];

pub(in crate::file_writes) fn walker_of(source: &Path) -> Result<&'static dyn Walk, Halt> {
    Ok(match Format::from_source(source) {
        Some(Format::Wav) => &Wav,
        Some(Format::Flac) => &Flac,
        Some(Format::Mp3) => &Mp3,
        Some(Format::M4a) => &Mp4,
        _ => {
            return Err(Halt::Failed(TrimFailure::Unavailable(
                "not a format with tag writes",
            )))
        }
    })
}

// The units that can go back, each with what putting it back does, and the keys of those changed
// since. A unit the stamp replaced or added must still hash to what it wrote; one it removed must
// still be absent.
pub(in crate::file_writes) fn reverts(
    layout: &Layout,
    priors: &[UnitPrior],
    written: &[UnitWritten],
) -> (Vec<(UnitKey, Revert)>, Vec<UnitKey>) {
    let mut out = Vec::new();
    let mut changed = Vec::new();
    for prior in priors {
        let Ok(id) = BASE64.decode(&prior.id) else {
            continue;
        };
        let wrote = written
            .iter()
            .find(|w| w.path == prior.path && w.id == prior.id && w.occurrence == prior.occurrence);
        let Some(wrote) = wrote else {
            continue;
        };
        let bytes = match prior.prior.as_deref().map(|b| BASE64.decode(b)) {
            Some(Ok(bytes)) => Some(bytes),
            Some(Err(_)) => continue,
            None => None,
        };
        let key = UnitKey {
            path: prior.path.clone(),
            id,
            occurrence: prior.occurrence,
        };
        if !restorable(&key, bytes.is_some() && wrote.blake3.is_none()) {
            continue;
        }
        let now = layout.units.iter().find(|u| u.key == key);
        let revert = match (&wrote.blake3, now, bytes) {
            (Some(hash), Some(unit), bytes) if unit.blake3.to_hex().as_str() == hash => match bytes
            {
                Some(bytes) => Revert::Raw(bytes),
                None => Revert::Remove,
            },
            (None, None, Some(bytes)) => Revert::Raw(bytes),
            _ => {
                changed.push(key);
                continue;
            }
        };
        out.push((key, revert));
    }
    (out, changed)
}

// Whether the tag writers can put `key` back. Only units inside a tag go back; of those, a GEOB frame
// the stamp removed is a content credential, which stays dropped.
fn restorable(key: &UnitKey, removed: bool) -> bool {
    match key.path.as_str() {
        ID3_PATH => key.id.len() == 4 && !(removed && key.id == b"GEOB"),
        INFO_PATH | ILST_PATH => key.id.len() == 4,
        VORBIS_PATH => true,
        MP3_PATH => key.id == V1_ID,
        _ => false,
    }
}

// The reverts in the shape the file's tag writer takes.
pub(in crate::file_writes) fn edits_of(
    source: &Path,
    reverts: &[(UnitKey, Revert)],
) -> Result<StampEdits, Halt> {
    let four = |key: &UnitKey| -> [u8; 4] { key.id.as_slice().try_into().expect("a four-byte id") };
    let mut id3 = Vec::new();
    let mut info = Vec::new();
    let mut comments = Vec::new();
    let mut items = Vec::new();
    let mut v1_raw = None;
    for (key, revert) in reverts {
        match key.path.as_str() {
            ID3_PATH => id3.push(FrameChange {
                id: four(key),
                occurrence: key.occurrence,
                edit: match revert {
                    Revert::Raw(bytes) => FrameEdit::Raw(bytes.clone()),
                    Revert::Remove => FrameEdit::Remove,
                },
            }),
            INFO_PATH => info.push(InfoChange {
                id: four(key),
                occurrence: key.occurrence,
                edit: match revert {
                    Revert::Raw(bytes) => InfoEdit::Raw(bytes.clone()),
                    Revert::Remove => InfoEdit::Remove,
                },
            }),
            VORBIS_PATH => comments.push(CommentChange {
                key: key.id.clone(),
                occurrence: key.occurrence,
                edit: match revert {
                    Revert::Raw(bytes) => CommentEdit::Raw(bytes.clone()),
                    Revert::Remove => CommentEdit::Remove,
                },
            }),
            ILST_PATH => items.push(ItemChange {
                id: four(key),
                occurrence: key.occurrence,
                edit: match revert {
                    Revert::Raw(bytes) => ItemEdit::Raw(bytes.clone()),
                    Revert::Remove => ItemEdit::Remove,
                },
            }),
            _ => {
                if let Revert::Raw(bytes) = revert {
                    v1_raw = bytes.as_slice().try_into().ok();
                }
            }
        }
    }
    Ok(match Format::from_source(source) {
        Some(Format::Wav) => StampEdits::Wav(WavChanges {
            info,
            id3,
            restore: None,
        }),
        Some(Format::Flac) => StampEdits::Flac(comments),
        Some(Format::Mp3) => StampEdits::Mp3(Mp3Changes {
            id3,
            v1: Vec::new(),
            v1_raw,
        }),
        Some(Format::M4a) => StampEdits::M4a(items),
        _ => {
            return Err(Halt::Failed(TrimFailure::Unavailable(
                "not a format with tag writes",
            )))
        }
    })
}

/// A file's values as the scan reads them before and after its undo.
struct Reverted {
    before: FileValues,
    after: FileValues,
}

impl Reverted {
    /// The cleared edits of the fields the undo changed in the file; the others stay cleared.
    fn of(&self, cleared: ClearedEdits) -> ClearedEdits {
        let (b, a) = (&self.before, &self.after);
        ClearedEdits {
            title: cleared.title.filter(|_| b.title != a.title),
            artist: cleared.artist.filter(|_| b.artist != a.artist),
            album: cleared.album.filter(|_| b.album != a.album),
            album_artist: cleared
                .album_artist
                .filter(|_| b.album_artist != a.album_artist),
            year: cleared.year.filter(|_| b.year != a.year),
            disc_no: cleared.disc_no.filter(|_| b.disc != a.disc),
        }
    }
}

// Reads the file back into the library and puts back the edits the stamp cleared on the fields the
// undo reverted, in one transaction. The undo stands either way: a failure is logged and the next
// scan reads the file.
fn settle_library(
    run: &WriteRun,
    file: &TrimFile,
    undo: &UndoRow,
    reverted: &Reverted,
) -> Vec<i64> {
    let cleared: Option<ClearedEdits> = undo
        .cleared_edits_json
        .as_deref()
        .and_then(|j| serde_json::from_str(j).ok())
        .map(|cleared| reverted.of(cleared));
    let settled = run.conn.unchecked_transaction().and_then(|tx| {
        let mut ids = reread_paths(&tx, &[(file.source.clone(), file.root_id)], run.now)?;
        if let Some(cleared) = &cleared {
            if reapply_cleared_edits(&tx, file.track_id, cleared)? && !ids.contains(&file.track_id)
            {
                ids.push(file.track_id);
            }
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
