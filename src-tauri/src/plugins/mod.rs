/*
 * Plugin system foundations: on-disk locations, the strict manifest parser with its sidebar and
 * visualizer declarations and the listing rule, the frame host that serves plugin pages, the watch
 * that ends a visualizer process spinning out of sight, and the registry of what is installed with
 * the session marker and safe-mode flag beside it, the installer that stages a folder or archive
 * and commits it, and the lifecycle after that: consent, enable, disable, update and uninstall.
 * Everything here is pure or takes the directory it reads from, except the WebView2 bindings of
 * the frame host and the process watch.
 */

// Nothing outside this module calls into it yet, so most items are unused.
#![allow(dead_code)]

pub(crate) mod api;
pub(crate) mod code_digest;
pub(crate) mod copy_in;
pub(crate) mod data_size;
#[cfg(test)]
mod debug_only_guards;
pub(crate) mod dev_mode;
pub(crate) mod extract;
pub(crate) mod frame_host;
pub(crate) mod frame_host_files;
#[cfg(test)]
mod frame_host_guards;
#[cfg(windows)]
pub(crate) mod frame_host_win;
pub(crate) mod icon;
pub(crate) mod icon_url;
pub(crate) mod install;
pub(crate) mod install_error;
pub(crate) mod lifecycle;
pub(crate) mod listing;
pub(crate) mod log_tail;
pub(crate) mod manifest;
#[cfg(windows)]
pub(crate) mod native;
pub(crate) mod paths;
pub(crate) mod registry;
pub(crate) mod revalidate;
pub(crate) mod semver;
pub(crate) mod session;
pub(crate) mod sidebar_decl;
pub(crate) mod stage;
pub(crate) mod state;
pub(crate) mod summary;
#[cfg(test)]
mod test_kit;
pub(crate) mod update;
pub(crate) mod vis_process;
#[cfg(windows)]
pub(crate) mod vis_process_win;
pub(crate) mod vis_store;
pub(crate) mod visualizer_decl;
