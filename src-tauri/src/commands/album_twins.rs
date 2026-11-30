/*
 * The IPC command surface for same-named albums: the dismissed-twin set, the merge preview, and the
 * merge with its undo. Detection runs in the frontend; the dismissals and the preview only hold the
 * index lock briefly, while a merge and its undo also take the scan lock as the user, so they never
 * race a scan, and run async so the wait for a preempted background pass stays off the main thread.
 */

// -- Library Imports --
use rusqlite::Connection;
use tauri::State;

// -- Local Imports --
use super::organize::with_scan_guard;
use super::restore_points::point_before;
use crate::bootlog::BootLog;
use crate::db;
use crate::dto::{
    AlbumMergeExportNote, AlbumMergeOutcome, AlbumMergePreview, AlbumMergeReceipt,
    AlbumMergeRequest, AlbumPair, MergeExportTarget,
};
use crate::export;
use crate::state::AppState;

/// Marks every pair among the given plain albums as not twins.
#[tauri::command]
pub fn dismiss_album_twins(album_ids: Vec<i64>, state: State<'_, AppState>) -> Result<(), String> {
    let mut conn = state
        .db
        .lock()
        .map_err(|_| "index is unavailable".to_string())?;
    db::dismiss_album_twins(&mut conn, &album_ids, super::now_unix()).map_err(|e| e.to_string())
}

/// Clears every dismissed pair among the given albums.
#[tauri::command]
pub fn undismiss_album_twins(
    album_ids: Vec<i64>,
    state: State<'_, AppState>,
) -> Result<(), String> {
    let mut conn = state
        .db
        .lock()
        .map_err(|_| "index is unavailable".to_string())?;
    db::undismiss_album_twins(&mut conn, &album_ids).map_err(|e| e.to_string())
}

/// Every dismissed pair, lower id first.
#[tauri::command]
pub fn list_album_twin_dismissals(state: State<'_, AppState>) -> Result<Vec<AlbumPair>, String> {
    let conn = state
        .db
        .lock()
        .map_err(|_| "index is unavailable".to_string())?;
    db::list_album_twin_dismissals(&conn).map_err(|e| e.to_string())
}

/// What each request would do with each of its albums taken as the keeper, one preview per request.
/// Writes nothing.
#[tauri::command]
pub fn preview_album_merges(
    requests: Vec<AlbumMergeRequest>,
    state: State<'_, AppState>,
) -> Result<Vec<AlbumMergePreview>, String> {
    let conn = state
        .db
        .lock()
        .map_err(|_| "index is unavailable".to_string())?;
    requests
        .iter()
        .map(|r| db::preview_album_merge(&conn, r).map_err(|e| e.to_string()))
        .collect()
}

/// What each request would do at every remembered export destination that has a record: folders left
/// behind, files that export again, albums whose folder shifts. Applies the merge inside a
/// copy of the library held in memory. It reads the library once through its own connection, so the
/// index lock is never held and nothing it does can lock the app out of a write.
#[tauri::command]
pub async fn album_merge_export_notes(
    requests: Vec<AlbumMergeRequest>,
    targets: Vec<MergeExportTarget>,
    state: State<'_, AppState>,
) -> Result<Vec<AlbumMergeExportNote>, String> {
    let conn = db::open_db(&state.db_path).map_err(|e| e.to_string())?;
    export::export_notes(&conn, &requests, &targets, super::now_unix())
}

/// Merges the requested twins into their keepers and returns the receipts the frontend holds for
/// undo, plus every group refused. Rejects while a scan runs. A group that fails its checks is skipped
/// and reported; when none passes, nothing is written and no restore point is taken. A point that
/// cannot be taken is logged and the merge still runs.
#[tauri::command]
pub async fn merge_albums(
    requests: Vec<AlbumMergeRequest>,
    state: State<'_, AppState>,
    boot_log: State<'_, BootLog>,
) -> Result<AlbumMergeOutcome, String> {
    with_scan_guard(&state, |conn| {
        merge_with_point(conn, &requests, super::now_unix(), || {
            point_before(&state, &boot_log, "merge_albums");
        })
    })
}

/// Undoes merges from their receipts, the last first. Rejects while a scan runs, and changes nothing
/// when a receipt's rows have drifted since.
#[tauri::command]
pub async fn undo_merge_albums(
    receipts: Vec<AlbumMergeReceipt>,
    state: State<'_, AppState>,
) -> Result<(), String> {
    with_scan_guard(&state, |conn| {
        db::undo_merge_albums(conn, &receipts).map_err(|e| e.to_string())
    })
}

// Checks every request, takes the restore point only when a plan passed, then writes the passed plans.
// The caller holds the index lock for the whole call and nothing here releases it, so the plans are
// written against the rows they were checked against: the numbers they chose cannot collide with a
// member added in between.
fn merge_with_point(
    conn: &mut Connection,
    requests: &[AlbumMergeRequest],
    now: i64,
    take_point: impl FnOnce(),
) -> Result<AlbumMergeOutcome, String> {
    let (plans, refused) = db::check_album_merges(conn, requests).map_err(|e| e.to_string())?;
    if plans.is_empty() {
        return Ok(AlbumMergeOutcome {
            receipts: Vec::new(),
            refused,
        });
    }
    take_point();
    let receipts = db::merge_albums(conn, &plans, now).map_err(|e| e.to_string())?;
    Ok(AlbumMergeOutcome { receipts, refused })
}

#[cfg(test)]
mod tests {
    use std::cell::Cell;
    use std::path::PathBuf;

    use rusqlite::params;

    use super::*;

    // A fresh temp folder removed on drop, so the file-backed library below is never left behind.
    struct Scratch(PathBuf);

    impl Drop for Scratch {
        fn drop(&mut self) {
            let _ = std::fs::remove_dir_all(&self.0);
        }
    }

    fn scratch(tag: &str) -> Scratch {
        let dir = std::env::temp_dir().join(format!("plisto_twins_{tag}_{}", std::process::id()));
        let _ = std::fs::remove_dir_all(&dir);
        std::fs::create_dir_all(&dir).unwrap();
        Scratch(dir)
    }

    fn album(conn: &Connection, title: &str, numbers: &[i64]) -> i64 {
        conn.execute(
            "INSERT INTO albums (title, album_artist, kind, created_at, updated_at)
             VALUES (?1, 'Band', 'album', 1, 1)",
            params![title],
        )
        .unwrap();
        let id = conn.last_insert_rowid();
        for &n in numbers {
            member(conn, id, n);
        }
        id
    }

    fn member(conn: &Connection, album_id: i64, track_no: i64) {
        conn.execute(
            "INSERT INTO tracks (source_path, filename, ext, size_bytes, mtime, has_embedded_cover,
                                 scanned_at, raw_title)
             VALUES (?1, 'song.mp3', 'mp3', 10, 20, 0, 30, 'Song')",
            params![format!(
                "/m/{album_id}-{track_no}-{}.mp3",
                rand_suffix(conn)
            )],
        )
        .unwrap();
        conn.execute(
            "INSERT INTO album_tracks (album_id, track_id, track_no) VALUES (?1, ?2, ?3)",
            params![album_id, conn.last_insert_rowid(), track_no],
        )
        .unwrap();
    }

    // The next free number, so two members of one album and number still get distinct paths.
    fn rand_suffix(conn: &Connection) -> i64 {
        conn.query_row("SELECT COUNT(*) FROM tracks", [], |r| r.get(0))
            .unwrap()
    }

    fn request(keeper_id: i64, twin_ids: &[i64]) -> AlbumMergeRequest {
        AlbumMergeRequest {
            keeper_id,
            twin_ids: twin_ids.to_vec(),
        }
    }

    fn numbers(conn: &Connection, album_id: i64) -> Vec<i64> {
        let mut stmt = conn
            .prepare("SELECT track_no FROM album_tracks WHERE album_id = ?1 ORDER BY track_no")
            .unwrap();
        stmt.query_map(params![album_id], |r| r.get(0))
            .unwrap()
            .collect::<rusqlite::Result<_>>()
            .unwrap()
    }

    #[test]
    fn an_all_refused_batch_never_takes_a_point() {
        let mut conn = db::open_in_memory().unwrap();
        let a = album(&conn, "Solo", &[1]);
        let calls = Cell::new(0);
        let outcome = merge_with_point(
            &mut conn,
            &[request(a, &[]), request(998, &[999])],
            50,
            || calls.set(calls.get() + 1),
        )
        .unwrap();
        assert_eq!(calls.get(), 0);
        assert!(outcome.receipts.is_empty());
        assert_eq!(outcome.refused.len(), 2);
        assert_eq!(numbers(&conn, a), vec![1]);

        let none = merge_with_point(&mut conn, &[], 50, || calls.set(calls.get() + 1)).unwrap();
        assert_eq!((calls.get(), none.receipts.len()), (0, 0));
    }

    #[test]
    fn a_passing_batch_takes_the_point_once_before_the_write() {
        let dir = scratch("point");
        let path = dir.0.join("plisto.sqlite");
        let mut conn = db::open_db(&path).unwrap();
        let keeper = album(&conn, "Pair", &[1, 2]);
        let twin = album(&conn, "Pair", &[1]);
        let other = album(&conn, "Other", &[1]);
        let calls = Cell::new(0);
        let twin_rows_at_point = Cell::new(-1);

        let outcome = merge_with_point(
            &mut conn,
            &[request(keeper, &[twin]), request(other, &[998])],
            50,
            || {
                calls.set(calls.get() + 1);
                let reader = Connection::open(&path).unwrap();
                twin_rows_at_point.set(
                    reader
                        .query_row(
                            "SELECT COUNT(*) FROM albums WHERE id = ?1",
                            params![twin],
                            |r| r.get(0),
                        )
                        .unwrap(),
                );
            },
        )
        .unwrap();

        assert_eq!(calls.get(), 1);
        assert_eq!(twin_rows_at_point.get(), 1);
        assert_eq!((outcome.receipts.len(), outcome.refused.len()), (1, 1));
        assert_eq!(numbers(&conn, keeper), vec![1, 2, 3]);
        let gone: i64 = conn
            .query_row(
                "SELECT COUNT(*) FROM albums WHERE id = ?1",
                params![twin],
                |r| r.get(0),
            )
            .unwrap();
        assert_eq!(gone, 0);
    }

    // The command body: with_scan_guard holds the index lock across the check, the point and the write,
    // so a second locker is refused while the point is taken and the numbers stay unique.
    #[test]
    fn the_index_lock_is_held_from_the_check_to_the_write() {
        let conn = db::open_in_memory().unwrap();
        let keeper = album(&conn, "Pair", &[1, 2]);
        let twin = album(&conn, "Pair", &[2, 3]);
        let state = AppState::for_test(conn, PathBuf::new());
        let blocked = Cell::new(false);

        let outcome = with_scan_guard(&state, |conn| {
            merge_with_point(conn, &[request(keeper, &[twin])], 50, || {
                blocked.set(state.db.try_lock().is_err());
            })
        })
        .unwrap();

        assert!(blocked.get());
        assert_eq!(outcome.receipts.len(), 1);
        let conn = state.db.lock().unwrap();
        assert_eq!(numbers(&conn, keeper), vec![1, 2, 3, 4]);
    }
}
