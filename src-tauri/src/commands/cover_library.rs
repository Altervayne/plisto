/*
 * The IPC commands for Plisto library covers: storing a rendered cover in the manifest, binding any
 * manifest cover to an album, playlist, tracks or folder, and reading a target's binding for the picker.
 * A render arrives as one raw body holding the full-size JPEG then each tier, drawn by the front end at
 * that size, so small sizes keep the cover's own small-size drawing rather than a downscale.
 */

// -- Library Imports --
use std::path::Path;
use std::sync::Arc;

use base64::Engine as _;
use image::ImageFormat;
use rusqlite::Connection;
use tauri::ipc::{InvokeBody, Request};
use tauri::State;

// -- Local Imports --
use super::covers::{bound_cover_ref, path_to_string, DETAIL_EDGE, GRID_EDGE, THUMB_EDGE};
use super::now_unix;
use crate::covers::{
    discover_adjacent_images, ensure_full_res, normalize_cover, store_thumb, CoverSourceKind,
};
use crate::db::{self, LibraryCoverMeta};
use crate::dto::{CoverRef, CoverSource, CoverState, CoverTarget, LibraryCoverImport};
use crate::normalize::{folder_of, normalize_path_key};
use crate::state::AppState;

/// The edge of a stored library cover, the size export embeds.
const FULL_EDGE: u32 = 1200;
/// The edges a render body carries, in body order.
const BODY_EDGES: [u32; 4] = [FULL_EDGE, DETAIL_EDGE, GRID_EDGE, THUMB_EDGE];
/// The largest render body accepted.
const MAX_BODY_BYTES: usize = 16 * 1024 * 1024;

const ID_HEADER: &str = "x-library-id";
/// Base64 of the seed's UTF-8.
const SEED_HEADER: &str = "x-seed";
/// Base64 of the drawn title's UTF-8, empty when the cover draws no title. The webview can drop an empty
/// header, so a missing one means no title too.
const TITLE_HEADER: &str = "x-title";
const VERSION_HEADER: &str = "x-version";
/// The byte length of each JPEG in the body, comma-separated, in `BODY_EDGES` order.
const PARTS_HEADER: &str = "x-parts";

/// Stores a rendered library cover: the raw body holds a 1200 px JPEG then its 512, 256 and 128 px
/// tiers; the headers name the library id, seed, title and draw version. Every JPEG is decoded and its
/// size checked before anything is written; the full-size blob and tiers land in the cache, then the
/// manifest row and its library row. Binds nothing.
#[tauri::command]
pub async fn import_library_cover(
    request: Request<'_>,
    state: State<'_, AppState>,
) -> Result<LibraryCoverImport, String> {
    let InvokeBody::Raw(body) = request.body() else {
        return Err("the request must be raw bytes".to_string());
    };
    let headers = request.headers();
    let header = |name: &str| headers.get(name).and_then(|v| v.to_str().ok());
    let (meta, lengths) = parse_headers(header)?;
    let body = body.clone();
    let covers_dir = state.covers_dir.clone();
    let guard = Arc::clone(&state.covers_in_flight);
    let created_at = now_unix();

    let (record, detail) = tauri::async_runtime::spawn_blocking(move || {
        let parts = split_body(&body, &lengths)?;
        check_parts(&parts)?;
        let full = parts[0];
        let record = normalize_cover(
            full,
            FULL_EDGE,
            FULL_EDGE,
            CoverSourceKind::Library,
            None,
            created_at,
        );
        ensure_full_res(&covers_dir, &record.content_hash, full, &guard)?;
        let mut detail = None;
        for (&edge, part) in BODY_EDGES.iter().zip(&parts).skip(1) {
            let path = store_thumb(&covers_dir, &record.content_hash, edge, part, &guard)?;
            if edge == DETAIL_EDGE {
                detail = Some(path_to_string(&path));
            }
        }
        Ok::<_, String>((record, detail.unwrap_or_default()))
    })
    .await
    .map_err(|_| "cover task failed to run".to_string())??;

    let cover_id = {
        let conn = state
            .db
            .lock()
            .map_err(|_| "index is unavailable".to_string())?;
        let cover_id = db::upsert_cover(&conn, &record).map_err(|e| e.to_string())?;
        db::insert_library_cover(&conn, cover_id, &meta, created_at).map_err(|e| e.to_string())?;
        cover_id
    };

    Ok(LibraryCoverImport {
        cover_id,
        cover: CoverRef {
            path: detail,
            width: FULL_EDGE as i64,
            height: FULL_EDGE as i64,
            source: CoverSource::Library,
            library_id: Some(meta.library_id),
        },
    })
}

/// Binds `cover_id` to `target`, or clears it with None. `kept_art_id` keeps the user's own cover behind
/// a library cover; any other bind or clear drops it. Errors on an unknown target or cover, or kept art
/// that does not fit the binding.
#[tauri::command]
pub fn set_cover_binding(
    target: CoverTarget,
    cover_id: Option<i64>,
    kept_art_id: Option<i64>,
    state: State<'_, AppState>,
) -> Result<(), String> {
    let mut conn = state
        .db
        .lock()
        .map_err(|_| "index is unavailable".to_string())?;
    db::set_cover_binding(&mut conn, &target, cover_id, kept_art_id, now_unix())
}

/// The binding of `target` as the picker reads it: the bound cover and its source, the kept art behind
/// a library cover, and whether clearing the binding still leaves art showing. For a set of tracks the
/// binding is the first track's, and own art is any track's.
#[tauri::command]
pub async fn cover_state(
    target: CoverTarget,
    state: State<'_, AppState>,
) -> Result<CoverState, String> {
    let (bound, kept, own) = {
        let conn = state
            .db
            .lock()
            .map_err(|_| "index is unavailable".to_string())?;
        read_state(&conn, &state.covers_dir, &target).map_err(|e| e.to_string())?
    };
    let own_art = own.found
        || tauri::async_runtime::spawn_blocking(move || {
            own.paths
                .iter()
                .any(|p| !discover_adjacent_images(Path::new(p)).is_empty())
        })
        .await
        .map_err(|_| "cover task failed to run".to_string())?;

    Ok(CoverState {
        cover_id: bound.as_ref().map(|(id, _)| *id),
        source: bound.as_ref().map(|(_, cover)| cover.source),
        library_id: bound.and_then(|(_, cover)| cover.library_id),
        kept_art_id: kept.as_ref().map(|(id, _)| *id),
        kept_art: kept.map(|(_, cover)| cover),
        own_art,
    })
}

// ---- Render body ----

// Reads the library id, seed, title and draw version, and the part lengths, from the headers.
fn parse_headers<'a>(
    header: impl Fn(&str) -> Option<&'a str>,
) -> Result<(LibraryCoverMeta, Vec<usize>), String> {
    let text = |name: &str| -> Result<String, String> {
        header(name)
            .and_then(|v| base64::engine::general_purpose::STANDARD.decode(v).ok())
            .and_then(|v| String::from_utf8(v).ok())
            .ok_or_else(|| format!("missing {name}"))
    };
    let library_id = header(ID_HEADER)
        .filter(|id| db::valid_library_id(id))
        .ok_or("missing or invalid library id")?
        .to_string();
    let seed = text(SEED_HEADER)?;
    if seed.is_empty() {
        return Err("missing seed".to_string());
    }
    let title = match header(TITLE_HEADER) {
        Some(_) => text(TITLE_HEADER)?,
        None => String::new(),
    };
    let draw_version = header(VERSION_HEADER)
        .and_then(|v| v.parse::<i64>().ok())
        .filter(|v| *v >= 1)
        .ok_or("missing or invalid draw version")?;
    let lengths = header(PARTS_HEADER)
        .map(|v| {
            v.split(',')
                .map(|n| n.trim().parse::<usize>())
                .collect::<Result<Vec<_>, _>>()
        })
        .and_then(Result::ok)
        .filter(|l| l.len() == BODY_EDGES.len())
        .ok_or("missing or invalid part lengths")?;
    Ok((
        LibraryCoverMeta {
            library_id,
            seed,
            title,
            draw_version,
        },
        lengths,
    ))
}

// Splits the body into its parts, refusing a body over the cap or one the lengths do not add up to.
fn split_body<'a>(body: &'a [u8], lengths: &[usize]) -> Result<Vec<&'a [u8]>, String> {
    let total = lengths
        .iter()
        .try_fold(0usize, |sum, n| sum.checked_add(*n));
    if body.len() > MAX_BODY_BYTES || total != Some(body.len()) {
        return Err("the render body does not match its part lengths".to_string());
    }
    let mut parts = Vec::with_capacity(lengths.len());
    let mut rest = body;
    for &n in lengths {
        let (part, tail) = rest.split_at(n);
        parts.push(part);
        rest = tail;
    }
    Ok(parts)
}

// Refuses any part that is not a whole JPEG exactly its edge square.
fn check_parts(parts: &[&[u8]]) -> Result<(), String> {
    for (&edge, part) in BODY_EDGES.iter().zip(parts) {
        check_render(part, edge)?;
    }
    Ok(())
}

/// Refuses a render that is not a whole JPEG exactly `edge` square. The decoder accepts a cut file, so
/// the end-of-image marker is checked too.
pub(super) fn check_render(part: &[u8], edge: u32) -> Result<(), String> {
    if !part.ends_with(&[0xFF, 0xD9]) {
        return Err(format!("the {edge} px part is not a whole JPEG"));
    }
    let image = image::load_from_memory_with_format(part, ImageFormat::Jpeg)
        .map_err(|_| format!("the {edge} px part is not a readable JPEG"))?;
    if image.width() != edge || image.height() != edge {
        return Err(format!("the {edge} px part is not {edge} px square"));
    }
    Ok(())
}

// ---- State ----

// What decides own art without the disk: art known from the index, and the source paths whose folders
// still need an adjacent-image check.
#[derive(Default)]
struct OwnArt {
    found: bool,
    paths: Vec<String>,
}

type BoundCover = Option<(i64, CoverRef)>;

// Reads a target's bound cover, its kept art and the index side of its own art.
fn read_state(
    conn: &Connection,
    covers_dir: &Path,
    target: &CoverTarget,
) -> rusqlite::Result<(BoundCover, BoundCover, OwnArt)> {
    let binding = db::cover_binding(conn, target)?;
    let with_ref = |id: i64| -> rusqlite::Result<BoundCover> {
        Ok(bound_cover_ref(conn, covers_dir, id, DETAIL_EDGE)?.map(|cover| (id, cover)))
    };
    let bound = match &binding {
        Some(b) => with_ref(b.cover_id)?,
        None => None,
    };
    let kept = match binding.and_then(|b| b.kept_art_id) {
        Some(id) => with_ref(id)?,
        None => None,
    };
    let mut own = OwnArt::default();
    match target {
        CoverTarget::Album { id } => {
            if let Some(track) = db::get_album_first_track(conn, *id)? {
                track_own_art(conn, track, true, &mut own)?;
            }
        }
        CoverTarget::Playlist { .. } => {}
        CoverTarget::Tracks { ids } => {
            for &id in ids {
                track_own_art(conn, id, false, &mut own)?;
            }
        }
        CoverTarget::Folder { path } => folder_own_art(conn, &normalize_path_key(path), &mut own)?,
    }
    Ok((bound, kept, own))
}

// Adds one track's own art: its folder cover or embedded art, else its path for the adjacent check.
// `with_track_cover` counts the track's own bound cover, which an album falls back to.
fn track_own_art(
    conn: &Connection,
    track_id: i64,
    with_track_cover: bool,
    own: &mut OwnArt,
) -> rusqlite::Result<()> {
    let Some(inputs) = db::get_track_cover_inputs(conn, track_id)? else {
        return Ok(());
    };
    if (with_track_cover && db::get_track_cover_id(conn, track_id)?.is_some())
        || db::get_folder_cover(conn, &folder_of(&inputs.source_path))?.is_some()
        || inputs.has_embedded_cover == Some(true)
    {
        own.found = true;
    } else {
        own.paths.push(inputs.source_path);
    }
    Ok(())
}

// Adds a folder's own art: a present track in it with embedded art, else the folder for the adjacent
// check.
fn folder_own_art(conn: &Connection, folder: &str, own: &mut OwnArt) -> rusqlite::Result<()> {
    let prefix = format!("{folder}{}", std::path::MAIN_SEPARATOR);
    let mut stmt = conn.prepare(
        "SELECT source_path FROM tracks
         WHERE missing_at IS NULL AND has_embedded_cover = 1
           AND substr(source_path, 1, length(?1)) = ?1",
    )?;
    let embedded = stmt
        .query_map([&prefix], |r| r.get::<_, String>(0))?
        .collect::<rusqlite::Result<Vec<_>>>()?;
    if embedded.iter().any(|p| folder_of(p) == folder) {
        own.found = true;
    } else {
        own.paths.push(format!("{prefix}_"));
    }
    Ok(())
}

#[cfg(test)]
mod tests;
