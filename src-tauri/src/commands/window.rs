/*
 * The IPC command surface for the window and lifecycle actions the tray popup drives: show the main
 * window, and quit the app. Both are thin wrappers so the popup's buttons route through Rust rather
 * than plumbing a window handle from its own webview. The pop-out now-playing widget rides the same
 * surface, toggled and dismissed here so its callers never hold a window handle either.
 */

// -- Library Imports --
use std::sync::atomic::Ordering;

use tauri::{AppHandle, Emitter, Manager, State};

// -- Local Imports --
use crate::scan_lock::user_scan_running;
use crate::state::AppState;

/// No unsaved Track Editor edit.
pub const UNSAVED_EDIT_NONE: u8 = 0;
/// Unsaved cuts in the Track Editor.
pub const UNSAVED_EDIT_CUTS: u8 = 1;
/// An unsaved trim in the Track Editor.
pub const UNSAVED_EDIT_TRIM: u8 = 2;

/// The running jobs whose output would be lost to an abrupt quit, in a stable order, then unsaved lyrics
/// edits, then an unsaved Track Editor edit (`cuts` or `trim`). Discovery and background sync passes are
/// left out on purpose: both are re-runnable, not lost work. The keys name each entry for the confirm
/// dialog. An absent AppState (never, past setup) reads none.
fn work_losing_jobs(state: &AppState) -> Vec<&'static str> {
    let mut jobs = Vec::new();
    if user_scan_running(state) {
        jobs.push("scan");
    }
    // Covers MTP too: the device transfer runs under the export guard, with no separate flag.
    if state.export_running.load(Ordering::Relaxed) {
        jobs.push("export");
    }
    if state.splice_running.load(Ordering::Relaxed) {
        jobs.push("splice");
    }
    if state.playlist_export_running.load(Ordering::Relaxed) {
        jobs.push("playlist_export");
    }
    if state.file_write_running.load(Ordering::Relaxed) {
        jobs.push("file_write");
    }
    if state.unsaved_lyrics.load(Ordering::Relaxed) {
        jobs.push("lyrics");
    }
    match state.unsaved_edit.load(Ordering::Relaxed) {
        UNSAVED_EDIT_CUTS => jobs.push("cuts"),
        UNSAVED_EDIT_TRIM => jobs.push("trim"),
        _ => {}
    }
    jobs
}

/// Quits, but never over a running job that would lose work: when one is running it surfaces the
/// main window and emits `app:confirm-quit` with the running job keys, so the confirm dialog can
/// name them and route "Quit anyway" back through `confirm_quit`. Otherwise it exits at once. The
/// single door every quit path shares - the tray Quit, the tray menu, and the idle window close -
/// so a stray Quit can never dodge the warning.
pub fn guarded_quit(app: &AppHandle) {
    let running = app
        .try_state::<AppState>()
        .map(|state| work_losing_jobs(state.inner()))
        .unwrap_or_default();
    if running.is_empty() {
        app.exit(0);
        return;
    }
    crate::tray::show_main_window(app);
    if let Some(window) = app.get_webview_window("main") {
        let _ = window.emit("app:confirm-quit", &running);
    }
}

/// Clears the unsaved lyrics and editor flags as the main window's page starts loading: a reload drops
/// both drafts.
pub fn main_page_loading(state: &AppState) {
    state.unsaved_lyrics.store(false, Ordering::Relaxed);
    state
        .unsaved_edit
        .store(UNSAVED_EDIT_NONE, Ordering::Relaxed);
}

/// Records whether the lyrics editor holds unsaved edits, which a quit then asks about first.
#[tauri::command]
pub fn set_unsaved_lyrics(dirty: bool, state: State<'_, AppState>) {
    state.unsaved_lyrics.store(dirty, Ordering::Relaxed);
}

/// Records the Track Editor's unsaved edit, `cuts` or `trim`, which a quit then asks about first. None
/// or any other value clears it.
#[tauri::command]
pub fn set_unsaved_edit(edit: Option<String>, state: State<'_, AppState>) {
    state
        .unsaved_edit
        .store(unsaved_edit_code(edit.as_deref()), Ordering::Relaxed);
}

fn unsaved_edit_code(edit: Option<&str>) -> u8 {
    match edit {
        Some("cuts") => UNSAVED_EDIT_CUTS,
        Some("trim") => UNSAVED_EDIT_TRIM,
        _ => UNSAVED_EDIT_NONE,
    }
}

/// Brings the main window back from the tray: shows, unminimizes and focuses it.
#[tauri::command]
pub fn show_main_window(app: AppHandle) {
    crate::tray::show_main_window(&app);
}

/// Quits the app from the tray popup, through the shared guard so a running job warns first.
#[tauri::command]
pub fn quit_app(app: AppHandle) {
    guarded_quit(&app);
}

/// The "Quit anyway" path from the running-job warning: signals every worker to stop, then exits.
/// Best-effort - it does not await the workers, so a partial output file may remain. Setting an
/// idle job's cancel flag is harmless. Exit drops AppState, which drops the player Sender and closes
/// the engine channel, so the resident thread ends with it.
#[tauri::command]
pub fn confirm_quit(app: AppHandle, state: State<'_, AppState>) {
    state.cancel.store(true, Ordering::Relaxed);
    state.bg_cancel.store(true, Ordering::Relaxed);
    state.export_cancel.store(true, Ordering::Relaxed);
    state.splice_cancel.store(true, Ordering::Relaxed);
    state.discovery_cancel.store(true, Ordering::Relaxed);
    state.playlist_export_cancel.store(true, Ordering::Relaxed);
    app.exit(0);
}

/// Toggles the pop-out now-playing widget from the mini-player or the tray block: hides it when
/// visible, else seats it and shows it. Never focuses it - the widget floats over every app without
/// stealing the foreground.
#[tauri::command]
pub fn toggle_now_playing_widget(app: AppHandle) {
    let Some(window) = app.get_webview_window("nowplaying") else {
        return;
    };
    if window.is_visible().unwrap_or(false) {
        let _ = window.hide();
    } else {
        crate::tray::seat_now_playing(&app, &window);
        let _ = window.show();
        // Re-assert topmost on every show: the config flag is not reliably re-applied to a window
        // created hidden, so without this the widget can surface behind other windows.
        let _ = window.set_always_on_top(true);
        // Push the current snapshot straight to the freshly-shown widget, so it names the track and
        // arms its transport at once even if it missed the events that fired while it was hidden.
        if let Some(state) = app.try_state::<AppState>() {
            if let Ok(status) = state.player_status.lock() {
                let _ = window.emit("player:status", status.clone());
            }
        }
    }
}

/// Hides the pop-out now-playing widget, driven by its own close button.
#[tauri::command]
pub fn hide_now_playing_widget(app: AppHandle) {
    if let Some(window) = app.get_webview_window("nowplaying") {
        let _ = window.hide();
    }
}

/// Pulls the pop-out now-playing widget fully inside a monitor's work area once a drag settles, and
/// remembers where it ends up. Safe to call repeatedly: a widget already inside is left alone.
#[tauri::command]
pub fn settle_now_playing_widget(app: AppHandle) {
    if let Some(window) = app.get_webview_window("nowplaying") {
        crate::tray::settle_now_playing(&app, &window);
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::scan_lock::{acquire_scan_lock, Holder};

    fn state() -> AppState {
        AppState::for_test(
            crate::db::open_in_memory().unwrap(),
            std::path::PathBuf::new(),
        )
    }

    #[test]
    fn a_background_pass_does_not_block_quit() {
        let state = state();
        let _bg = acquire_scan_lock(&state, Holder::Background).unwrap();
        assert!(work_losing_jobs(&state).is_empty());
    }

    #[test]
    fn a_user_scan_blocks_quit() {
        let state = state();
        let _user = acquire_scan_lock(&state, Holder::User).unwrap();
        assert_eq!(work_losing_jobs(&state), vec!["scan"]);
    }

    #[test]
    fn a_file_write_blocks_quit_as_a_file_write_and_not_as_a_scan() {
        let state = state();
        let _write = acquire_scan_lock(&state, Holder::FileWrite).unwrap();
        assert!(work_losing_jobs(&state).is_empty());
        state.file_write_running.store(true, Ordering::SeqCst);
        assert_eq!(work_losing_jobs(&state), vec!["file_write"]);
    }

    #[test]
    fn unsaved_lyrics_block_quit_while_the_flag_is_set() {
        let state = state();
        state.unsaved_lyrics.store(true, Ordering::SeqCst);
        assert_eq!(work_losing_jobs(&state), vec!["lyrics"]);
        state.unsaved_lyrics.store(false, Ordering::SeqCst);
        assert!(work_losing_jobs(&state).is_empty());
    }

    #[test]
    fn a_page_load_clears_the_unsaved_lyrics_flag() {
        let state = state();
        state.unsaved_lyrics.store(true, Ordering::SeqCst);
        main_page_loading(&state);
        assert!(work_losing_jobs(&state).is_empty());
    }

    #[test]
    fn an_unsaved_editor_edit_blocks_quit_after_the_lyrics() {
        let state = state();
        state
            .unsaved_edit
            .store(UNSAVED_EDIT_CUTS, Ordering::SeqCst);
        assert_eq!(work_losing_jobs(&state), vec!["cuts"]);
        state.unsaved_lyrics.store(true, Ordering::SeqCst);
        state
            .unsaved_edit
            .store(UNSAVED_EDIT_TRIM, Ordering::SeqCst);
        assert_eq!(work_losing_jobs(&state), vec!["lyrics", "trim"]);
    }

    #[test]
    fn an_unknown_editor_edit_clears_the_flag() {
        assert_eq!(unsaved_edit_code(Some("cuts")), UNSAVED_EDIT_CUTS);
        assert_eq!(unsaved_edit_code(Some("trim")), UNSAVED_EDIT_TRIM);
        assert_eq!(unsaved_edit_code(Some("other")), UNSAVED_EDIT_NONE);
        assert_eq!(unsaved_edit_code(None), UNSAVED_EDIT_NONE);
    }

    #[test]
    fn a_page_load_clears_the_unsaved_editor_flag() {
        let state = state();
        state
            .unsaved_edit
            .store(UNSAVED_EDIT_CUTS, Ordering::SeqCst);
        main_page_loading(&state);
        assert!(work_losing_jobs(&state).is_empty());
    }
}
