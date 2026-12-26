/*
 * The IPC commands for bulk genre changes. A change goes through the write lane and holds the index
 * lock from its check to its write. A large one saves a restore point in between and is refused, with
 * nothing changed, when that point cannot be saved.
 */

// -- Library Imports --
use rusqlite::Connection;
use tauri::{AppHandle, Manager, State};

// -- Local Imports --
use super::restore_points::point_before;
use crate::bootlog::BootLog;
use crate::db;
use crate::dto::{GenreChange, GenreChangeImpact, GenreChangeOutcome};
use crate::state::AppState;

/// The refusal of a large change whose restore point could not be saved.
const NO_POINT: &str = "noPoint";

/// What a change would touch, for its counted confirm. Refused as the change itself would be.
#[tauri::command]
pub fn preview_genre_change(
    change: GenreChange,
    state: State<'_, AppState>,
) -> Result<GenreChangeImpact, String> {
    let conn = state
        .db
        .lock()
        .map_err(|_| "index is unavailable".to_string())?;
    let plan = db::plan_genre_change(&conn, &change).map_err(|e| e.to_string())?;
    Ok(plan.impact())
}

/// Merges or removes genres. Counts again rather than trusting a preview, and changes nothing when
/// refused.
#[tauri::command]
pub async fn apply_genre_change(
    change: GenreChange,
    app: AppHandle,
) -> Result<GenreChangeOutcome, String> {
    let worker = app.clone();
    super::in_write_lane(&app, move |state| {
        change_guarded(state, &worker.state::<BootLog>(), &change)
    })
    .await
}

// Holds the index lock over the check, the point and the write.
fn change_guarded(
    state: &AppState,
    boot_log: &BootLog,
    change: &GenreChange,
) -> Result<GenreChangeOutcome, String> {
    let mut conn = state
        .db
        .lock()
        .map_err(|_| "index is unavailable".to_string())?;
    change_with_point(&mut conn, change, |action| {
        point_before(state, boot_log, action)
    })
}

// `point_saved` is given the restore point action and is only called when the change is large.
fn change_with_point(
    conn: &mut Connection,
    change: &GenreChange,
    point_saved: impl FnOnce(&str) -> bool,
) -> Result<GenreChangeOutcome, String> {
    let plan = db::plan_genre_change(conn, change).map_err(|e| e.to_string())?;
    let impact = plan.impact();
    let (action, landed_ids) = match change {
        GenreChange::Merge { groups } => {
            ("merge_genres", groups.iter().map(|g| g.target_id).collect())
        }
        GenreChange::Remove { .. } => ("remove_genres", Vec::new()),
    };
    if impact.takes_point && !point_saved(action) {
        return Err(NO_POINT.to_string());
    }
    db::apply_genre_change(conn, change, &plan).map_err(|e| e.to_string())?;
    Ok(GenreChangeOutcome {
        tracks: impact.tracks,
        genres: impact.genres,
        point_saved: impact.takes_point,
        track_ids: plan.track_ids,
        landed_ids,
    })
}

#[cfg(test)]
mod tests {
    use std::fs;
    use std::path::PathBuf;

    use super::*;
    use crate::db::restore_points::{points_dir, DIR_NAME};

    // A fresh temp folder removed on drop.
    struct Scratch(PathBuf);

    impl Drop for Scratch {
        fn drop(&mut self) {
            let _ = fs::remove_dir_all(&self.0);
        }
    }

    // A file-backed library holding genres 1 to `genres`, with its boot log.
    fn library(tag: &str, genres: usize) -> (Scratch, AppState, BootLog) {
        let dir = std::env::temp_dir().join(format!("plisto_genres_{tag}_{}", std::process::id()));
        let _ = fs::remove_dir_all(&dir);
        fs::create_dir_all(&dir).unwrap();
        let path = dir.join("plisto.sqlite");
        let conn = db::open_db(&path).unwrap();
        for i in 1..=genres {
            db::create_genre(&conn, &format!("Genre {i}"), 1).unwrap();
        }
        let mut state = AppState::for_test(conn, PathBuf::new());
        state.db_path = path;
        let log = BootLog::new(dir.clone());
        (Scratch(dir), state, log)
    }

    fn change(json: &str) -> GenreChange {
        serde_json::from_str(json).unwrap()
    }

    fn genre_ids(state: &AppState) -> Vec<i64> {
        let mut ids: Vec<i64> = db::list_genres(&state.db.lock().unwrap())
            .unwrap()
            .iter()
            .map(|g| g.id)
            .collect();
        ids.sort_unstable();
        ids
    }

    fn points(state: &AppState) -> usize {
        fs::read_dir(points_dir(&state.db_path)).map_or(0, |files| files.count())
    }

    #[test]
    fn small_changes_take_no_point() {
        let (_dir, state, log) = library("small", 7);
        let merged = change_guarded(
            &state,
            &log,
            &change(r#"{"kind":"merge","groups":[{"target_id":1,"source_ids":[2,3]}]}"#),
        )
        .unwrap();
        assert_eq!((merged.genres, merged.point_saved), (2, false));
        assert_eq!(merged.landed_ids, [1]);

        let removed = change_guarded(
            &state,
            &log,
            &change(r#"{"kind":"remove","genre_ids":[4,5]}"#),
        )
        .unwrap();
        assert_eq!((removed.genres, removed.point_saved), (2, false));
        assert!(removed.landed_ids.is_empty());
        assert_eq!(genre_ids(&state), [1, 6, 7]);
        assert_eq!(points(&state), 0);
    }

    #[test]
    fn two_large_changes_in_a_row_take_two_points() {
        let (_dir, state, log) = library("large", 14);
        let merge = r#"{"kind":"merge","groups":[{"target_id":1,"source_ids":[2,3,4,5,6,7]}]}"#;
        assert!(
            change_guarded(&state, &log, &change(merge))
                .unwrap()
                .point_saved
        );
        let merge = r#"{"kind":"merge","groups":[{"target_id":1,"source_ids":[8,9,10,11,12,13]}]}"#;
        assert!(
            change_guarded(&state, &log, &change(merge))
                .unwrap()
                .point_saved
        );
        assert_eq!(points(&state), 2);
        assert_eq!(genre_ids(&state), [1, 14]);
    }

    #[test]
    fn a_due_point_that_fails_changes_nothing() {
        let (dir, state, log) = library("fails", 7);
        // A file squatting the folder name makes the folder impossible to create.
        fs::write(dir.0.join(DIR_NAME), b"x").unwrap();
        for json in [
            r#"{"kind":"merge","groups":[{"target_id":1,"source_ids":[2,3,4,5,6,7]}]}"#,
            r#"{"kind":"remove","genre_ids":[1,2,3,4,5,6]}"#,
        ] {
            assert_eq!(
                change_guarded(&state, &log, &change(json)).unwrap_err(),
                "noPoint"
            );
        }
        assert_eq!(genre_ids(&state), [1, 2, 3, 4, 5, 6, 7]);
    }

    #[test]
    fn a_refused_change_takes_no_point() {
        let mut conn = db::open_in_memory().unwrap();
        db::create_genre(&conn, "Rock", 1).unwrap();
        let stale = change(r#"{"kind":"remove","genre_ids":[1,2,3,4,5,6,7]}"#);
        let err = change_with_point(&mut conn, &stale, |_| panic!("no point for a refusal"));
        assert_eq!(err.unwrap_err(), "stale");
        assert_eq!(db::list_genres(&conn).unwrap().len(), 1);
    }
}
