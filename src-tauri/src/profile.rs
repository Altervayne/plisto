/*
 * Where Plisto keeps its persisted state. Normally the platform app folders; a debug build launched with
 * a profile folder keeps everything under that folder instead, so a second instance can run against an
 * empty library without touching the regular one. Every app-folder lookup goes through here.
 */

// -- Library Imports --
use std::ffi::OsString;
use std::path::PathBuf;

use tauri::{Manager, Runtime};

/// `PLISTO_PROFILE_DIR`: in a debug build, the folder that holds every piece of persisted state - the
/// app data under `data`, the cache under `cache` and the webview's storage under `webview`. Such an
/// instance also skips the single-instance lock and the updater. A release build never reads it.
const PROFILE_ENV: &str = "PLISTO_PROFILE_DIR";

/// The profile folder this run uses, or None for the regular locations.
pub fn dir() -> Option<PathBuf> {
    if cfg!(debug_assertions) {
        from_value(std::env::var_os(PROFILE_ENV))
    } else {
        None
    }
}

/// The profile folder named by the variable's value; unset or empty means none.
fn from_value(value: Option<OsString>) -> Option<PathBuf> {
    value.filter(|v| !v.is_empty()).map(PathBuf::from)
}

/// The app data folder: the index, plugins, logs, covers, backups and restore points.
pub fn app_data_dir<R: Runtime>(app: &impl Manager<R>) -> tauri::Result<PathBuf> {
    match dir() {
        Some(dir) => Ok(dir.join("data")),
        None => app.path().app_data_dir(),
    }
}

/// The app cache folder, where export stages its files.
pub fn app_cache_dir<R: Runtime>(app: &impl Manager<R>) -> tauri::Result<PathBuf> {
    match dir() {
        Some(dir) => Ok(dir.join("cache")),
        None => app.path().app_cache_dir(),
    }
}

/// Points WebView2 at the profile's own user data folder. Called before any webview starts.
pub fn apply_webview_dir() {
    if let Some(dir) = dir() {
        // The runtime always hands WebView2 a data folder of its own, which this variable overrides.
        std::env::set_var("WEBVIEW2_USER_DATA_FOLDER", dir.join("webview"));
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn unset_or_empty_means_regular_locations() {
        assert_eq!(from_value(None), None);
        assert_eq!(from_value(Some(OsString::new())), None);
    }

    #[test]
    fn a_value_names_the_profile_folder() {
        assert_eq!(
            from_value(Some(OsString::from("D:\\demo"))),
            Some(PathBuf::from("D:\\demo"))
        );
    }

    #[test]
    fn the_variable_switches_the_profile_in_a_debug_build() {
        std::env::remove_var(PROFILE_ENV);
        assert_eq!(dir(), None);
        std::env::set_var(PROFILE_ENV, "D:\\demo");
        assert_eq!(dir(), Some(PathBuf::from("D:\\demo")));
        std::env::remove_var(PROFILE_ENV);
    }
}
