/*
 * The two small windows, the tray popup and the pop-out now-playing widget. Each is a whole webview, so
 * neither exists until it is first opened, and one left hidden for a while is closed again. A new one
 * stays hidden until its page is drawn.
 */

// -- Library Imports --
use std::sync::atomic::{AtomicBool, AtomicU64, Ordering};
use std::time::Duration;

use tauri::{AppHandle, Manager, WebviewWindow};

use crate::{tray, webview_guard};

/// How long a hidden window is kept for a quick reopen before it is closed.
const KEEP_HIDDEN: Duration = Duration::from_secs(60);

/// A page that never reports itself drawn is shown after this long.
const DRAWN_TIMEOUT: Duration = Duration::from_secs(4);

pub static POPUP: Satellite = Satellite::new("tray", tray::present_popup);
pub static WIDGET: Satellite = Satellite::new("nowplaying", tray::present_now_playing);

/// One small window: its label in tauri.conf.json, and how it is seated and shown.
pub struct Satellite {
    label: &'static str,
    present: fn(&AppHandle, &WebviewWindow),
    // Set from the open that creates the window until its page is drawn.
    opening: AtomicBool,
    // Moves on every show and hide, so a close planned at one hide is dropped by the next show.
    turn: AtomicU64,
}

impl Satellite {
    const fn new(label: &'static str, present: fn(&AppHandle, &WebviewWindow)) -> Self {
        Self {
            label,
            present,
            opening: AtomicBool::new(false),
            turn: AtomicU64::new(0),
        }
    }

    pub fn window(&self, app: &AppHandle) -> Option<WebviewWindow> {
        app.get_webview_window(self.label)
    }

    pub fn is_visible(&self, app: &AppHandle) -> bool {
        self.window(app)
            .is_some_and(|window| window.is_visible().unwrap_or(false))
    }

    /// Shows the window, creating it first when needed. An open while it is being created is dropped.
    pub fn open(&'static self, app: &AppHandle) {
        if let Some(window) = self.window(app) {
            if !self.opening.load(Ordering::SeqCst) {
                self.show(app, &window);
            }
            return;
        }
        if self.opening.swap(true, Ordering::SeqCst) {
            return;
        }
        let app = app.clone();
        // Building a webview on the main thread deadlocks on Windows.
        tauri::async_runtime::spawn(async move {
            let handle = app.clone();
            let built = tauri::async_runtime::spawn_blocking(move || {
                webview_guard::build_window(&handle, self.label).map_err(|e| e.to_string())
            })
            .await
            .unwrap_or_else(|e| Err(e.to_string()));
            if let Err(e) = built {
                eprintln!("[satellites] {} did not open: {e}", self.label);
                self.opening.store(false, Ordering::SeqCst);
                return;
            }
            tokio::time::sleep(DRAWN_TIMEOUT).await;
            self.drawn(&app);
        });
    }

    /// The new window's page is drawn: shows it. Later calls do nothing.
    fn drawn(&'static self, app: &AppHandle) {
        if !self.opening.swap(false, Ordering::SeqCst) {
            return;
        }
        if let Some(window) = self.window(app) {
            self.show(app, &window);
        }
    }

    fn show(&self, app: &AppHandle, window: &WebviewWindow) {
        self.turn.fetch_add(1, Ordering::SeqCst);
        (self.present)(app, window);
    }

    /// Hides the window, and closes it once it has stayed hidden.
    pub fn put_away(&'static self, app: &AppHandle) {
        let Some(window) = self.window(app) else {
            return;
        };
        let _ = window.hide();
        let turn = self.turn.fetch_add(1, Ordering::SeqCst) + 1;
        let app = app.clone();
        tauri::async_runtime::spawn(async move {
            tokio::time::sleep(KEEP_HIDDEN).await;
            let handle = app.clone();
            // On the main thread, where opens run, so none lands between the check and the close.
            let _ = app.run_on_main_thread(move || {
                if self.turn.load(Ordering::SeqCst) != turn {
                    return;
                }
                if let Some(window) = self.window(&handle) {
                    let _ = window.destroy();
                }
            });
        });
    }
}

/// A small window's page reports itself drawn, in the user's theme and language.
#[tauri::command]
pub fn satellite_drawn(window: WebviewWindow) {
    for satellite in [&POPUP, &WIDGET] {
        if satellite.label == window.label() {
            satellite.drawn(window.app_handle());
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn both_windows_are_configured_and_not_created_at_start() {
        let conf: serde_json::Value =
            serde_json::from_str(include_str!("../tauri.conf.json")).unwrap();
        let windows = conf["app"]["windows"].as_array().unwrap();
        for label in [POPUP.label, WIDGET.label] {
            let window = windows.iter().find(|w| w["label"] == label).unwrap();
            assert_eq!(window["create"], false, "{label}");
            assert_eq!(window["visible"], false, "{label}");
        }
        let main = windows.iter().find(|w| w["label"] == "main").unwrap();
        assert!(main.get("create").is_none());
    }
}
