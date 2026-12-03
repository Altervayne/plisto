/*
 * The batched track cover command: one IPC resolves N tracks at the default source order, the same
 * answer N read_cover calls give. Every decision reads the DB under a single lock, then one blocking
 * stage runs the decodes in parallel. An ad-hoc id resolves from the stash; an id with no track is
 * left out of the answer.
 */

// -- Library Imports --
use std::sync::Arc;

use rayon::prelude::*;
use serde::Serialize;
use tauri::State;

// -- Local Imports --
use super::album_covers::{finish, Plan};
use super::covers::{max_edge, prepare_resolution, resolve_ad_hoc_cover, Resolution};
use crate::adhoc::is_ad_hoc;
use crate::db;
use crate::dto::{CoverRef, CoverSize};
use crate::state::AppState;

/// One track's resolved cover, or None when it has no art.
#[derive(Debug, Serialize)]
pub struct TrackCoverEntry {
    pub track_id: i64,
    pub cover: Option<CoverRef>,
}

/// Resolves the covers of `track_ids` at the requested size. Unknown ids have no entry.
#[tauri::command]
pub async fn track_covers(
    track_ids: Vec<i64>,
    size: CoverSize,
    state: State<'_, AppState>,
) -> Result<Vec<TrackCoverEntry>, String> {
    resolve_tracks(state.inner(), &track_ids, max_edge(size)).await
}

/// The batch core: plans every library track under one lock, then runs the decodes on a blocking
/// thread and writes back any embedded-art keys it learned.
pub(super) async fn resolve_tracks(
    state: &AppState,
    track_ids: &[i64],
    edge: u32,
) -> Result<Vec<TrackCoverEntry>, String> {
    let mut entries = Vec::with_capacity(track_ids.len());
    let mut plans = Vec::with_capacity(track_ids.len());
    {
        let conn = state
            .db
            .lock()
            .map_err(|_| "index is unavailable".to_string())?;
        for &track_id in track_ids.iter().filter(|id| !is_ad_hoc(**id)) {
            let plan = match prepare_resolution(&conn, &state.covers_dir, track_id, edge, false)
                .map_err(|e| e.to_string())?
            {
                Resolution::None => continue,
                Resolution::Folder(cover) | Resolution::Embedded(cover) => {
                    Plan::Settled(Some(cover))
                }
                Resolution::Dynamic {
                    source_path,
                    has_embedded,
                    fallback,
                    backfill,
                } => Plan::Dynamic {
                    track_id,
                    source_path,
                    has_embedded,
                    fallback,
                    backfill,
                },
            };
            plans.push((track_id, plan));
        }
    }
    for &track_id in track_ids.iter().filter(|id| is_ad_hoc(**id)) {
        entries.push(TrackCoverEntry {
            track_id,
            cover: resolve_ad_hoc_cover(state, track_id, edge),
        });
    }

    let covers_dir = state.covers_dir.clone();
    let guard = Arc::clone(&state.covers_in_flight);
    let resolved = tauri::async_runtime::spawn_blocking(move || {
        plans
            .into_par_iter()
            .map(|(track_id, plan)| {
                let (cover, writeback) = finish(plan, &covers_dir, &guard, edge);
                (TrackCoverEntry { track_id, cover }, writeback)
            })
            .collect::<Vec<_>>()
    })
    .await
    .map_err(|_| "cover task failed to run".to_string())?;

    let (library, writebacks): (Vec<_>, Vec<_>) = resolved.into_iter().unzip();
    entries.extend(library);
    // Best-effort: a failed write leaves the key unknown and the next read tries again.
    if let Ok(conn) = state.db.lock() {
        for (track_id, (size_bytes, mtime), key) in writebacks.into_iter().flatten() {
            let _ = db::write_embedded_art_key(&conn, track_id, size_bytes, mtime, &key);
        }
    }
    Ok(entries)
}

#[cfg(test)]
mod tests {
    use std::io::Cursor;
    use std::path::PathBuf;
    use std::sync::atomic::{AtomicU32, Ordering};

    use image::{DynamicImage, ImageFormat, Rgb, RgbImage};

    use super::*;
    use crate::commands::covers::{resolve_at, GRID_EDGE};

    struct TempDir {
        path: PathBuf,
    }

    impl TempDir {
        fn new(tag: &str) -> Self {
            static COUNTER: AtomicU32 = AtomicU32::new(0);
            let n = COUNTER.fetch_add(1, Ordering::Relaxed);
            let path = std::env::temp_dir()
                .join(format!("plisto_trkcov_{tag}_{}_{n}", std::process::id()));
            std::fs::create_dir_all(&path).unwrap();
            Self { path }
        }
    }

    impl Drop for TempDir {
        fn drop(&mut self) {
            let _ = std::fs::remove_dir_all(&self.path);
        }
    }

    fn png_bytes(colour: [u8; 3]) -> Vec<u8> {
        let img = RgbImage::from_pixel(40, 40, Rgb(colour));
        let mut buf = Cursor::new(Vec::new());
        DynamicImage::ImageRgb8(img)
            .write_to(&mut buf, ImageFormat::Png)
            .unwrap();
        buf.into_inner()
    }

    fn insert_track(state: &AppState, source_path: &str) -> i64 {
        let conn = state.db.lock().unwrap();
        conn.execute(
            "INSERT INTO tracks (source_path, filename, ext, size_bytes, mtime, has_embedded_cover, scanned_at)
             VALUES (?1, 'song.mp3', 'mp3', 10, 20, 0, 30)",
            rusqlite::params![source_path],
        )
        .unwrap();
        conn.last_insert_rowid()
    }

    #[test]
    fn batch_equals_single_reads_and_skips_unknown_ids() {
        let covers = TempDir::new("covers");
        let music = TempDir::new("music");
        let with_art = music.path.join("a");
        let bare = music.path.join("b");
        std::fs::create_dir_all(&with_art).unwrap();
        std::fs::create_dir_all(&bare).unwrap();
        std::fs::write(with_art.join("cover.png"), png_bytes([10, 90, 20])).unwrap();

        let state = AppState::for_test(db::open_in_memory().unwrap(), covers.path.clone());
        let path_of = |dir: &PathBuf| dir.join("song.mp3").to_string_lossy().into_owned();
        let first = insert_track(&state, &path_of(&with_art));
        let second = insert_track(&state, &path_of(&bare));

        let ids = [first, 9999, second, first];
        let batch =
            tauri::async_runtime::block_on(resolve_tracks(&state, &ids, GRID_EDGE)).unwrap();
        let answered: Vec<i64> = batch.iter().map(|e| e.track_id).collect();
        assert_eq!(answered, vec![first, second, first]);

        for entry in &batch {
            let single = tauri::async_runtime::block_on(resolve_at(
                &state,
                entry.track_id,
                GRID_EDGE,
                false,
            ))
            .unwrap();
            assert_eq!(
                entry.cover.as_ref().map(|c| (&c.path, c.width, c.height)),
                single.as_ref().map(|c| (&c.path, c.width, c.height))
            );
        }
        assert!(batch[0].cover.is_some(), "the adjacent art resolves");
        assert!(batch[1].cover.is_none(), "a bare track has no cover");
    }

    #[test]
    fn ad_hoc_ids_are_answered_without_a_track_row() {
        let state = AppState::for_test(db::open_in_memory().unwrap(), PathBuf::new());
        let batch =
            tauri::async_runtime::block_on(resolve_tracks(&state, &[-5], GRID_EDGE)).unwrap();
        assert_eq!(batch.len(), 1);
        assert!(batch[0].cover.is_none());
    }

    /// Times 200 bound-cover tracks of a 50k library, one read_cover-style call each against one batch.
    /// Run on demand: cargo test --lib track_covers_timing -- --ignored --nocapture
    #[test]
    #[ignore]
    fn track_covers_timing() {
        let covers = TempDir::new("timing");
        let state = AppState::for_test(db::open_in_memory().unwrap(), covers.path.clone());
        let ids: Vec<i64> = {
            let mut conn = state.db.lock().unwrap();
            let tx = conn.transaction().unwrap();
            for n in 0..50_000 {
                tx.execute(
                    "INSERT INTO tracks (source_path, filename, ext, size_bytes, mtime, has_embedded_cover, scanned_at)
                     VALUES (?1, 'song.mp3', 'mp3', 10, 20, 0, 30)",
                    rusqlite::params![format!("/music/{}/{n}.mp3", n % 500)],
                )
                .unwrap();
            }
            tx.commit().unwrap();
            let record = crate::model::CoverRecord {
                content_hash: "abc".into(),
                source_kind: "imported".into(),
                origin_path: None,
                width: 10,
                height: 10,
                byte_len: 1,
                created_at: 1,
            };
            let cover_id = db::upsert_cover(&conn, &record).unwrap();
            let ids: Vec<i64> = (0..200).map(|n| 1 + n * 250).collect();
            db::set_track_cover(&mut conn, &ids, cover_id, 1).unwrap();
            ids
        };

        let started = std::time::Instant::now();
        for &id in &ids {
            tauri::async_runtime::block_on(resolve_at(&state, id, GRID_EDGE, false)).unwrap();
        }
        let single = started.elapsed();
        let started = std::time::Instant::now();
        let batch =
            tauri::async_runtime::block_on(resolve_tracks(&state, &ids, GRID_EDGE)).unwrap();
        let batched = started.elapsed();
        assert_eq!(batch.len(), 200);
        println!("200 covers, 50k tracks: one per call {single:?}, one batch {batched:?}");
    }
}
