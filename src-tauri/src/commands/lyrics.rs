/*
 * The IPC commands that read a library track's lyrics. File reads run on a blocking thread, and the
 * index is locked only to read the track's row and the app language. Anything that is not a readable
 * library file (a negative id, a missing track, an offline folder, a vanished file) reads as no lyrics,
 * not an error; only an unknown encoding label is rejected.
 */

// -- Library Imports --
use std::path::{Path, PathBuf};
use std::sync::Arc;

use rusqlite::{params, Connection, OptionalExtension};
use tauri::{AppHandle, Manager};

// -- Local Imports --
use crate::dto::{LyricsSourceInfo, LyricsSourceKind, LyricsView};
use crate::lyrics::cache::{Key, LyricsCache};
use crate::lyrics::source::{read_sources, shares_stem, Sources};
use crate::paths::relative_under;
use crate::plugins::api::app::{resolve_locale, SETTING_LOCALE};
use crate::scan::root_reachable;
use crate::state::AppState;

/// A track row read from the index. `files` is its root and audio path, None when the track is missing
/// or its path is not under its root.
struct Located {
    library: bool,
    files: Option<(PathBuf, PathBuf)>,
    locale: &'static str,
}

/// What a read found. `editable` is true for any library track, present or not: a save refuses on
/// its own terms.
struct Loaded {
    sources: Arc<Sources>,
    shared_stem: bool,
    editable: bool,
}

/// The lyrics of a library track: the sidecar, else embedded synced, else embedded plain. `encoding` is
/// an encoding label that overrides detection of the sidecar's text. `source` is an index into the
/// precedence order that shows another source instead; one out of range shows the first.
#[tauri::command]
pub async fn lyrics_for_track(
    track_id: i64,
    encoding: Option<String>,
    source: Option<usize>,
    app: AppHandle,
) -> Result<LyricsView, String> {
    let loaded = load_blocking(track_id, encoding, app).await?;
    Ok(view_of(&loaded, source))
}

/// Every lyrics source of a library track in precedence order, the one `lyrics_for_track` shows first.
#[tauri::command]
pub async fn lyrics_sources(
    track_id: i64,
    app: AppHandle,
) -> Result<Vec<LyricsSourceInfo>, String> {
    let loaded = load_blocking(track_id, None, app).await?;
    Ok(loaded
        .sources
        .found
        .iter()
        .map(|f| f.info.clone())
        .collect())
}

async fn load_blocking(
    track_id: i64,
    encoding: Option<String>,
    app: AppHandle,
) -> Result<Loaded, String> {
    tauri::async_runtime::spawn_blocking(move || {
        let state = app.state::<AppState>();
        let located = {
            let conn = state
                .db
                .lock()
                .map_err(|_| "index is unavailable".to_string())?;
            locate(&conn, track_id)?
        };
        load(
            &app.state::<LyricsCache>(),
            track_id,
            located,
            encoding.as_deref(),
        )
    })
    .await
    .map_err(|_| "lyrics task failed to run".to_string())?
}

// Reads the track's row and the app language; no file is touched, so the index lock stays short.
fn locate(conn: &Connection, track_id: i64) -> Result<Located, String> {
    let locale = resolve_locale(
        crate::db::get_setting(conn, SETTING_LOCALE)
            .map_err(|e| e.to_string())?
            .as_deref(),
    );
    let row = if track_id < 0 {
        None
    } else {
        conn.query_row(
            "SELECT r.path, COALESCE(t.display_path, t.source_path), t.missing_at IS NOT NULL
             FROM tracks t JOIN roots r ON r.id = t.root_id WHERE t.id = ?1",
            params![track_id],
            |r| {
                Ok((
                    r.get::<_, String>(0)?,
                    r.get::<_, String>(1)?,
                    r.get::<_, bool>(2)?,
                ))
            },
        )
        .optional()
        .map_err(|e| e.to_string())?
    };
    let files = row.as_ref().and_then(|(root, path, missing)| {
        let root = PathBuf::from(root);
        let rel = relative_under(Path::new(path), &root).filter(|r| !r.as_os_str().is_empty());
        let audio = root.join(rel?);
        (!missing).then_some((root, audio))
    });
    Ok(Located {
        library: row.is_some(),
        files,
        locale,
    })
}

// An offline folder, a vanished file and a missing track all read as no lyrics.
fn load(
    cache: &LyricsCache,
    track_id: i64,
    located: Located,
    forced: Option<&str>,
) -> Result<Loaded, String> {
    let none = || Loaded {
        sources: Arc::new(Sources::default()),
        shared_stem: false,
        editable: located.library,
    };
    let Some((root, audio)) = &located.files else {
        return Ok(none());
    };
    if !root_reachable(root) {
        return Ok(none());
    }
    let Some(key) = Key::of(audio, located.locale, forced) else {
        return Ok(none());
    };
    let sources = cache
        .get_or_read(track_id, key, || {
            read_sources(audio, located.locale, forced)
        })
        .map_err(|e| e.to_string())?;
    Ok(Loaded {
        sources,
        shared_stem: shares_stem(audio),
        editable: true,
    })
}

// `sidecar_hash` is the sidecar file's, whichever source is shown.
fn view_of(loaded: &Loaded, source: Option<usize>) -> LyricsView {
    let found = &loaded.sources.found;
    let at = source.filter(|&i| i < found.len()).unwrap_or(0);
    let shows_sidecar = found
        .get(at)
        .is_some_and(|f| f.info.kind == LyricsSourceKind::Sidecar);
    LyricsView {
        doc: found.get(at).map(|f| f.doc.clone()),
        source: found.get(at).map(|f| f.info.clone()),
        source_index: at,
        others: found
            .iter()
            .enumerate()
            .filter(|(i, _)| *i != at)
            .map(|(_, f)| f.info.clone())
            .collect(),
        shared_stem: loaded.shared_stem,
        editable: loaded.editable,
        sidecar_doc: if shows_sidecar {
            None
        } else {
            loaded.sources.sidecar_doc.clone()
        },
        sidecar_hash: loaded.sources.sidecar_hash.clone(),
    }
}

#[cfg(test)]
mod tests;
