/*
 * The play-log listeners. The resident engine stays DB-free: it resolves each listen's verdict and
 * emits `player:played` or `player:skipped`, and these thin listeners do the one insert, holding the
 * index lock only for the write. A Rust listener runs on the emitting thread, which is the engine's, so
 * the insert moves to a blocking thread: a scan holding the write lock must never stall playback. A
 * single Rust-side listener, not a per-webview frontend one, so a listen counts once however many
 * now-playing surfaces are open.
 */

// -- Library Imports --
use rusqlite::Connection;
use tauri::{AppHandle, Emitter, Listener, Manager};

// -- Local Imports --
use crate::adhoc::is_ad_hoc;
use crate::audio::{PlayReport, SkipReport};
use crate::commands::now_unix;
use crate::db;
use crate::state::AppState;

/// Registers the `player:played` and `player:skipped` listeners, once, at the setup tail beside the
/// other player wiring. Each parses its report and inserts the row under a brief index lock.
/// Best-effort: a poisoned lock or a rare foreign-key failure (a track deleted between the emit and the
/// insert) is swallowed, so a lost play or skip never disturbs playback.
pub fn init(app: &AppHandle) {
    let handle = app.clone();
    app.listen("player:played", move |event| {
        let Ok(report) = serde_json::from_str::<PlayReport>(event.payload()) else {
            return;
        };
        record(&handle, report.track_id, move |conn| {
            db::insert_play(conn, &report)
        });
    });
    let handle = app.clone();
    app.listen("player:skipped", move |event| {
        let Ok(report) = serde_json::from_str::<SkipReport>(event.payload()) else {
            return;
        };
        record(&handle, report.track_id, move |conn| {
            db::insert_skip(conn, &report, now_unix())
        });
    });
}

/// Runs `write` for `track_id` on a blocking thread under the index lock, then signals `plays:changed`
/// once the row lands, so a refetch reads it in.
fn record(
    handle: &AppHandle,
    track_id: i64,
    write: impl FnOnce(&Connection) -> rusqlite::Result<()> + Send + 'static,
) {
    // Belt and suspenders: the engine already gates the emit, so a negative ad-hoc id never reaches
    // here, but guard again since it would violate the foreign key.
    if is_ad_hoc(track_id) {
        return;
    }
    let handle = handle.clone();
    tauri::async_runtime::spawn_blocking(move || {
        let Some(state) = handle.try_state::<AppState>() else {
            return;
        };
        let _waiting = db::wait_to_write();
        let Ok(conn) = state.db.lock() else {
            return;
        };
        if write(&conn).is_ok() {
            drop(conn);
            let _ = handle.emit("plays:changed", ());
        }
    });
}
