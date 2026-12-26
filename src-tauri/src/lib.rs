// -- Module Declarations --
mod adhoc;
mod applog;
mod audio;
mod bootlog;
mod commands;
mod covers;
mod credits;
mod db;
mod discovery;
mod dto;
mod export;
mod file_writes;
mod intake;
mod library_sync;
mod loudness;
mod lyrics;
mod model;
mod normalize;
mod paths;
mod plays;
mod plugins;
mod proc;
mod profile;
mod relocate;
mod resolve;
mod scan;
mod scan_lock;
mod smtc;
mod sound_settings;
mod splice;
mod startup;
mod state;
mod tags;
mod tray;
mod webview_guard;
mod window_fit;
mod year_stats;

// -- Library Imports --
use std::sync::atomic::{AtomicBool, AtomicU8, Ordering};
use std::sync::{Arc, Mutex};

use serde::Serialize;
use tauri::{Manager, WindowEvent};

// -- State Imports --
use covers::auto::{AutoCoverState, AutoSettings};
use covers::InFlightGuard;
use dto::{ExportStatus, LibrarySyncStatus, WriteRecovery};
use library_sync::SyncCmd;
use loudness::LoudnessCmd;
use sound_settings::Levelling;
use state::AppState;
use tray::TrayState;

// Mirrors AppInfo in the frontend's types.ts. Any change here changes the IPC
// contract, so the two move together.
#[derive(Serialize)]
struct AppInfo {
    name: String,
    version: String,
}

// The first command across the IPC boundary. Proves the round-trip and returns a
// serde struct so the frontend reads a typed payload, not a bare string.
#[tauri::command]
fn app_info() -> AppInfo {
    AppInfo {
        name: "Plisto".to_string(),
        version: env!("CARGO_PKG_VERSION").to_string(),
    }
}

pub use proc::helper::HelperMode;

/// The helper mode argv[1] names, or None for a normal launch. Read before anything of the app starts.
pub fn helper_mode() -> Option<HelperMode> {
    proc::helper::mode_from_args(std::env::args_os())
}

/// Runs a helper mode to its end and returns the exit code. No window, tray, database,
/// single-instance lock or plugin is ever started.
pub fn run_helper_mode(mode: HelperMode) -> i32 {
    match mode {
        HelperMode::Decode => audio::stream::isolate::helper::run(),
        #[cfg(test)]
        HelperMode::Echo => proc::helper::run_echo(),
        HelperMode::RemoveContainer => proc::helper::remove_container(),
    }
}

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    let mut context = tauri::generate_context!();
    webview_guard::apply(context.config_mut());
    profile::apply_webview_dir();
    // A profile instance runs beside the regular one: it neither forwards its launches to it nor
    // answers its launches, and never installs an update.
    let regular = profile::dir().is_none();
    let mut builder = tauri::Builder::default();
    if regular {
        // Registered first, as the plugin requires. A second launch (the OS opening a file while
        // Plisto already runs) routes here instead of starting a new process: surface the main window
        // from the tray, then feed the delivered files into the debounced intake buffer. A multi-select
        // fans out into one sibling launch per file, so each forward pushes into the same buffer and the
        // whole burst plays as one queue instead of the last file replacing the rest. A bare relaunch
        // carries no file, so it only surfaces the window.
        builder = builder.plugin(tauri_plugin_single_instance::init(|app, argv, _cwd| {
            if let Some(main) = app.get_webview_window("main") {
                let _ = main.show();
                let _ = main.unminimize();
                let _ = main.set_focus();
            }
            intake::push(app, startup::audio_paths_from_argv(&argv));
        }));
    }
    builder = builder
        .plugin(tauri_plugin_opener::init())
        .plugin(tauri_plugin_dialog::init())
        .plugin(tauri_plugin_notification::init());
    if regular {
        builder = builder.plugin(tauri_plugin_updater::Builder::new().build());
    }
    builder
        .plugin(tauri_plugin_process::init())
        .on_page_load(|webview, payload| {
            if webview.label() == "main"
                && matches!(payload.event(), tauri::webview::PageLoadEvent::Started)
            {
                if let Some(state) = webview.try_state::<AppState>() {
                    commands::window::main_page_loading(state.inner());
                }
            }
        })
        .on_window_event(|window, event| match event {
            // The main window's close (the X, native or the custom titlebar's JS close()) follows the
            // close-behavior pref: hide to tray and keep running behind the icon, or quit. Minimize is
            // left to its normal behavior. The tray popup's own close is never intercepted.
            WindowEvent::CloseRequested { api, .. } if window.label() == "main" => {
                let app = window.app_handle();
                let close_to_tray = app
                    .try_state::<AppState>()
                    .map(|state| state.close_to_tray.load(Ordering::Relaxed))
                    .unwrap_or(false);
                if close_to_tray {
                    api.prevent_close();
                    let _ = window.hide();
                } else {
                    // Never let the raw close through: the tray and pop-out windows keep the process
                    // alive, so destroying main alone would strand a headless process. Route through
                    // the guard, which confirms a running job or else exits.
                    api.prevent_close();
                    commands::window::guarded_quit(app);
                }
            }
            // The pop-out widget's close (a native X or its own close button routing through hide)
            // hides rather than destroys, so re-summoning it later reuses the same window.
            WindowEvent::CloseRequested { api, .. } if window.label() == "nowplaying" => {
                api.prevent_close();
                let _ = window.hide();
            }
            // A main window coming back into focus is the cue to poll roots that cannot be watched.
            WindowEvent::Focused(true) if window.label() == "main" => {
                if let Some(state) = window.app_handle().try_state::<AppState>() {
                    let _ = state.library_sync.send(SyncCmd::Focus);
                }
            }
            // An OS theme change moves the resolved theme of a user who follows the system.
            WindowEvent::ThemeChanged(_) if window.label() == "main" => {
                if let Some(state) = window.app_handle().try_state::<AppState>() {
                    state
                        .plugins
                        .api()
                        .events()
                        .feed(plugins::api::events::Input::Ambient);
                }
            }
            // The popup dismisses itself when it loses focus, like a native popover.
            WindowEvent::Focused(false) if window.label() == "tray" => {
                let _ = window.hide();
                tray::stamp_hidden(window.app_handle());
            }
            _ => {}
        })
        .setup(|app| {
            // The index lives in the app data dir, never the music folder. Open it once on
            // launch and hand ownership to managed state.
            let data_dir = profile::app_data_dir(app.handle())?;
            std::fs::create_dir_all(&data_dir)?;
            let boot_log = bootlog::BootLog::new(data_dir.clone());
            boot_log.log_start();
            app.manage(boot_log);
            #[cfg(feature = "diagnostic")]
            if let Some(main) = app.get_webview_window("main") {
                main.open_devtools();
            }
            let db_path = data_dir.join("plisto.sqlite");
            let (mut conn, migration) = db::open_db_reporting(&db_path)?;
            app.state::<bootlog::BootLog>().log_migrate(&migration);

            // The version point is staged here, before anything below writes; the copy, the version
            // record and the daily checks run on a worker.
            commands::restore_points::start(&conn, &db_path, &app.state::<bootlog::BootLog>());

            // Fill any root's folded key left NULL by the migration, using the real normalize (SQL
            // lower() is ASCII-only and would break fold-parity). Idempotent, and cheap enough to
            // run inline before managed state takes the connection.
            db::fill_root_keys(&conn)?;

            // Seed the genre vocabulary from the pre-existing album-level genres, once, so export
            // output is unchanged after the per-track edit layer lands. Needs the real Unicode
            // case-fold (SQL lower() is ASCII-only), so it runs here like the root_key fill; a
            // settings marker makes it a no-op on every later launch.
            let now = std::time::SystemTime::now()
                .duration_since(std::time::UNIX_EPOCH)
                .map(|d| d.as_secs() as i64)
                .unwrap_or(0);
            db::backfill_genres_from_albums(&mut conn, now)?;

            // Writes to music files a crash left unfinished are settled before anything reads the
            // library; a root that does not answer keeps its rows for the scan to settle later.
            #[cfg(windows)]
            let write_recovery = {
                let mut found = WriteRecovery::default();
                let mut reach = file_writes::recover::reach_check();
                if let Err(e) =
                    file_writes::recover::recover_at_boot(&conn, now, &mut found, &mut reach)
                {
                    eprintln!("[file_writes] boot recovery failed: {e}");
                }
                if let Err(e) = file_writes::backups::expire(&conn, now, reach, || false) {
                    eprintln!("[file_writes] boot expiry failed: {e}");
                }
                found
            };
            #[cfg(not(windows))]
            let write_recovery = WriteRecovery::default();

            // Thumbnails and the full-res cover blobs cache beside the index, never in the music
            // folder. The webview reads thumbnails back through the asset protocol scoped here.
            let covers_dir = data_dir.join("covers");
            std::fs::create_dir_all(&covers_dir)?;
            std::fs::create_dir_all(covers::auto_dir(&covers_dir))?;
            // The configured scope names the regular app data folder only.
            if profile::dir().is_some() {
                app.asset_protocol_scope().allow_directory(&covers_dir, false)?;
                app.asset_protocol_scope()
                    .allow_directory(covers::auto_dir(&covers_dir), false)?;
            }

            let covers_in_flight = Arc::new(InFlightGuard::default());

            // Copy any imported cover picked before the full-res store existed into the store,
            // once, off the launch thread. The manifest is read here so no extra connection is
            // opened; the file work runs in the background and a missing or changed origin is
            // left for export to report.
            let pending = db::imported_full_res_origins(&conn).unwrap_or_default();
            if !pending.is_empty() {
                let covers_dir = covers_dir.clone();
                let guard = Arc::clone(&covers_in_flight);
                tauri::async_runtime::spawn_blocking(move || {
                    commands::covers::backfill_full_res(&covers_dir, &guard, &pending);
                });
            }

            // The resident player thread owns the audio output for the app's life. Spawn it before
            // managed state takes the Sender, seeding the shared snapshot the status command reads.
            // The Sender stays single-owned in AppState: dropping it at exit closes the channel and
            // ends the thread, so it must never be cloned elsewhere.
            let (player_tx, player_rx) = crossbeam_channel::unbounded::<audio::PlayerCmd>();
            let player_status = Arc::new(Mutex::new(audio::PlayerStatus::default()));
            // Mirrors the ordered queue track ids and block spans, written by the engine only on a
            // queue change so the id list stays off the frequent status snapshot.
            let player_queue = Arc::new(Mutex::new(audio::QueueMirror::default()));
            audio::engine::spawn(
                player_rx,
                Arc::clone(&player_status),
                Arc::clone(&player_queue),
                app.handle().clone(),
            );

            // Re-pin the persisted output device, if one was chosen. Absent or empty means follow the
            // system default, which the engine already does from its initial build, so nothing is
            // sent. Best-effort: a read failure leaves playback on the default.
            if let Ok(Some(name)) = db::get_setting(&conn, "output_device") {
                if !name.is_empty() {
                    let _ = player_tx.send(audio::PlayerCmd::SetOutputDevice(Some(name)));
                }
            }

            // Seed the EQ, preamp and levelling from the stored `sound` blob, so the first track after
            // launch plays through them without waiting for the webview. Absent or unreadable parses to
            // the bypassed default.
            let sound = sound_settings::parse(
                &db::get_setting(&conn, "sound")
                    .ok()
                    .flatten()
                    .unwrap_or_default(),
            );
            let levelling_on = sound.levelling != Levelling::Off;
            let _ = player_tx.send(audio::PlayerCmd::SetSound(sound));

            // Seed the close-behavior mirror from the kv before state is managed, like the device
            // read above. Absent means quit on close, the shipped default.
            let close_to_tray =
                db::get_setting(&conn, "closeToTray").ok().flatten().as_deref() == Some("1");
            // The keep-up-to-date mirror, seeded the same way. Absent means on.
            let keep_library_up_to_date = db::get_setting(&conn, "keepLibraryUpToDate")
                .ok()
                .flatten()
                .as_deref()
                != Some("0");
            let (sync_tx, sync_rx) = crossbeam_channel::unbounded::<SyncCmd>();

            // The automatic cover settings, seeded from the kv like the mirrors above.
            let auto_setting = |key: &str| db::get_setting(&conn, key).ok().flatten();
            let auto_settings = AutoSettings::from_values(
                auto_setting(covers::auto::SETTING_COVER_AUTO).as_deref(),
                auto_setting(covers::auto::SETTING_COVER_AUTO_STYLES).as_deref(),
                auto_setting(plugins::api::app::SETTING_LOCALE).as_deref(),
            );
            let (nudge_tx, nudge_rx) = crossbeam_channel::bounded::<()>(1);

            // The loudness worker measures only while levelling is on, so it starts from the `sound`
            // blob seeded into the player above.
            let (loudness_tx, loudness_rx) = crossbeam_channel::unbounded::<LoudnessCmd>();

            // Stash the file the OS cold-launched Plisto with, if any, for the frontend to pull on
            // mount. This stays the standalone tree signal - the pull tells the webview to render the
            // player - never the play trigger: the intake buffer below plays the batch, so the cold file
            // and any sibling forwards land in one queue. A pull is boot-race safe, where a setup-time
            // push could fire before the first render subscribes.
            let startup_argv: Vec<String> = std::env::args().collect();
            let startup_paths = startup::audio_paths_from_argv(&startup_argv);
            let startup_file = (!startup_paths.is_empty()).then(|| startup_paths.clone());

            // The plugin registry, read once and re-validated against the plugin folders. A bad file or
            // folder marks entries instead of failing the launch.
            let plugins = plugins::state::PluginsState::boot(
                &data_dir,
                env!("CARGO_PKG_VERSION"),
                std::process::id(),
                now,
            );
            let frames_enabled = plugins.enabled_set();
            // Native plugin processes: started on enable, stopped on disable, uninstall, update, exit and
            // when the runtime turns safe, supervised in between.
            #[cfg(windows)]
            {
                let link = Arc::new(plugins::native::link::TauriLink::new(app.handle().clone()));
                let native = Arc::new(plugins::native::NativeHost::new(data_dir.clone(), link));
                plugins.set_stopper(native.clone());
                plugins.set_starter(native.clone());
                let on_safe = native.clone();
                let streams = plugins.api().streams().clone();
                plugins.set_on_safe(Arc::new(move |view| {
                    streams.end_all(plugins::api::stream::Gone::SafeMode);
                    on_safe.on_runtime_safe(view);
                }));
                if let Err(e) = native.spawn_ticker() {
                    eprintln!("plugins: no supervisor thread: {e}");
                }
                app.manage(native);
            }

            app.manage(AppState {
                db: Mutex::new(conn),
                write_lane: tauri::async_runtime::Mutex::new(()),
                db_path,
                cancel: Arc::new(AtomicBool::new(false)),
                cancel_count: std::sync::atomic::AtomicU64::new(0),
                scan_holder: Mutex::new(None),
                scan_running: AtomicBool::new(false),
                bg_active: AtomicBool::new(false),
                bg_cancel: Arc::new(AtomicBool::new(false)),
                library_sync: sync_tx.clone(),
                library_sync_status: Mutex::new(LibrarySyncStatus::default()),
                keep_library_up_to_date: AtomicBool::new(keep_library_up_to_date),
                loudness: loudness_tx,
                covers_dir,
                covers_in_flight,
                auto_covers: Arc::new(AutoCoverState::new(auto_settings, nudge_tx)),
                export_cancel: Arc::new(AtomicBool::new(false)),
                export_running: AtomicBool::new(false),
                splice_cancel: Arc::new(AtomicBool::new(false)),
                splice_running: AtomicBool::new(false),
                playlist_export_cancel: Arc::new(AtomicBool::new(false)),
                playlist_export_running: AtomicBool::new(false),
                discovery_cancel: Arc::new(AtomicBool::new(false)),
                discovery_running: AtomicBool::new(false),
                file_write_running: AtomicBool::new(false),
                file_write_cancel: Arc::new(AtomicBool::new(false)),
                file_write_yield: AtomicBool::new(false),
                stamp_previews: Mutex::new(Vec::new()),
                unsaved_lyrics: AtomicBool::new(false),
                unsaved_edit: AtomicU8::new(0),
                lyrics_peaks_gen: std::sync::atomic::AtomicU64::new(0),
                write_recovery: Mutex::new(None),
                write_reported: Mutex::new(std::collections::HashSet::new()),
                export_status: Arc::new(Mutex::new(ExportStatus {
                    running: false,
                    progress: None,
                })),
                player: player_tx,
                player_status,
                player_queue,
                ad_hoc: Mutex::new(std::collections::HashMap::new()),
                close_to_tray: AtomicBool::new(close_to_tray),
                startup_file: Mutex::new(startup_file),
                startup_error: Mutex::new(None),
                frames_ready: AtomicBool::new(false),
                plugins,
            });
            // The launch report goes through the reported set like every later one.
            app.state::<AppState>().note_write_recovery(write_recovery);

            // Automatic cover requests reach the front end through the nudge thread; renders no item
            // wears now are pruned once.
            commands::auto_covers::spawn_nudges(app.handle().clone(), nudge_rx);
            commands::auto_covers::prune_at_boot(app.handle());

            // Plugin streams reach the engine, the stash and the windows through the managed state,
            // so the hub is connected once it exists.
            {
                let streams = app.state::<AppState>().streams().clone();
                let link = plugins::api::stream::TauriStreamLink::new(app.handle().clone());
                streams.attach(Arc::new(link));
                if let Err(e) = plugins::api::stream::spawn_watch(&streams) {
                    eprintln!("plugins: no stream watch thread: {e}");
                }
            }

            // App event topics for plugins: the hub reads the player and the settings through the
            // managed state, so it starts once that exists.
            if let Err(e) = plugins::api::events::spawn(app.handle()) {
                eprintln!("plugins: no event hub thread: {e}");
            }

            // Enabled native plugins start once state is managed, on their own thread since each
            // start reads its plugin folder. Only a running runtime starts them here; a held one
            // starts them when the boot is resolved. Read before any command can resolve it, so the
            // two never both start the same plugins.
            #[cfg(windows)]
            if app.state::<AppState>().plugins.runtime() == plugins::state::Runtime::Running {
                let handle = app.handle().clone();
                let _ = std::thread::Builder::new()
                    .name("plugin-boot".into())
                    .spawn(move || {
                        let native = handle.state::<Arc<plugins::native::NativeHost>>();
                        native.start_serving(&handle.state::<AppState>().plugins);
                    });
            }

            // Feed the cold-launch files into the same buffer the warm forwards push into, now that its
            // state is managed. A lone open plays after the short debounce; a multi-select's sibling
            // launches pile into the buffer first, so the whole burst plays as one queue. An empty launch
            // is a no-op. The batch plays from the backend, not the frontend, so the cold file never
            // races the forwards for the queue.
            intake::push(app.handle(), startup_paths);

            app.manage(commands::sandbox_check::SandboxCheck::default());
            app.manage(lyrics::cache::LyricsCache::default());

            // The tray icon and its popup toggle guard, once the state it reads is managed.
            app.manage(TrayState::default());
            tray::build_tray(app.handle())?;

            // Round the opaque pop-out widget's corners through DWM so it reads as a card, not a
            // square. Runs once at setup; a no-op off Windows.
            if let Some(widget) = app.get_webview_window("nowplaying") {
                tray::round_corners(&widget);
            }

            // Bind the OS media controls to the main window and start their coordinator, once state
            // and the window exist. Best-effort: a failure here leaves the app running without the
            // now-playing card. A no-op off Windows.
            smtc::init(app.handle());

            // Register the play-log listener that turns the engine's `player:played` emits into rows,
            // once state exists. A single Rust-side listener, so a listen counts once whatever webviews
            // are open.
            plays::init(app.handle());

            // Start the library sync once state and the roots it reads are in place. It owns the
            // watches and the background passes for the app's life.
            library_sync::spawn(app.handle().clone(), sync_rx, sync_tx);

            // Expire kept backups and sweep leftovers once an hour for the app's life.
            #[cfg(windows)]
            file_writes::backups::spawn(app.handle().clone());

            // Start the loudness worker on its own connection, once the state it reads is managed.
            loudness::spawn(app.handle().clone(), loudness_rx, levelling_on);

            // Plugin pages load into sandboxed frames in the main window only, answered by its own
            // request handler. No frame URL is handed out unless the handler is in place.
            #[cfg(windows)]
            if let Some(main) = app.get_webview_window("main") {
                let handle = app.handle().clone();
                let app_data = data_dir.clone();
                let _ = main.with_webview(move |pw| {
                    let installed = plugins::frame_host_win::install(
                        &pw,
                        handle.clone(),
                        app_data,
                        frames_enabled,
                    );
                    if let Err(e) = &installed {
                        eprintln!("plugin frames unavailable: {e}");
                    }
                    handle
                        .state::<AppState>()
                        .frames_ready
                        .store(installed.is_ok(), Ordering::SeqCst);
                });
            }

            Ok(())
        })
        .invoke_handler(tauri::generate_handler![
            app_info,
            commands::scan_workspace,
            commands::cancel_scan,
            commands::list_tracks,
            commands::get_tracks_by_ids,
            commands::library_sync::rescan_library,
            commands::library_sync::get_library_sync_status,
            commands::settings::workspace_root,
            commands::settings::get_setting,
            commands::settings::set_setting,
            commands::settings::open_default_apps_settings,
            commands::covers::read_cover,
            commands::covers::read_cover_palette,
            commands::album_covers::album_covers,
            commands::track_covers::track_covers,
            commands::covers::album_cover_palette,
            commands::covers::playlist_cover,
            commands::covers::list_cover_candidates,
            commands::covers::import_folder_cover,
            commands::covers::import_folder_cover_by_path,
            commands::covers::image_thumb,
            commands::covers::remove_folder_cover,
            commands::covers::import_track_cover,
            commands::covers::remove_track_cover,
            commands::covers::save_track_cover,
            commands::covers::track_cover_ext,
            commands::cover_library::import_library_cover,
            commands::cover_library::set_cover_binding,
            commands::cover_library::cover_state,
            commands::auto_covers::take_auto_cover_requests,
            commands::auto_covers::store_auto_cover_render,
            commands::auto_covers::coverless_summary,
            commands::auto_covers::auto_only_export,
            commands::discovery::discover_library_images,
            commands::discovery::cancel_discovery,
            commands::duplicates::dismiss_duplicates,
            commands::duplicates::undismiss_duplicates,
            commands::duplicates::list_duplicate_dismissals,
            commands::duplicates::merge_duplicates,
            commands::duplicates::undo_merge_duplicates,
            commands::album_twins::dismiss_album_twins,
            commands::album_twins::undismiss_album_twins,
            commands::album_twins::list_album_twin_dismissals,
            commands::album_twins::preview_album_merges,
            commands::album_twins::album_merge_export_notes,
            commands::album_twins::merge_albums,
            commands::album_twins::undo_merge_albums,
            commands::organize::create_album,
            commands::organize::create_single,
            commands::organize::create_albums_from_tags,
            commands::organize::revert_albums_from_tags,
            commands::organize::reapply_albums_from_tags,
            commands::organize::delete_album,
            commands::organize::add_tracks_to_album,
            commands::organize::remove_tracks_from_album,
            commands::organize::set_member_placement,
            commands::organize::set_album_layout,
            commands::organize::set_album_fields,
            commands::organize::set_track_overrides,
            commands::organize::set_track_edit,
            commands::organize::get_track_edit,
            commands::organize::get_track_display,
            commands::organize::set_album_cover,
            commands::organize::remove_album_cover,
            commands::organize::set_track_keep_own_cover,
            commands::organize::load_organization,
            commands::organize::list_genres,
            commands::organize::create_genre,
            commands::organize::rename_genre,
            commands::organize::delete_genre,
            commands::organize::genre_removal_impact,
            commands::organize::merge_genres,
            commands::genres::preview_genre_change,
            commands::genres::apply_genre_change,
            commands::organize::set_track_genres,
            commands::organize::add_album_genre,
            commands::organize::remove_album_genre,
            commands::organize::apply_album_fields_to_members,
            commands::playlists::load_playlists,
            commands::playlists::create_playlist,
            commands::playlists::rename_playlist,
            commands::playlists::delete_playlist,
            commands::playlists::add_tracks_to_playlist,
            commands::playlists::add_albums_to_playlist,
            commands::playlists::set_playlist_entry_keep_order,
            commands::playlists::unpack_playlist_album_entry,
            commands::playlists::remove_playlist_slots,
            commands::playlists::set_playlist_order,
            commands::playlists::set_playlist_description,
            commands::playlists::set_playlist_cover,
            commands::playlists::remove_playlist_cover,
            commands::home_pins::list_pins,
            commands::home_pins::create_pin,
            commands::home_pins::create_pin_from_playlist,
            commands::home_pins::rename_pin,
            commands::home_pins::delete_pin,
            commands::home_pins::add_pin_tracks,
            commands::home_pins::add_pin_albums,
            commands::home_pins::add_playlist_to_pin,
            commands::home_pins::remove_pin_items,
            commands::home_pins::restore_pin_items,
            commands::home_pins::reorder_pin,
            commands::export::export_library,
            commands::export::cancel_export,
            commands::export::export_template_preview,
            commands::export::validate_export_destination,
            commands::export::destination_present,
            commands::export::file_present,
            commands::export::get_export_status,
            commands::export::pick_device_folder,
            commands::export::check_device,
            commands::export::export_changes,
            commands::export::adopt_export_destination,
            commands::playlist_export::export_playlist_m3u,
            commands::playlist_export::export_playlist_rich_m3u8,
            commands::playlist_export::export_playlist_folder,
            commands::playlist_export::export_playlist_mimic_album,
            commands::playlist_export::cancel_playlist_export,
            commands::extract::extract_preview,
            commands::extract::extract_apply,
            commands::file_writes::take_file_write_recovery,
            commands::file_writes::last_file_write,
            commands::file_writes::pending_writes,
            commands::file_writes::write_formats,
            commands::bulk_edit::bulk_edit_tracks,
            commands::bulk_edit::apply_track_titles,
            commands::roots::list_roots,
            commands::roots::add_root,
            commands::roots::remove_root,
            commands::roots::rescan_root,
            commands::roots::rescan_all,
            commands::roots::root_removal_impact,
            commands::scan_issues::scan_issues_list,
            commands::scan_issues::scan_issues_count,
            commands::scan_issues::scan_issues_retry,
            commands::scan_issues::scan_issues_text,
            commands::scan_issues::scan_issues_clear,
            commands::scan_issues::scan_issues_open_log,
            commands::diagnostics::log_boot_read,
            commands::relocate::relink_candidates,
            commands::relocate::preview_relocate,
            commands::relocate::relocate_root,
            commands::locate_folder::preview_locate_folder,
            commands::locate_folder::locate_folder,
            commands::missing::remove_missing_tracks,
            commands::restore_points::take_point_before,
            commands::restore::list_restore_points,
            commands::restore::plan_restore,
            commands::restore::restore_from_point,
            commands::loudness::loudness_coverage,
            commands::lyrics::lyrics_for_track,
            commands::lyrics_peaks::lyrics_peaks,
            commands::lyrics::lyrics_sources,
            #[cfg(windows)]
            commands::lyrics_write::lyrics_save,
            #[cfg(windows)]
            commands::lyrics_write::lyrics_undo,
            #[cfg(windows)]
            commands::lyrics_write::lyrics_shift,
            commands::window::show_main_window,
            commands::window::quit_app,
            commands::window::confirm_quit,
            commands::window::set_unsaved_lyrics,
            commands::window::set_unsaved_edit,
            commands::window::toggle_now_playing_widget,
            commands::window::hide_now_playing_widget,
            commands::window::settle_now_playing_widget,
            commands::player::player_play_tracks,
            commands::player::player_play_tracks_at,
            commands::player::player_load,
            commands::player::player_play_file,
            commands::player::player_play_files,
            commands::player::player_enqueue_files,
            commands::player::get_startup_file,
            commands::player::get_startup_error,
            commands::player::player_preview,
            commands::player::player_preview_fade,
            commands::player::player_preview_stop,
            commands::player::player_restore_library,
            commands::player::player_toggle,
            commands::player::player_pause,
            commands::player::player_resume,
            commands::player::player_stop,
            commands::player::player_end_preview,
            commands::player::player_next,
            commands::player::player_prev,
            commands::player::player_jump,
            commands::player::player_enqueue,
            commands::player::player_play_next,
            commands::player::player_move_queue_item,
            commands::player::player_remove_queue_item,
            commands::player::player_seek,
            commands::player::player_set_volume,
            commands::player::player_set_repeat,
            commands::player::player_set_shuffle,
            commands::player::player_wind_down,
            commands::player::get_player_status,
            commands::player::get_player_queue_state,
            commands::player::list_output_devices,
            commands::player::player_set_output_device,
            commands::player::player_set_fine_spectrum,
            commands::player::player_set_screen,
            commands::player_wave::player_set_waveform,
            commands::player::player_clear_parked,
            commands::stream::get_stream_now,
            commands::plays::reset_play_history,
            commands::plays::get_recently_played,
            commands::plays::get_most_played,
            commands::plays::get_recently_played_rows,
            commands::plays::get_most_played_rows,
            commands::plays::get_rediscover_rows,
            commands::plays::get_play_timeline,
            commands::year::get_year_review,
            commands::year::get_year_list,
            commands::year::get_album_last_played,
            commands::album_back::get_album_history,
            commands::album_back::get_album_credits,
            commands::album_notes::get_album_note,
            commands::album_notes::set_album_note,
            commands::year::get_on_this_day,
            commands::year::read_album_cover_bytes,
            commands::year::save_year_image,
            commands::splice::splice_run,
            commands::splice::splice_cancel,
            commands::splice::splice_analyze,
            commands::splice::splice_detect_silence,
            commands::splice::splice_parse_cue,
            #[cfg(windows)]
            commands::trim_replace::trim_replace,
            #[cfg(windows)]
            commands::trim_replace::trim_replace_cancel,
            #[cfg(windows)]
            commands::trim_replace::trim_replace_plan,
            #[cfg(windows)]
            commands::trim_replace::trim_undo,
            #[cfg(windows)]
            commands::kept_backups::kept_backups_list,
            #[cfg(windows)]
            commands::kept_backups::kept_backup_discard,
            #[cfg(windows)]
            commands::kept_backups::kept_backups_discard_all,
            #[cfg(windows)]
            commands::kept_backups::kept_backups_put_back,
            #[cfg(windows)]
            commands::kept_backups::kept_backups_discard_batch,
            #[cfg(windows)]
            commands::stamp::stamp_differ_count,
            #[cfg(windows)]
            commands::stamp::stamp_preview,
            #[cfg(windows)]
            commands::stamp::stamp_run,
            #[cfg(windows)]
            commands::stamp::stamp_cancel,
            #[cfg(windows)]
            commands::stamp::stamp_retry,
            #[cfg(windows)]
            commands::stamp::stamp_undo,
            commands::visualizer::get_visualizer_defaults,
            commands::visualizer::set_album_visualizer,
            commands::visualizer::set_track_visualizer,
            commands::ratings::set_track_stars,
            commands::ratings::set_track_favourite,
            commands::ratings::restore_track_ratings,
            commands::ratings::get_track_rating,
            commands::plugins::plugin_frame_url,
            commands::plugin_vis::plugin_vis_url,
            commands::plugin_vis::plugin_vis_shown,
            commands::plugin_vis::plugin_vis_marks,
            commands::plugin_vis::plugin_vis_mark,
            commands::plugin_vis::plugin_vis_clear_mark,
            commands::plugin_vis::plugin_vis_trial_begin,
            commands::plugin_vis::plugin_vis_trial_end,
            commands::plugin_vis::plugin_vis_thumb_put,
            commands::plugin_vis::plugin_vis_thumb_get,
            commands::plugin_vis_record::plugin_vis_record_save,
            commands::plugins::plugins_list,
            commands::plugins::plugins_boot_state,
            commands::plugins::plugins_resolve_boot,
            commands::plugins::plugins_restart,
            commands::plugins::plugins_shutdown_for_update,
            commands::plugins::plugins_resume_after_update,
            commands::plugins::plugin_inspect,
            commands::plugins::plugin_install,
            commands::plugins::plugin_discard,
            commands::plugins::plugin_inbox,
            commands::plugins::plugin_enable,
            commands::plugins::plugin_disable,
            commands::plugins::plugin_update,
            commands::plugins::plugin_uninstall,
            commands::plugins::plugin_approve,
            commands::plugins::plugin_set_sidebar_collapsed,
            commands::plugins::plugin_icon,
            commands::plugins::plugin_staged_icon,
            commands::plugins::plugin_inbox_path,
            commands::plugins::plugin_data_size,
            commands::plugin_dev::plugins_dev_mode,
            commands::plugin_dev::plugin_set_dev_mode,
            commands::plugin_dev::plugin_reload,
            commands::plugin_dev::plugin_log_tail,
            commands::plugin_call::plugin_call,
            commands::plugin_call::plugin_page_state,
            commands::plugin_events::plugin_library_changed,
            commands::plugin_fetch::plugin_fetch,
            commands::plugin_fetch::plugin_net_log,
            commands::plugin_fetch::plugin_net_environment,
            commands::plugin_ui::plugin_ui_answer,
            commands::plugin_ui::plugin_ui_pending,
            commands::plugin_ui::plugin_sidebar_state,
            commands::plugin_ui::plugin_sidebar_input,
            commands::plugin_ui::plugin_frame_event,
            commands::sandbox_check::sandbox_check_open,
            commands::sandbox_check::sandbox_check_close,
            #[cfg(all(windows, debug_assertions))]
            commands::probes::capture::probe_capture,
            #[cfg(all(windows, debug_assertions))]
            commands::probes::processes::probe_processes,
            #[cfg(all(windows, debug_assertions))]
            commands::probes::processes::probe_cpu,
            #[cfg(all(windows, debug_assertions))]
            commands::probes::processes::probe_memory,
            #[cfg(all(windows, debug_assertions))]
            commands::probes::processes::probe_terminate,
            #[cfg(all(windows, debug_assertions))]
            commands::probes::processes::probe_gpu_crash,
            #[cfg(all(windows, debug_assertions))]
            commands::probes::emit::probe_emit_burst,
            #[cfg(debug_assertions)]
            commands::probes::probe_host_log,
            #[cfg(windows)]
            commands::plugin_status::plugin_statuses,
            #[cfg(windows)]
            commands::plugin_status::plugin_takeover_release,
            #[cfg(windows)]
            commands::plugin_status::plugin_restart
        ])
        .build(context)
        .expect("error while running tauri application")
        .run(|app, event| {
            // Every quit funnels through app.exit(0), which fires RunEvent::Exit. Tear the OS media
            // controls down here so the now-playing overlay does not ghost after the process ends,
            // and stop the library sync, cutting short any pass it is running.
            if let tauri::RunEvent::Exit = event {
                tear_down(app);
                // A clean exit removes the session marker; a crash or a kill leaves it behind.
                if let Ok(dir) = profile::app_data_dir(app) {
                    plugins::session::clear(&dir);
                }
            }
        });
}

/// Stops every native plugin process. A plugin stream ends first, cancelling its decode helper, and
/// Plisto's own output is restored before any child is stopped. `leaving` ends restarts, new starts
/// and new streams for good, so nothing starts again while the rest stop. Without it starts and
/// streams are only held, and `plugins_resume_after_update` lets the plugins run again.
pub(crate) fn stop_plugins(app: &tauri::AppHandle, leaving: bool) {
    if let Some(state) = app.try_state::<AppState>() {
        if leaving {
            state.streams().close();
        } else {
            state.streams().hold();
        }
    }
    #[cfg(windows)]
    if let Some(native) = app.try_state::<Arc<plugins::native::NativeHost>>() {
        if leaving {
            native.begin_exit();
        } else {
            native.hold_starts();
        }
        native.release_takeover(plugins::native::TakeoverReason::Stopped);
        native.shutdown_all();
    }
    #[cfg(not(windows))]
    let _ = (app, leaving);
}

/// Everything the app ends before it goes: the OS media controls, so the now-playing overlay does not
/// ghost, every plugin process, and the library sync, cutting short any pass. Runs on exit and before
/// a relaunch; the session marker is left to the caller.
pub(crate) fn tear_down(app: &tauri::AppHandle) {
    smtc::teardown(app);
    stop_plugins(app, true);
    if let Some(state) = app.try_state::<AppState>() {
        state.bg_cancel.store(true, Ordering::SeqCst);
        let _ = state.library_sync.send(SyncCmd::Shutdown);
    }
}
