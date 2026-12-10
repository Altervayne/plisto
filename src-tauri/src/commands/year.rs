/*
 * The IPC command surface for the year review, dust and On this day, plus the two byte paths the
 * review's image export needs. Each read runs on a blocking thread and holds the index lock only for
 * its queries; the figures are computed after the lock is released. Album covers go out as raw bytes,
 * since an image loaded through the asset protocol would taint the export canvas. A saved image may
 * never land under a library source root: those folders are read-only, and a PNG there would be read
 * as loose art.
 */

// -- Library Imports --
use std::path::Path;

use base64::Engine as _;
use serde::Serialize;
use tauri::ipc::{InvokeBody, Request, Response};
use tauri::{AppHandle, Manager, State};

// -- Local Imports --
use super::album_covers::resolve_albums;
use super::covers::max_edge;
use super::now_unix;
use crate::db;
use crate::db::year_review;
use crate::dto::{AlbumRecency, CoverSize, OnThisDay, YearReview, YearSummary};
use crate::paths::paths_overlap;
use crate::plugins::api::files::write_atomic;
use crate::state::AppState;
use crate::year_stats;

const PNG_SIGNATURE: &[u8] = b"\x89PNG\r\n\x1a\n";
/// The header carrying the save path, base64 of its UTF-8, so any character survives the header.
const PATH_HEADER: &str = "x-path";

/// Every figure of `year`'s review.
#[tauri::command]
pub async fn get_year_review(year: i32, app: AppHandle) -> Result<YearReview, String> {
    let input = read(app, move |conn| {
        year_review::load_year(conn, year, now_unix())
    })
    .await?;
    tauri::async_runtime::spawn_blocking(move || year_stats::year_review(&input))
        .await
        .map_err(|_| "year review task failed to run".to_string())
}

/// Every year with plays, oldest first, plus the current year.
#[tauri::command]
pub async fn get_year_list(app: AppHandle) -> Result<Vec<YearSummary>, String> {
    read(app, |conn| year_review::year_list(conn, now_unix())).await
}

/// Every played album's latest play, with the log's floors, for the dust on the Browse shelf.
#[tauri::command]
pub async fn get_album_last_played(app: AppHandle) -> Result<AlbumRecency, String> {
    read(app, year_review::album_last_played).await
}

/// What the day window `[from, to)` (unix seconds, a local day a year ago) holds.
#[tauri::command]
pub async fn get_on_this_day(from: i64, to: i64, app: AppHandle) -> Result<OnThisDay, String> {
    read(app, move |conn| year_review::on_this_day(conn, from, to)).await
}

// Runs `query` on a blocking thread under the index lock.
async fn read<T: Send + 'static>(
    app: AppHandle,
    query: impl FnOnce(&rusqlite::Connection) -> rusqlite::Result<T> + Send + 'static,
) -> Result<T, String> {
    tauri::async_runtime::spawn_blocking(move || {
        let state = app.state::<AppState>();
        let conn = state
            .db
            .lock()
            .map_err(|_| "index is unavailable".to_string())?;
        query(&conn).map_err(|e| e.to_string())
    })
    .await
    .map_err(|_| "year review task failed to run".to_string())?
}

/// The bytes of an album's cached cover at `size`, an empty body when it has none.
#[tauri::command]
pub async fn read_album_cover_bytes(
    album_id: i64,
    size: CoverSize,
    state: State<'_, AppState>,
) -> Result<Response, String> {
    let entry = resolve_albums(state.inner(), &[album_id], max_edge(size))
        .await?
        .pop();
    let Some(cover) = entry.and_then(|e| e.cover) else {
        return Ok(Response::new(Vec::new()));
    };
    let bytes = tauri::async_runtime::spawn_blocking(move || std::fs::read(&cover.path))
        .await
        .map_err(|_| "cover task failed to run".to_string())?
        .map_err(|e| e.to_string())?;
    Ok(Response::new(bytes))
}

/// Why a year image was not saved. Mirrors YearSaveError in types.ts.
#[derive(Debug, Serialize)]
pub struct YearSaveError {
    pub code: YearSaveCode,
    pub message: String,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize)]
#[serde(rename_all = "snake_case")]
pub enum YearSaveCode {
    /// The path lies inside a library source folder.
    InsideLibrary,
    /// The request was not a PNG with a path.
    Invalid,
    /// The file could not be written.
    Io,
}

fn refuse(code: YearSaveCode, message: impl Into<String>) -> YearSaveError {
    YearSaveError {
        code,
        message: message.into(),
    }
}

/// Writes the exported year image. The PNG is the raw body; the path travels base64-encoded in the
/// `x-path` header. Refused inside any library source root; written through a temp file and a rename,
/// so a failed save leaves any file already there whole.
#[tauri::command]
pub async fn save_year_image(
    request: Request<'_>,
    state: State<'_, AppState>,
) -> Result<(), YearSaveError> {
    let InvokeBody::Raw(body) = request.body() else {
        return Err(refuse(
            YearSaveCode::Invalid,
            "the request must be raw bytes",
        ));
    };
    let path = request
        .headers()
        .get(PATH_HEADER)
        .and_then(|v| v.to_str().ok())
        .and_then(|v| base64::engine::general_purpose::STANDARD.decode(v).ok())
        .and_then(|v| String::from_utf8(v).ok())
        .ok_or_else(|| refuse(YearSaveCode::Invalid, "missing save path"))?;
    let roots = {
        let conn = state
            .db
            .lock()
            .map_err(|_| refuse(YearSaveCode::Io, "index is unavailable"))?;
        db::all_root_paths(&conn).map_err(|e| refuse(YearSaveCode::Io, e.to_string()))?
    };
    check_save(Path::new(&path), body, &roots)?;
    let body = body.clone();
    tauri::async_runtime::spawn_blocking(move || write_atomic(Path::new(&path), &body))
        .await
        .map_err(|_| refuse(YearSaveCode::Io, "save task failed to run"))?
        .map_err(|e| refuse(YearSaveCode::Io, e.to_string()))
}

/// Refuses a save that is not a `.png` path holding PNG bytes, or that lies under any of `roots`.
pub(crate) fn check_save(path: &Path, bytes: &[u8], roots: &[String]) -> Result<(), YearSaveError> {
    let is_png = path
        .extension()
        .and_then(|e| e.to_str())
        .is_some_and(|e| e.eq_ignore_ascii_case("png"));
    if !is_png || !bytes.starts_with(PNG_SIGNATURE) || !path.is_absolute() {
        return Err(refuse(YearSaveCode::Invalid, "not a PNG image path"));
    }
    if roots
        .iter()
        .any(|root| paths_overlap(path, Path::new(root)))
    {
        return Err(refuse(
            YearSaveCode::InsideLibrary,
            "music folders are never written to",
        ));
    }
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::*;

    const PNG: &[u8] = b"\x89PNG\r\n\x1a\nrest";

    fn root() -> std::path::PathBuf {
        std::env::temp_dir().join("plisto-year-save-root")
    }

    #[test]
    fn a_save_under_a_source_root_is_refused() {
        let roots = vec![root().to_string_lossy().into_owned()];
        for inside in [
            root().join("My 2026 in Plisto.png"),
            root().join("Album").join("x.PNG"),
        ] {
            let err = check_save(&inside, PNG, &roots).unwrap_err();
            assert_eq!(err.code, YearSaveCode::InsideLibrary, "{inside:?}");
        }
    }

    #[test]
    fn a_save_beside_a_root_passes() {
        let roots = vec![root().to_string_lossy().into_owned()];
        let beside = std::env::temp_dir()
            .join("plisto-year-save-rootX")
            .join("y.png");
        assert!(
            check_save(&beside, PNG, &roots).is_ok(),
            "a sibling prefix is not inside"
        );
    }

    #[test]
    fn a_save_that_is_not_a_png_is_refused() {
        let path = std::env::temp_dir().join("y.png");
        assert_eq!(
            check_save(&path, b"GIF89a", &[]).unwrap_err().code,
            YearSaveCode::Invalid
        );
        let jpg = std::env::temp_dir().join("y.jpg");
        assert_eq!(
            check_save(&jpg, PNG, &[]).unwrap_err().code,
            YearSaveCode::Invalid
        );
        assert_eq!(
            check_save(Path::new("y.png"), PNG, &[]).unwrap_err().code,
            YearSaveCode::Invalid,
            "a relative path is refused"
        );
    }
}
