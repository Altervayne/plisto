/*
 * The IPC command surface for saving a library track's `.lrc` lyrics file, shifting its offset and undoing a save.
 * Each command runs on a blocking thread under the file-write guard and the scan lock, checks its
 * refusals with the lock held, then hands the file to `file_writes::lyrics` on a connection of its
 * own. A save is a compare-and-set: the caller names the bytes it expects to replace by their hash,
 * and any other file there, one that appeared included, is refused with `changed`. A refusal or
 * failure rejects with the string `TrimFailure` displays, or `off` while the Lyrics files switch
 * is off, which the editor turns into "Allow and save"; a held lock passes its own busy string
 * through. After a write the track's cached lyrics are dropped, its sidecar columns are read again
 * and its id goes out on `library:delta`.
 */

// -- Library Imports --
use std::fs::File;
use std::io;
use std::path::Path;

use rusqlite::{params, Connection, OptionalExtension};
use tauri::{AppHandle, Emitter, Manager};

// -- Local Imports --
use super::file_writes::{write_guard, WriteRefusal};
use super::trim_replace::{index, library_track, locate, LibraryTrack};
use crate::db;
use crate::db::file_writes::{parse_undo_handle, undo_handle, undo_row, UndoRow};
use crate::dto::{LibraryDelta, LyricsSaveResult};
use crate::file_writes::attrs::is_read_only;
use crate::file_writes::fault::Fault;
use crate::file_writes::lyrics::{holds_written, save_lyrics, undo_lyrics, written_op, LyricsFile};
use crate::file_writes::trim::{open_write_conn, TrimFailure, TrimFile, WriteRun};
use crate::lyrics::cache::LyricsCache;
use crate::lyrics::encoding::{read_capped, LyricsError, MAX_LYRICS_BYTES};
use crate::lyrics::model::{LyricsDoc, LyricsKind};
use crate::lyrics::offset::shift;
use crate::lyrics::serialize::{serialize, Serialized};
use crate::lyrics::source::sidecar_path;
use crate::lyrics::{content_hash, parse_bytes};
use crate::scan::{file_stats_checked, sidecar_lyrics};
use crate::scan_lock::{acquire_scan_lock, Holder, WRITE_BUSY};
use crate::state::AppState;

/// The refusal while the Lyrics files switch is off.
pub const LYRICS_OFF: &str = "off";

/// Saves `doc` as the `.lrc` file beside the library track `track_id`, replacing the one there or
/// creating it, and returns the handle of the undo it can take. `expected_hash` is the view's
/// `sidecar_hash`, None when there was no lyrics file: a file whose bytes hash otherwise, or one
/// that appeared or went away, is refused with `changed`.
#[tauri::command]
pub async fn lyrics_save(
    track_id: i64,
    doc: LyricsDoc,
    expected_hash: Option<String>,
    app: AppHandle,
) -> Result<LyricsSaveResult, String> {
    let worker = app.clone();
    let (result, changed) = tauri::async_runtime::spawn_blocking(move || {
        let state = worker.state::<AppState>();
        let mut changed = Vec::new();
        let result = save_track(
            &state,
            &worker.state::<LyricsCache>(),
            track_id,
            &doc,
            expected_hash.as_deref(),
            Fault::NONE,
            &mut changed,
        );
        (result, changed)
    })
    .await
    .map_err(|_| "lyrics task failed to run".to_string())?;
    announce(&app, changed);
    result
}

/// Moves every line of the track's synced lyrics file by `ms` (positive is later) through its offset
/// line, saved as any other lyrics save and undone with `lyrics_undo`. `expected_hash` is the file
/// the caller read, as for `lyrics_save`; a file that is gone, changed or not synced is refused.
#[tauri::command]
pub async fn lyrics_shift(
    track_id: i64,
    ms: i64,
    expected_hash: String,
    app: AppHandle,
) -> Result<LyricsSaveResult, String> {
    let worker = app.clone();
    let (result, changed) = tauri::async_runtime::spawn_blocking(move || {
        let state = worker.state::<AppState>();
        let mut changed = Vec::new();
        let result = shift_track(
            &state,
            &worker.state::<LyricsCache>(),
            track_id,
            ms,
            &expected_hash,
            Fault::NONE,
            &mut changed,
        );
        (result, changed)
    })
    .await
    .map_err(|_| "lyrics task failed to run".to_string())?;
    announce(&app, changed);
    result
}

/// Puts back what the save behind the handle `undo` replaced, or removes the file it created, while
/// the file still holds exactly what the save wrote; refused with `changed` otherwise.
#[tauri::command]
pub async fn lyrics_undo(undo: String, app: AppHandle) -> Result<(), String> {
    let worker = app.clone();
    let (result, changed) = tauri::async_runtime::spawn_blocking(move || {
        let state = worker.state::<AppState>();
        let mut changed = Vec::new();
        let cache = worker.state::<LyricsCache>();
        let result = undo_track(&state, &cache, &undo, Fault::NONE, &mut changed);
        (result, changed)
    })
    .await
    .map_err(|_| "lyrics task failed to run".to_string())?;
    announce(&app, changed);
    result
}

fn announce(app: &AppHandle, ids: Vec<i64>) {
    if !ids.is_empty() {
        let _ = app.emit("library:delta", &LibraryDelta::Ids { ids });
    }
}

/// The save behind `lyrics_save`. The track id goes to `changed` once its row is read again.
fn save_track(
    state: &AppState,
    cache: &LyricsCache,
    track_id: i64,
    doc: &LyricsDoc,
    expected: Option<&str>,
    fault: Fault,
    changed: &mut Vec<i64>,
) -> Result<LyricsSaveResult, String> {
    write_sidecar(state, cache, track_id, expected, fault, changed, |_| {
        Ok(serialize(doc))
    })
}

/// The shift behind `lyrics_shift`: the lyrics file as it is on disk, which must hash to `expected`
/// and hold synced lines, saved again with its offset moved by `ms`.
fn shift_track(
    state: &AppState,
    cache: &LyricsCache,
    track_id: i64,
    ms: i64,
    expected: &str,
    fault: Fault,
    changed: &mut Vec<i64>,
) -> Result<LyricsSaveResult, String> {
    write_sidecar(
        state,
        cache,
        track_id,
        Some(expected),
        fault,
        changed,
        |side| {
            let bytes = side.prior.as_deref().ok_or(TrimFailure::Changed)?;
            let mut doc = parse_bytes(bytes, None).map_err(lyrics_failure)?;
            if !matches!(doc.kind, LyricsKind::Synced | LyricsKind::Words) {
                return Err(TrimFailure::Unavailable("the lyrics are not synced"));
            }
            shift(&mut doc, ms);
            Ok(serialize(&doc))
        },
    )
}

// The write both saves share: the refusals under the locks, the compare-and-set against `expected`,
// then the engine. `render` turns the file as it is on disk into the bytes to write.
fn write_sidecar(
    state: &AppState,
    cache: &LyricsCache,
    track_id: i64,
    expected: Option<&str>,
    fault: Fault,
    changed: &mut Vec<i64>,
    render: impl FnOnce(&LyricsFile) -> Result<Serialized, TrimFailure>,
) -> Result<LyricsSaveResult, String> {
    // A negative id is a file opened from outside the library, whose folder Plisto never writes.
    if track_id < 0 {
        return Err(TrimFailure::Unavailable("not a library track").to_string());
    }
    let _run = write_guard(state, "lyrics").map_err(refusal)?;
    let _lock = acquire_scan_lock(state, Holder::FileWrite)?;
    let track = {
        let conn = index(state)?;
        track_row(&conn, track_id).map_err(|why| why.to_string())?
    };
    let audio = locate(&track).map_err(|why| why.to_string())?;
    let side = lyrics_file(&audio).map_err(|why| why.to_string())?;
    check_expected(&side, expected).map_err(|why| why.to_string())?;
    let out = render(&side).map_err(|why| why.to_string())?;
    if out.bytes.len() > MAX_LYRICS_BYTES {
        return Err(TrimFailure::Unavailable("the lyrics are larger than 1 MiB").to_string());
    }
    let conn = open_write_conn(&state.db_path).map_err(|e| TrimFailure::of_db(&e).to_string())?;
    let mut run = WriteRun::new(&conn, fault, super::now_unix());
    let done = save_lyrics(&mut run, &side, &out.bytes);
    state.note_write_recovery(std::mem::take(&mut run.left));
    let saved = done.map_err(|halt| halt.to_string())?;
    cache.forget(track_id);
    changed.extend(index_sidecar(state, track_id, &audio.source));
    Ok(LyricsSaveResult {
        undo_handle: undo_handle(saved.undo_id, &saved.op),
        reencoded: out.reencoded,
    })
}

/// The undo behind `lyrics_undo`.
fn undo_track(
    state: &AppState,
    cache: &LyricsCache,
    handle: &str,
    fault: Fault,
    changed: &mut Vec<i64>,
) -> Result<(), String> {
    let _run = write_guard(state, "lyrics").map_err(refusal)?;
    let _lock = acquire_scan_lock(state, Holder::FileWrite)?;
    let (undo, track) = {
        let conn = index(state)?;
        undo_target(&conn, handle).map_err(|why| why.to_string())?
    };
    let audio = locate(&track).map_err(|why| why.to_string())?;
    let file = check_undo(&audio, &undo).map_err(|why| why.to_string())?;
    let conn = open_write_conn(&state.db_path).map_err(|e| TrimFailure::of_db(&e).to_string())?;
    let mut run = WriteRun::new(&conn, fault, super::now_unix());
    let done = undo_lyrics(&mut run, &file, &undo);
    state.note_write_recovery(std::mem::take(&mut run.left));
    done.map_err(|halt| halt.to_string())?;
    cache.forget(audio.track_id);
    changed.extend(index_sidecar(state, audio.track_id, &audio.source));
    Ok(())
}

fn refusal(why: WriteRefusal) -> String {
    match why {
        WriteRefusal::Off => LYRICS_OFF.to_string(),
        WriteRefusal::Running => WRITE_BUSY.to_string(),
        WriteRefusal::ExportRunning => TrimFailure::Busy("an export is running").to_string(),
    }
}

fn track_row(conn: &Connection, track_id: i64) -> Result<LibraryTrack, TrimFailure> {
    library_track(conn, track_id)?.ok_or(TrimFailure::Unavailable("not a library track"))
}

// The lyrics file beside `audio` as it is on disk now, with its bytes, refused while it is
// read-only: Plisto never clears the flag.
fn lyrics_file(audio: &TrimFile) -> Result<LyricsFile, TrimFailure> {
    let source = sidecar_path(&audio.source);
    let rel_path = Path::new(&audio.rel_path)
        .with_extension("lrc")
        .to_str()
        .map(str::to_string)
        .ok_or(TrimFailure::Unavailable("the file has no name"))?;
    let (size, mtime, prior) = match file_stats_checked(&source) {
        Ok((size, mtime)) => {
            if is_read_only(&source).map_err(|e| TrimFailure::of_io(&e))? {
                return Err(TrimFailure::Denied);
            }
            let bytes = File::open(&source)
                .map_err(|e| TrimFailure::of_io(&e))
                .and_then(|f| read_capped(f).map_err(lyrics_failure))?;
            if bytes.len() as i64 != size {
                return Err(TrimFailure::Changed);
            }
            (size, mtime, Some(bytes))
        }
        Err(e) if e.kind() == io::ErrorKind::NotFound => (0, 0, None),
        Err(e) => return Err(TrimFailure::of_io(&e)),
    };
    Ok(LyricsFile {
        file: TrimFile {
            source,
            rel_path,
            size,
            mtime,
            duration_ms: None,
            ..audio.clone()
        },
        prior,
    })
}

// The file on disk against the one the caller read: both absent, or the same bytes.
fn check_expected(side: &LyricsFile, expected: Option<&str>) -> Result<(), TrimFailure> {
    let same = match (&side.prior, expected) {
        (None, None) => true,
        (Some(prior), Some(hash)) => content_hash(prior) == hash,
        _ => false,
    };
    if !same {
        return Err(TrimFailure::Changed);
    }
    Ok(())
}

fn lyrics_failure(e: LyricsError) -> TrimFailure {
    match e {
        LyricsError::TooLarge => TrimFailure::Unavailable("the lyrics file is larger than 1 MiB"),
        LyricsError::Io(kind) => TrimFailure::of_io(&io::Error::from(kind)),
        e => TrimFailure::Other(e.to_string()),
    }
}

// The undo's refusals from the index: no lyrics save left to undo under that handle, or no library
// track.
fn undo_target(conn: &Connection, handle: &str) -> Result<(UndoRow, LibraryTrack), TrimFailure> {
    let gone = TrimFailure::Unavailable("no lyrics save to undo");
    let (id, token) = parse_undo_handle(handle).ok_or(gone.clone())?;
    let undo = undo_row(conn, id)
        .map_err(|e| TrimFailure::of_db(&e))?
        .filter(|u| u.kind == "lyrics" && u.undone_at.is_none())
        .filter(|u| u.written_json.as_deref().and_then(written_op).as_deref() == Some(token))
        .ok_or(gone)?;
    let track = match undo.track_id {
        Some(id) => library_track(conn, id)?,
        None => None,
    }
    .ok_or(TrimFailure::Unavailable("not a library track"))?;
    Ok((undo, track))
}

// The undo's refusals from the disk: the lyrics file is gone or no longer holds what the save
// wrote, or it is read-only.
fn check_undo(audio: &TrimFile, undo: &UndoRow) -> Result<TrimFile, TrimFailure> {
    let side = lyrics_file(audio).map_err(|why| match why {
        TrimFailure::Unavailable(_) => TrimFailure::Changed,
        why => why,
    })?;
    let written = undo.written_json.as_deref().unwrap_or_default();
    if side.prior.is_none() || !holds_written(&side.file.source, written) {
        return Err(TrimFailure::Changed);
    }
    Ok(side.file)
}

// Reads the track's lyrics file into its sidecar columns and returns the id when the row was
// updated. A write stands whether or not this works: a failure is logged and the next scan reads
// it.
fn index_sidecar(state: &AppState, track_id: i64, audio: &Path) -> Option<i64> {
    let side = sidecar_lyrics(audio, file_stats_checked(&sidecar_path(audio)).ok());
    let conn = index(state).ok()?;
    let updated = conn
        .query_row(
            "SELECT source_path FROM tracks WHERE id = ?1",
            params![track_id],
            |r| r.get::<_, String>(0),
        )
        .optional()
        .and_then(|key| match key {
            Some(key) => db::set_track_sidecar(&conn, &key, side.as_ref()),
            None => Ok(None),
        });
    updated.unwrap_or_else(|e| {
        eprintln!("[lyrics] cannot index the lyrics file of {track_id}: {e}");
        None
    })
}

#[cfg(test)]
mod tests;
