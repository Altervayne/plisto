/*
 * The IPC side of automatic covers. The resolver answers a missing render with no cover and asks for it;
 * the front end hears `auto-covers-wanted`, takes the requests, draws each at its edge and stores it here
 * as one raw JPEG, and `auto-covers-ready` tells every window to read again. Only a render still asked
 * for is accepted. Renders whose key is no longer current are pruned at boot.
 */

// -- Library Imports --
use std::collections::{HashMap, HashSet};
use std::path::Path;

use serde::Serialize;
use tauri::ipc::{InvokeBody, Request};
use tauri::{AppHandle, Emitter, Manager, State};

// -- Local Imports --
use super::cover_library::check_render;
use super::covers::{DETAIL_EDGE, GRID_EDGE, THUMB_EDGE};
use crate::covers::auto::{AutoCoverRequest, CoverlessCache};
use crate::covers::library::{album_seed, prune, track_seed, valid_key};
use crate::covers::{auto_dir, discover_adjacent_images, store_auto_render};
use crate::db;
use crate::dto::{AutoOnlyExport, CoverlessSample, CoverlessSummary};
use crate::normalize::folder_of;
use crate::state::AppState;

/// Emitted when new renders are asked for.
pub const WANTED_EVENT: &str = "auto-covers-wanted";
/// Emitted with an `AutoCoverReady` once a render is stored.
pub const READY_EVENT: &str = "auto-covers-ready";

const KEY_HEADER: &str = "x-key";
const EDGE_HEADER: &str = "x-edge";
/// The largest render accepted.
const MAX_RENDER_BYTES: usize = 2 * 1024 * 1024;
/// How many coverless items the summary names.
const SAMPLE_COUNT: usize = 6;

/// The render that just landed.
#[derive(Debug, Clone, Serialize)]
pub struct AutoCoverReady {
    pub key: String,
    pub edge: u32,
}

/// The renders asked for and not handed out yet, oldest first.
#[tauri::command]
pub fn take_auto_cover_requests(state: State<'_, AppState>) -> Vec<AutoCoverRequest> {
    state.auto_covers.take()
}

/// Stores one automatic cover render: the raw body is a JPEG drawn at the edge the headers name, for the
/// key they name. Refused unless that render is still asked for, and unless it is a whole JPEG exactly
/// that edge square.
#[tauri::command]
pub async fn store_auto_cover_render(
    request: Request<'_>,
    app: AppHandle,
    state: State<'_, AppState>,
) -> Result<(), String> {
    let InvokeBody::Raw(body) = request.body() else {
        return Err("the request must be raw bytes".to_string());
    };
    let header = |name: &str| request.headers().get(name).and_then(|v| v.to_str().ok());
    let key = header(KEY_HEADER)
        .filter(|key| valid_key(key))
        .ok_or("missing or invalid key")?
        .to_string();
    let edge = header(EDGE_HEADER)
        .and_then(|v| v.parse::<u32>().ok())
        .filter(|edge| [THUMB_EDGE, GRID_EDGE, DETAIL_EDGE].contains(edge))
        .ok_or("missing or invalid edge")?;
    if body.len() > MAX_RENDER_BYTES {
        return Err("the render is too large".to_string());
    }
    if !state.auto_covers.is_wanted(&key, edge) {
        return Err("this render was not asked for".to_string());
    }

    let body = body.clone();
    let covers_dir = state.covers_dir.clone();
    let stored_key = key.clone();
    tauri::async_runtime::spawn_blocking(move || {
        check_render(&body, edge)?;
        store_auto_render(&covers_dir, &stored_key, edge, &body)
    })
    .await
    .map_err(|_| "cover task failed to run".to_string())??;

    state.auto_covers.complete(&key, edge);
    let _ = app.emit(READY_EVENT, AutoCoverReady { key, edge });
    Ok(())
}

/// The albums, singles and tracks that have no art, with up to six of them and the Plisto cover each
/// would wear under the chosen styles, whether the switch is on or not. A member track is counted with
/// its album. The scan of the disk is kept until the index changes.
#[tauri::command]
pub async fn coverless_summary(state: State<'_, AppState>) -> Result<CoverlessSummary, String> {
    let cache = coverless_cache(state.inner()).await?;
    let state = state.inner();
    let settings = state.auto_covers.settings();
    let samples = cache
        .samples
        .into_iter()
        .filter_map(|(kind, id, seed, title)| {
            let pick = settings.preview(seed, title.as_deref())?;
            Some(CoverlessSample {
                kind,
                id,
                library_id: pick.library_id,
                version: pick.version,
                seed: pick.seed,
                title: pick.title,
            })
        })
        .collect();
    Ok(CoverlessSummary {
        albums: cache.albums,
        singles: cache.singles,
        tracks: cache.tracks,
        samples,
    })
}

/// What an export of the albums (and singles) in play would write with only an automatic cover: how many
/// there are and, for the first, its title. `album_ids` limits the count to a selection. Shares the scan
/// the Covers summary keeps, so it costs one read per index change.
#[tauri::command]
pub async fn auto_only_export(
    album_ids: Option<Vec<i64>>,
    albums: bool,
    singles: bool,
    state: State<'_, AppState>,
) -> Result<AutoOnlyExport, String> {
    let cache = coverless_cache(state.inner()).await?;
    let wanted: Option<HashSet<i64>> = album_ids.map(|ids| ids.into_iter().collect());
    let mut hits = cache
        .albums_list
        .into_iter()
        .filter(|(id, single, _)| {
            (if *single { singles } else { albums })
                && wanted.as_ref().is_none_or(|w| w.contains(id))
        });
    let first = hits.next();
    Ok(AutoOnlyExport {
        count: first.as_ref().map_or(0, |_| 1 + hits.count() as i64),
        title: first.and_then(|(_, _, title)| title),
    })
}

// The coverless counts for the index as it is now, read off the disk once per index change.
async fn coverless_cache(state: &AppState) -> Result<CoverlessCache, String> {
    let (stamp, cached) = {
        let conn = state
            .db
            .lock()
            .map_err(|_| "index is unavailable".to_string())?;
        let stamp = db::index_stamp(&conn).map_err(|e| e.to_string())?;
        let cached = state
            .auto_covers
            .coverless
            .lock()
            .unwrap_or_else(|e| e.into_inner())
            .clone()
            .filter(|c| c.stamp == stamp);
        let read = match cached {
            Some(cache) => Ok(cache),
            None => Err((
                db::coverless_candidates(&conn).map_err(|e| e.to_string())?,
                db::covered_folders(&conn).map_err(|e| e.to_string())?,
            )),
        };
        (stamp, read)
    };

    let cache = match cached {
        Ok(cache) => cache,
        Err((candidates, folders)) => {
            let cache = tauri::async_runtime::spawn_blocking(move || {
                count_coverless(stamp, candidates, folders)
            })
            .await
            .map_err(|_| "cover task failed to run".to_string())?;
            *state
                .auto_covers
                .coverless
                .lock()
                .unwrap_or_else(|e| e.into_inner()) = Some(cache.clone());
            cache
        }
    };

    Ok(cache)
}

// Keeps the candidates with no art in a bound folder cover or beside them on disk. Each folder is listed
// once.
fn count_coverless(
    stamp: (i64, u64),
    candidates: Vec<db::CoverlessCandidate>,
    folders: Vec<String>,
) -> CoverlessCache {
    let covered: HashSet<String> = folders.into_iter().collect();
    let mut adjacent: HashMap<String, bool> = HashMap::new();
    let mut cache = CoverlessCache {
        stamp,
        albums: 0,
        singles: 0,
        tracks: 0,
        albums_list: Vec::new(),
        samples: Vec::new(),
    };
    for candidate in candidates {
        if let Some(track) = &candidate.track {
            if track.has_track_cover || track.has_embedded {
                continue;
            }
            let folder = folder_of(&track.source_path);
            if covered.contains(&folder) {
                continue;
            }
            let has_image = *adjacent.entry(folder).or_insert_with(|| {
                !discover_adjacent_images(Path::new(&track.source_path)).is_empty()
            });
            if has_image {
                continue;
            }
        }
        let (kind, seed) = match candidate.album_kind.as_deref() {
            Some("single") => {
                cache.singles += 1;
                cache.albums_list.push((candidate.id, true, candidate.title.clone()));
                ("single", album_seed(candidate.id))
            }
            Some(_) => {
                cache.albums += 1;
                cache.albums_list.push((candidate.id, false, candidate.title.clone()));
                ("album", album_seed(candidate.id))
            }
            None => {
                cache.tracks += 1;
                ("track", track_seed(candidate.id))
            }
        };
        if cache.samples.len() < SAMPLE_COUNT {
            cache.samples.push((kind, candidate.id, seed, candidate.title));
        }
    }
    cache
}

/// Starts the thread that turns nudges into `auto-covers-wanted`. A burst of misses sends one event per
/// turn of the thread.
pub fn spawn_nudges(app: AppHandle, nudges: crossbeam_channel::Receiver<()>) {
    let _ = std::thread::Builder::new()
        .name("auto-covers".into())
        .spawn(move || {
            while nudges.recv().is_ok() {
                let _ = app.emit(WANTED_EVENT, ());
            }
        });
}

/// Deletes the renders no album or loose track wears now: a renamed title, a changed style or switch, a
/// newer draw version, or a removed item. Runs off the launch thread.
pub fn prune_at_boot(app: &AppHandle) {
    let app = app.clone();
    tauri::async_runtime::spawn_blocking(move || {
        let state = app.state::<AppState>();
        let items = {
            let Ok(conn) = state.db.lock() else {
                return;
            };
            match db::auto_cover_items(&conn) {
                Ok(items) => items,
                Err(e) => {
                    eprintln!("[covers] automatic cover prune skipped: {e}");
                    return;
                }
            }
        };
        let current: HashSet<String> = current_keys(&state, items);
        prune(&auto_dir(&state.covers_dir), &current);
    });
}

// The render key every album and loose track wears now.
fn current_keys(state: &AppState, (albums, tracks): db::AutoCoverItems) -> HashSet<String> {
    let items = albums
        .into_iter()
        .map(|(id, title)| (album_seed(id), title))
        .chain(tracks.into_iter().map(|(id, title)| (track_seed(id), title)))
        .collect();
    state.auto_covers.current_keys(items).into_iter().collect()
}

#[cfg(test)]
mod tests;
