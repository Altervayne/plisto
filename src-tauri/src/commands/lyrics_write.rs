/*
 * The IPC command surface for saving a library track's lyrics, to its `.lrc` file, into its music
 * file's tags or both, shifting the `.lrc` offset and undoing a save. Each command runs on a
 * blocking thread under the file-write guard and the scan lock, checks its refusals with the lock
 * held, then hands the files to `file_writes::lyrics` and `file_writes::lyrics_tag` on a connection
 * of its own. A save is a compare-and-set: the caller names the `.lrc` and the tag field it expects
 * to replace by their hashes, and any other file or field there, one that appeared included, is
 * refused with `changed`. An existing `.lrc` is saved to, lyrics read from a tag field go back to
 * it, and new lyrics go where the `lyricsTarget` setting says. Saving both is one batch: both
 * hashes are checked before either write, and a failed tag write puts the `.lrc` back. A refusal or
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
use crate::db::file_writes::{
    begin_batch, finish_batch, parse_undo_handle, undo_handle, undo_row, undo_rows, UndoRow,
};
use crate::dto::{LibraryDelta, LyricsSaveExpect, LyricsSaveResult, LyricsWritten};
use crate::file_writes::attrs::is_read_only;
use crate::file_writes::fault::Fault;
use crate::file_writes::formats::{writable, WriteKind};
use crate::file_writes::lyrics::{
    holds_written, save_lyrics, save_lyrics_in, undo_lyrics, written_op, LyricsFile, Saved,
};
use crate::file_writes::lyrics_tag::field::{read_fields, Fields, LyricsUnit};
use crate::file_writes::lyrics_tag::{
    plan_lyrics, save_lyrics_tag, settle_library, target, undo_lyrics_tag, PlannedLyrics,
};
use crate::file_writes::stamp::undo::walk_halt;
use crate::file_writes::trim::{open_write_conn, Halt, TrimFailure, TrimFile, WriteRun};
use crate::lyrics::cache::LyricsCache;
use crate::lyrics::encoding::{read_capped, LyricsError, MAX_LYRICS_BYTES};
use crate::lyrics::lrc::parse_str;
use crate::lyrics::model::{LyricsDoc, LyricsKind};
use crate::lyrics::offset::shift;
use crate::lyrics::serialize::{serialize, Serialized};
use crate::lyrics::source::sidecar_path;
use crate::lyrics::{content_hash, parse_bytes};
use crate::scan::{file_stats_checked, sidecar_lyrics};
use crate::scan_lock::{acquire_scan_lock, Holder, WRITE_BUSY};
use crate::splice::Format;
use crate::state::AppState;

/// The refusal while the Lyrics files switch is off.
pub const LYRICS_OFF: &str = "off";

/// The refusal of a save into the tags of a file whose format cannot hold lyrics.
pub const LYRICS_FORMAT: &str = "format";

/// The setting naming where new lyrics go: `sidecar` (the default), `tags` or `both`.
pub const SETTING_LYRICS_TARGET: &str = "lyricsTarget";

/// Where new lyrics go.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum LyricsTarget {
    Sidecar,
    Tags,
    Both,
}

impl LyricsTarget {
    /// The setting's value; anything else reads as the default.
    pub fn parse(value: Option<&str>) -> Self {
        match value {
            Some("tags") => LyricsTarget::Tags,
            Some("both") => LyricsTarget::Both,
            _ => LyricsTarget::Sidecar,
        }
    }
}

/// Where one save lands.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum Route {
    Sidecar,
    Tags,
    Both,
}

/// Where a save lands: an existing `.lrc` keeps the save, so a tag-only save is never hidden behind
/// the `.lrc` that wins on read; lyrics read from a tag field go back to it; anything else goes to
/// `target`. `can_hold` is whether the file's format holds lyrics in its tags. None when the save
/// goes only to tags that cannot hold it; "both" there saves the `.lrc` alone.
pub fn route(
    target: LyricsTarget,
    has_sidecar: bool,
    from_field: bool,
    can_hold: bool,
) -> Option<Route> {
    if !has_sidecar && from_field && can_hold {
        return Some(Route::Tags);
    }
    match target {
        LyricsTarget::Sidecar => Some(Route::Sidecar),
        LyricsTarget::Tags if has_sidecar => Some(Route::Sidecar),
        LyricsTarget::Tags => can_hold.then_some(Route::Tags),
        LyricsTarget::Both if can_hold => Some(Route::Both),
        LyricsTarget::Both => Some(Route::Sidecar),
    }
}

/// Saves `doc` for the library track `track_id`: to the `.lrc` beside it, replacing the one there
/// or creating it, into the music file's tags, or both, by `route`; returns the handle of the undo
/// it can take and where it landed. `expect` holds the view's `sidecar_hash` and `tag_hash`, each
/// None when there was none: a file or field that hashes otherwise, or one that appeared or went
/// away, is refused with `changed`.
#[tauri::command]
pub async fn lyrics_save(
    track_id: i64,
    doc: LyricsDoc,
    expect: LyricsSaveExpect,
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
            &expect,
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
    expect: &LyricsSaveExpect,
    fault: Fault,
    changed: &mut Vec<i64>,
) -> Result<LyricsSaveResult, String> {
    // A negative id is a file opened from outside the library, whose folder Plisto never writes.
    if track_id < 0 {
        return Err(TrimFailure::Unavailable("not a library track").to_string());
    }
    let _run = write_guard(state, "lyrics").map_err(refusal)?;
    let _lock = acquire_scan_lock(state, Holder::FileWrite)?;
    let (track, target) = {
        let conn = index(state)?;
        let track = track_row(&conn, track_id).map_err(|why| why.to_string())?;
        let target = db::get_setting(&conn, SETTING_LYRICS_TARGET).ok().flatten();
        (track, LyricsTarget::parse(target.as_deref()))
    };
    let audio = locate(&track).map_err(|why| why.to_string())?;
    let side = lyrics_file(&audio).map_err(|why| why.to_string())?;
    check_expected(&side, expect.sidecar_hash.as_deref()).map_err(|why| why.to_string())?;
    let out = serialize(doc);
    if out.bytes.len() > MAX_LYRICS_BYTES {
        return Err(TrimFailure::Unavailable("the lyrics are larger than 1 MiB").to_string());
    }

    let can_hold =
        Format::from_source(&audio.source).is_some_and(|f| writable(WriteKind::Lyrics, f));
    let tags = match can_hold {
        true => tag_side(&audio, expect.tag_hash.as_deref()).map(Some),
        false => Ok(None),
    };
    let from_field = side.prior.is_none()
        && match &tags {
            Ok(Some(tags)) => tags.unit.as_ref().is_some_and(holds_lyrics),
            Ok(None) => false,
            // A tag field the caller read and that is gone or changed refuses below.
            Err(_) => expect.tag_hash.is_some(),
        };
    let route = route(target, side.prior.is_some(), from_field, can_hold)
        .ok_or_else(|| LYRICS_FORMAT.to_string())?;
    // Both refusals are known before either file is written.
    let planned = match route {
        Route::Sidecar => None,
        Route::Tags | Route::Both => {
            let tags = tags?.ok_or_else(|| LYRICS_FORMAT.to_string())?;
            let text = lyrics_text(&out.bytes);
            let planned = plan_lyrics(&audio, &tags.fields, tags.unit.as_ref(), &text);
            Some(planned.map_err(|halt| halt.to_string())?)
        }
    };

    let conn = open_write_conn(&state.db_path).map_err(|e| TrimFailure::of_db(&e).to_string())?;
    let mut run = WriteRun::new(&conn, fault, super::now_unix());
    let with_sidecar = route != Route::Tags;
    let done = write_both(
        &mut run,
        &audio,
        &side,
        &out.bytes,
        with_sidecar,
        planned.as_ref(),
    );
    state.note_write_recovery(std::mem::take(&mut run.left));
    let (saved, wrote) = done.map_err(|halt| halt.to_string())?;
    cache.forget(track_id);
    if wrote.contains(&LyricsWritten::Sidecar) {
        changed.extend(index_sidecar(state, track_id, &audio.source));
    }
    if wrote.contains(&LyricsWritten::Tags) {
        for id in settle_library(&conn, &audio, run.now) {
            if !changed.contains(&id) {
                changed.push(id);
            }
        }
    }
    Ok(LyricsSaveResult {
        undo_handle: undo_handle(saved.undo_id, &saved.op),
        reencoded: out.reencoded,
        wrote,
    })
}

/// A music file's lyrics fields and the one a save into its tags writes, None for a new field.
struct TagSide {
    fields: Fields,
    unit: Option<LyricsUnit>,
}

// The field the caller read, by its hash: one no field has any more is `changed`.
fn tag_side(audio: &TrimFile, hash: Option<&str>) -> Result<TagSide, String> {
    let fields = read_fields(&audio.source)
        .map_err(|e| walk_halt(e).to_string())?
        .ok_or_else(|| LYRICS_FORMAT.to_string())?;
    let unit = target(&fields, hash)
        .ok_or_else(|| TrimFailure::Changed.to_string())?
        .cloned();
    Ok(TagSide { fields, unit })
}

// Whether a tag field holds lyrics a save goes back to; a SYLT frame never takes one.
fn holds_lyrics(unit: &LyricsUnit) -> bool {
    !unit.synced
        && unit
            .text
            .as_deref()
            .is_some_and(|t| parse_str(t).kind != LyricsKind::None)
}

// The serialized document as tag text: always UTF-8, with no byte order mark.
fn lyrics_text(bytes: &[u8]) -> String {
    let bytes = bytes.strip_prefix(b"\xEF\xBB\xBF").unwrap_or(bytes);
    String::from_utf8_lossy(bytes).into_owned()
}

// One batch: the `.lrc` first when it is written, then the tags. A failed tag write puts the
// `.lrc` back through its undo. The handle is the first row's; its undo takes the whole batch.
fn write_both(
    run: &mut WriteRun,
    audio: &TrimFile,
    side: &LyricsFile,
    bytes: &[u8],
    with_sidecar: bool,
    tags: Option<&PlannedLyrics>,
) -> Result<(Saved, Vec<LyricsWritten>), Halt> {
    let batch = begin_batch(run.conn, "lyrics", Some(&audio.title), run.now)?;
    let sidecar = match with_sidecar {
        true => Some(save_lyrics_in(run, batch, side, bytes)?),
        false => None,
    };
    let tagged = match tags {
        Some(planned) => match save_lyrics_tag(run, audio, batch, planned) {
            Ok(saved) => Some(saved),
            Err(halt) => {
                if let Some(saved) = &sidecar {
                    roll_back(run, audio, saved);
                }
                let _ = finish_batch(run.conn, batch, run.now);
                return Err(halt);
            }
        },
        None => None,
    };
    let _ = finish_batch(run.conn, batch, run.now);
    let mut wrote = Vec::new();
    if sidecar.is_some() {
        wrote.push(LyricsWritten::Sidecar);
    }
    if tagged.is_some() {
        wrote.push(LyricsWritten::Tags);
    }
    let saved = sidecar.or(tagged).ok_or(Halt::Failed(TrimFailure::Other(
        "nothing was saved".to_string(),
    )))?;
    Ok((saved, wrote))
}

// Puts the `.lrc` the save just wrote back as it was. A rollback that fails is logged; the
// `.lrc` then holds the new lyrics and its undo stays.
fn roll_back(run: &mut WriteRun, audio: &TrimFile, saved: &Saved) {
    let rolled = lyrics_file(audio).map_err(Halt::Failed).and_then(|side| {
        let undo = undo_row(run.conn, saved.undo_id)?.ok_or(Halt::Failed(
            TrimFailure::Unavailable("no lyrics save to undo"),
        ))?;
        undo_lyrics(run, &side.file, &undo)
    });
    if let Err(e) = rolled {
        eprintln!("[lyrics] cannot put the lyrics file back after a failed tag save: {e}");
    }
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

// The shift's write: the refusals under the locks, the compare-and-set against `expected`, then
// the engine. `render` turns the file as it is on disk into the bytes to write.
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
        wrote: vec![LyricsWritten::Sidecar],
    })
}

/// The undo behind `lyrics_undo`: every write of the save's batch, the tags first. Each part
/// checks that its file or field still holds what the save wrote.
fn undo_track(
    state: &AppState,
    cache: &LyricsCache,
    handle: &str,
    fault: Fault,
    changed: &mut Vec<i64>,
) -> Result<(), String> {
    let _run = write_guard(state, "lyrics").map_err(refusal)?;
    let _lock = acquire_scan_lock(state, Holder::FileWrite)?;
    let (rows, track) = {
        let conn = index(state)?;
        undo_target(&conn, handle).map_err(|why| why.to_string())?
    };
    let audio = locate(&track).map_err(|why| why.to_string())?;
    let sidecar = match rows.iter().find(|row| row.kind == "lyrics") {
        Some(row) => Some((check_undo(&audio, row).map_err(|why| why.to_string())?, row)),
        None => None,
    };
    let conn = open_write_conn(&state.db_path).map_err(|e| TrimFailure::of_db(&e).to_string())?;
    let mut run = WriteRun::new(&conn, fault, super::now_unix());
    let mut done = Ok(());
    if let Some(row) = rows.iter().find(|row| row.kind == "lyrics_tag") {
        done = undo_lyrics_tag(&mut run, &audio, row).map(|ids| {
            changed.extend(ids);
        });
    }
    if let (Ok(()), Some((file, row))) = (&done, &sidecar) {
        done = undo_lyrics(&mut run, file, row);
    }
    state.note_write_recovery(std::mem::take(&mut run.left));
    done.map_err(|halt| halt.to_string())?;
    cache.forget(audio.track_id);
    if sidecar.is_some() {
        changed.extend(index_sidecar(state, audio.track_id, &audio.source));
    }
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
// track. Returns the rows of the save's batch that can still be undone, the handle's first.
fn undo_target(
    conn: &Connection,
    handle: &str,
) -> Result<(Vec<UndoRow>, LibraryTrack), TrimFailure> {
    let gone = TrimFailure::Unavailable("no lyrics save to undo");
    let (id, token) = parse_undo_handle(handle).ok_or(gone.clone())?;
    let open =
        |u: &UndoRow| matches!(u.kind.as_str(), "lyrics" | "lyrics_tag") && u.undone_at.is_none();
    let undo = undo_row(conn, id)
        .map_err(|e| TrimFailure::of_db(&e))?
        .filter(open)
        .filter(|u| u.written_json.as_deref().and_then(row_op).as_deref() == Some(token))
        .ok_or(gone)?;
    let track = match undo.track_id {
        Some(id) => library_track(conn, id)?,
        None => None,
    }
    .ok_or(TrimFailure::Unavailable("not a library track"))?;
    let others = undo_rows(conn, undo.batch_id).map_err(|e| TrimFailure::of_db(&e))?;
    let first = undo.id;
    let mut rows = vec![undo];
    rows.extend(
        others
            .into_iter()
            .filter(|u| u.id != first && open(u) && u.written_json.is_some()),
    );
    Ok((rows, track))
}

// The op id a lyrics row records, the token of its undo handle.
fn row_op(written_json: &str) -> Option<String> {
    written_op(written_json).or_else(|| crate::file_writes::lyrics_tag::written_op(written_json))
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
