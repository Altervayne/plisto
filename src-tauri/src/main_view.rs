/*
 * Keeps the main window's page in step with the window. WebView2 does not notice a minimized or hidden
 * window, so the page would keep drawing at full rate behind it. Hiding the webview makes the document
 * hidden: its frame loops stop, and everything listening for `visibilitychange` rests. Scripts, events
 * and playback go on.
 */

// -- Library Imports --
use std::sync::atomic::{AtomicBool, Ordering};
use std::time::Duration;

use tauri::{AppHandle, Manager, Webview, WebviewWindow};

// The minimize animation draws the page on its way down, so the page rests only once it is over.
const REST_DELAY: Duration = Duration::from_millis(400);

// Whether the webview is hidden. Read and written on the main thread.
static RESTING: AtomicBool = AtomicBool::new(false);

fn on_screen(window: &WebviewWindow) -> bool {
    window.is_visible().unwrap_or(true) && !window.is_minimized().unwrap_or(false)
}

/// Wakes the page when the main window is on screen, else rests it shortly after. Cheap to call on
/// every resize. Runs on the main thread.
pub fn follow(app: &AppHandle) {
    let Some(window) = app.get_webview_window("main") else {
        return;
    };
    if on_screen(&window) {
        wake(&window);
    } else if !RESTING.load(Ordering::Relaxed) {
        let app = app.clone();
        tauri::async_runtime::spawn(async move {
            tokio::time::sleep(REST_DELAY).await;
            let main = app.clone();
            let _ = app.run_on_main_thread(move || rest(&main));
        });
    }
}

/// Wakes the page ahead of showing the window, so the focus that follows lands in it. Any thread.
pub fn wake_for_show(app: &AppHandle) {
    let main = app.clone();
    let _ = app.run_on_main_thread(move || {
        if let Some(window) = main.get_webview_window("main") {
            wake(&window);
        }
    });
}

fn wake(window: &WebviewWindow) {
    if !RESTING.swap(false, Ordering::Relaxed) {
        return;
    }
    let webview: &Webview = window.as_ref();
    let _ = webview.show();
    // A window restored from the taskbar takes the focus while its page is still hidden.
    if window.is_focused().unwrap_or(false) {
        let _ = webview.set_focus();
    }
}

// The window may have come back during the delay.
fn rest(app: &AppHandle) {
    let Some(window) = app.get_webview_window("main") else {
        return;
    };
    if on_screen(&window) || RESTING.swap(true, Ordering::Relaxed) {
        return;
    }
    let webview: &Webview = window.as_ref();
    let _ = webview.hide();
}
