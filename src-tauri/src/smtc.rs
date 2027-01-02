/*
 * The Windows System Media Transport Controls bridge. It ties the resident player to the OS
 * now-playing surface both ways: the media keys route transport back into the engine, and every real
 * playback transition pushes title, artist and cover out to the lock-screen and flyout card. The
 * controls bind to the main window's HWND, which only hides and never closes, so the binding holds
 * while audio plays behind the tray. A dedicated `plisto-smtc` thread owns the WinRT handles and diffs
 * each transition against the last, so the frequent position ticks never touch the OS. A seated plugin
 * stream takes the card over from `player:stream`: its text, status and skip buttons come from the
 * stream's snapshot, and its rev refreshes the card without a track change. A card pushed without a cover
 * is pushed again when an automatic cover render lands, since it may be the one it lacked. All
 * best-effort: a failed WinRT call logs and the app plays on. Non-Windows gets no-op stubs.
 */

/// Initializes the OS media controls and starts the coordinator. Called at the tail of setup, once
/// managed state and the main window exist. Best-effort: any failure leaves the app running without
/// the now-playing card. A no-op off Windows.
#[cfg(windows)]
pub fn init(app: &tauri::AppHandle) {
    win::init(app);
}

#[cfg(not(windows))]
pub fn init(_app: &tauri::AppHandle) {}

/// Tears the OS media controls down at app exit: disables them and empties the card, so the overlay
/// does not ghost after the process ends. Hooked into the RunEvent::Exit arm. A no-op off Windows.
#[cfg(windows)]
pub fn teardown(app: &tauri::AppHandle) {
    win::teardown(app);
}

#[cfg(not(windows))]
pub fn teardown(_app: &tauri::AppHandle) {}

#[cfg(windows)]
mod win {
    use std::sync::mpsc::{self, Receiver, Sender};

    use tauri::{AppHandle, Listener, Manager};
    use windows::core::{Result, HSTRING};
    use windows::Foundation::TypedEventHandler;
    use windows::Media::{
        MediaPlaybackStatus, MediaPlaybackType, SystemMediaTransportControls,
        SystemMediaTransportControlsButton, SystemMediaTransportControlsButtonPressedEventArgs,
        SystemMediaTransportControlsDisplayUpdater,
    };
    use windows::Storage::Streams::RandomAccessStreamReference;
    use windows::Storage::StorageFile;
    use windows::Win32::Foundation::HWND;
    use windows::Win32::System::Com::{CoInitializeEx, COINIT_MULTITHREADED};
    use windows::Win32::System::WinRT::ISystemMediaTransportControlsInterop;

    use crate::audio::PlayerCmd;
    use crate::state::AppState;

    mod card;
    use card::{plan, seated, stream_lines, CardKey, Metadata, StreamCard};

    /// Kept in managed state so the exit teardown can reach the controls from the main thread. The
    /// WinRT handle is agile, so this clone and the coordinator's own clone name one OS object.
    struct SmtcState {
        controls: SystemMediaTransportControls,
    }

    /// One input forwarded from an event listener to the coordinator. The coordinator keeps the latest
    /// of each kind and resolves the title, artist and cover itself.
    enum Input {
        Status { track_id: Option<i64>, playing: bool },
        Stream(Option<StreamCard>),
        CoverReady,
    }

    /// The fields of `player:status` the card reads. serde ignores the rest of the snapshot.
    #[derive(serde::Deserialize)]
    struct StatusPayload {
        track_id: Option<i64>,
        playing: bool,
    }

    /// Binds the controls to the main window, wires the media keys back into the engine, and starts
    /// the coordinator that pushes state out. Every step is fallible and swallowed: a first failure
    /// returns early and the app runs without the OS card.
    pub fn init(app: &AppHandle) {
        if let Err(e) = try_init(app) {
            // Best-effort surface: a missing OS card is not a notice the user acts on, so it logs
            // rather than riding player:error, which is reserved for file and output failures.
            eprintln!("media controls unavailable: {e}");
        }
    }

    /// The fallible body of init, so a `?` short-circuits the whole wiring on the first WinRT error.
    fn try_init(app: &AppHandle) -> Result<()> {
        let controls = controls_for_main_window(app)?;

        // Advertise the transport the card offers and enable it. The buttons enabled here are the
        // ones the ButtonPressed handler maps; the rest stay dark.
        controls.SetIsEnabled(true)?;
        controls.SetIsPlayEnabled(true)?;
        controls.SetIsPauseEnabled(true)?;
        controls.SetIsNextEnabled(true)?;
        controls.SetIsPreviousEnabled(true)?;
        controls.SetIsStopEnabled(true)?;

        register_buttons(app, &controls)?;

        // The coordinator owns its own clone of the controls and the display updater; the exit
        // teardown reaches the controls through managed state.
        let updater = controls.DisplayUpdater()?;
        let (tx, rx) = mpsc::channel::<Input>();
        spawn_coordinator(app.clone(), controls.clone(), updater, rx);
        register_listeners(app, tx);

        app.manage(SmtcState { controls });
        Ok(())
    }

    /// Obtains the OS media controls bound to the main window's HWND, the same handle tray rounding
    /// uses. Tauri hands back a windows-0.61 HWND while this binding is windows-0.58, so the raw
    /// pointer is rewrapped, exactly as round_corners does.
    fn controls_for_main_window(app: &AppHandle) -> Result<SystemMediaTransportControls> {
        let window = app
            .get_webview_window("main")
            .ok_or_else(windows::core::Error::from_win32)?;
        let handle = window
            .hwnd()
            .map_err(|_| windows::core::Error::from_win32())?;
        let hwnd = HWND(handle.0);
        let interop: ISystemMediaTransportControlsInterop =
            windows::core::factory::<SystemMediaTransportControls, ISystemMediaTransportControlsInterop>()?;
        unsafe { interop.GetForWindow(hwnd) }
    }

    /// Registers the ButtonPressed handler once. It runs on the owning window's message loop, so it
    /// only maps the button to a transport command and hands it to the engine over the single player
    /// Sender, borrowed through managed state and never cloned or stored. The registration token is
    /// dropped: the handler stays live until the controls are disabled at exit.
    fn register_buttons(app: &AppHandle, controls: &SystemMediaTransportControls) -> Result<()> {
        let app = app.clone();
        let handler = TypedEventHandler::<
            SystemMediaTransportControls,
            SystemMediaTransportControlsButtonPressedEventArgs,
        >::new(move |_sender, args| {
            if let Some(args) = args.as_ref() {
                if let Some(cmd) = args.Button().ok().and_then(button_command) {
                    if let Some(state) = app.try_state::<AppState>() {
                        let _ = state.player.send(cmd);
                    }
                }
            }
            Ok(())
        });
        controls.ButtonPressed(&handler)?;
        Ok(())
    }

    /// Maps an OS transport button to a player command. Play and Pause both toggle - the engine holds
    /// the real play/pause state - while Next, Previous and Stop map straight across. Any other button
    /// (fast-forward, channel up, ...) is left unhandled.
    fn button_command(button: SystemMediaTransportControlsButton) -> Option<PlayerCmd> {
        match button {
            SystemMediaTransportControlsButton::Play
            | SystemMediaTransportControlsButton::Pause => Some(PlayerCmd::TogglePlay),
            SystemMediaTransportControlsButton::Next => Some(PlayerCmd::Next),
            SystemMediaTransportControlsButton::Previous => Some(PlayerCmd::Prev),
            SystemMediaTransportControlsButton::Stop => Some(PlayerCmd::Stop),
            _ => None,
        }
    }

    /// Listens for `player:status` and `player:stream` and forwards them to the coordinator. Kept
    /// trivial: it parses the fields the card needs and sends them on every event, leaving the diff to
    /// the coordinator so a torn or stale channel never blocks Tauri's event delivery, and no plugin or
    /// hub lock is taken on this thread.
    fn register_listeners(app: &AppHandle, tx: Sender<Input>) {
        let status_tx = tx.clone();
        app.listen("player:status", move |event| {
            if let Ok(status) = serde_json::from_str::<StatusPayload>(event.payload()) {
                let _ = status_tx.send(Input::Status {
                    track_id: status.track_id,
                    playing: status.playing,
                });
            }
        });
        let stream_tx = tx.clone();
        app.listen("player:stream", move |event| {
            if let Ok(stream) = serde_json::from_str::<Option<StreamCard>>(event.payload()) {
                let _ = stream_tx.send(Input::Stream(stream));
            }
        });
        // The engine reports only changes, so the state it is already in is read once.
        if let Some(state) = app.try_state::<AppState>() {
            if let Ok(status) = state.player_status.lock() {
                let _ = tx.send(Input::Status {
                    track_id: status.track_id,
                    playing: status.playing,
                });
            }
        }
        app.listen(crate::commands::auto_covers::READY_EVENT, move |_| {
            let _ = tx.send(Input::CoverReady);
        });
    }

    /// Starts the `plisto-smtc` coordinator thread. It owns the WinRT handles and services transitions
    /// off the channel, so the WinRT and cover-decode work never rides the player thread or the Tauri
    /// event loop. A daemon like the player thread: it ends when every Sender drops at exit.
    fn spawn_coordinator(
        app: AppHandle,
        controls: SystemMediaTransportControls,
        updater: SystemMediaTransportControlsDisplayUpdater,
        rx: Receiver<Input>,
    ) {
        let _ = std::thread::Builder::new()
            .name("plisto-smtc".to_string())
            .spawn(move || coordinator(app, controls, updater, rx));
    }

    /// The coordinator body. Initializes an MTA so the thumbnail's async file open blocks cleanly
    /// without a message pump, then diffs each input against the last seen `(track_id, playing, rev)`:
    /// a change sets the playback status and the Next and Previous buttons, and a change in the track
    /// id or the stream's rev refreshes the title, artist, album and cover (or empties the card on
    /// stop). Nothing else touches the OS.
    fn coordinator(
        app: AppHandle,
        controls: SystemMediaTransportControls,
        updater: SystemMediaTransportControlsDisplayUpdater,
        rx: Receiver<Input>,
    ) {
        // COINIT_MULTITHREADED, not the STA the shell picker uses: on an MTA thread the thumbnail's
        // IAsyncOperation::get blocks until the file opens instead of deadlocking for want of a pump.
        unsafe {
            let _ = CoInitializeEx(None, COINIT_MULTITHREADED);
        }

        let mut last: Option<CardKey> = None;
        let mut status = (None, false);
        let mut stream: Option<StreamCard> = None;
        let mut ended: Option<i64> = None;
        // Set while the card on show was pushed without a cover.
        let mut coverless = false;
        while let Ok(input) = rx.recv() {
            match input {
                Input::Status { track_id, playing } => status = (track_id, playing),
                Input::CoverReady => {
                    if let (true, Some(id)) = (coverless, last.and_then(|key| key.track_id)) {
                        let card = seated(Some(id), stream.as_ref());
                        coverless = !push_metadata(&app, &updater, id, card).unwrap_or(true);
                    }
                    continue;
                }
                Input::Stream(card) => {
                    ended = match (&stream, &card) {
                        (Some(old), None) => Some(old.item),
                        (_, None) => ended,
                        (_, Some(_)) => None,
                    };
                    stream = card;
                }
            }
            let Some(plan) = plan(last, status.0, status.1, stream.as_ref(), ended) else {
                continue;
            };
            let _ = controls.SetPlaybackStatus(plan.status);
            let _ = controls.SetIsNextEnabled(plan.next);
            let _ = controls.SetIsPreviousEnabled(plan.prev);
            match (plan.metadata, plan.key.track_id) {
                (Metadata::Refresh, Some(id)) => {
                    let card = seated(Some(id), stream.as_ref());
                    coverless = !push_metadata(&app, &updater, id, card).unwrap_or(true);
                }
                (Metadata::Clear, _) => {
                    coverless = false;
                    let _ = clear_card(&updater);
                }
                _ => {}
            }
            last = Some(plan.key);
        }
    }

    /// Pushes the card's metadata for `track_id`: its title, artist and cover art, plus the album for
    /// a seated stream. Resolves the display fields and cover under the DB lock, then writes them to
    /// the updater. A track with no art clears the thumbnail via the reset, so a previous cover never
    /// lingers. True when the card shows a cover.
    fn push_metadata(
        app: &AppHandle,
        updater: &SystemMediaTransportControlsDisplayUpdater,
        track_id: i64,
        stream: Option<&StreamCard>,
    ) -> Result<bool> {
        let (title, artist, cover) = resolve_display(app, track_id);
        let (title, artist) = stream.map_or((title, artist), stream_lines);
        let album = stream.and_then(|card| card.album.clone());

        // ClearAll resets every field, including the last track's thumbnail, so the branches below
        // only set what this track has.
        updater.ClearAll()?;
        updater.SetType(MediaPlaybackType::Music)?;
        let music = updater.MusicProperties()?;
        music.SetTitle(&HSTRING::from(title))?;
        music.SetArtist(&HSTRING::from(artist))?;
        if let Some(album) = album {
            music.SetAlbumTitle(&HSTRING::from(album))?;
        }
        let mut shown = false;
        if let Some(path) = cover {
            if let Ok(reference) = thumbnail_reference(&path) {
                updater.SetThumbnail(&reference)?;
                shown = true;
            }
        }
        updater.Update()?;
        Ok(shown)
    }

    /// Empties the card: ClearAll drops the title, artist and thumbnail, and Update pushes the empty
    /// state so the OS overlay shows nothing rather than the last track's art. Paired with a Stopped
    /// playback status on the stop / no-track transition.
    fn clear_card(updater: &SystemMediaTransportControlsDisplayUpdater) -> Result<()> {
        updater.ClearAll()?;
        updater.Update()
    }

    /// Resolves the card's title, artist and cover file for the current track. The cover resolve drops
    /// the index lock before any embedded/adjacent decode, so the decode never holds it, and runs here
    /// on the coordinator thread, never the player thread. A missing display row leaves empty strings
    /// and no cover. An ad-hoc track (a negative id) resolves from the stash instead of the DB, its
    /// cover already cached to disk when the file opened.
    fn resolve_display(app: &AppHandle, track_id: i64) -> (String, String, Option<String>) {
        let Some(state) = app.try_state::<AppState>() else {
            return (String::new(), String::new(), None);
        };
        if crate::adhoc::is_ad_hoc(track_id) {
            return resolve_ad_hoc_display(state.inner(), track_id);
        }
        let display = state
            .db
            .lock()
            .ok()
            .and_then(|conn| crate::db::get_track_display(&conn, track_id).ok());
        let cover = crate::commands::covers::resolve_cover_file(state.inner(), track_id);
        let (title, artist) = match display {
            Some(d) => (d.title.unwrap_or_default(), d.artist.unwrap_or_default()),
            None => (String::new(), String::new()),
        };
        (title, artist, cover)
    }

    /// Resolves the card for an ad-hoc track from the stash: its title and artist under a short map
    /// lock, then its cover file by the same warm-cache path read_cover uses. A missing entry leaves
    /// empty strings and no cover. No decode and no DB lock - the file's art was cached when it opened.
    fn resolve_ad_hoc_display(state: &AppState, track_id: i64) -> (String, String, Option<String>) {
        let (title, artist) = state
            .ad_hoc
            .lock()
            .ok()
            .and_then(|stash| {
                stash
                    .get(&track_id)
                    .map(|track| (track.title.clone(), track.artist.clone().unwrap_or_default()))
            })
            .unwrap_or_default();
        let cover = crate::commands::covers::resolve_ad_hoc_cover_file(state, track_id);
        (title, artist, cover)
    }

    /// Builds a thumbnail stream reference from an on-disk image path. The async file open blocks on
    /// the MTA coordinator thread. Errors (a since-deleted cache file, an unreadable path) bubble up
    /// so the caller leaves the thumbnail unset rather than failing the whole metadata push.
    fn thumbnail_reference(path: &str) -> Result<RandomAccessStreamReference> {
        let file = StorageFile::GetFileFromPathAsync(&HSTRING::from(path))?.get()?;
        RandomAccessStreamReference::CreateFromFile(&file)
    }

    /// Disables the controls and empties the card at exit, so the OS overlay does not linger after the
    /// process ends. Best-effort and reachable only while the controls are still managed.
    pub fn teardown(app: &AppHandle) {
        if let Some(state) = app.try_state::<SmtcState>() {
            let _ = state.controls.SetPlaybackStatus(MediaPlaybackStatus::Closed);
            if let Ok(updater) = state.controls.DisplayUpdater() {
                let _ = clear_card(&updater);
            }
            let _ = state.controls.SetIsEnabled(false);
        }
    }

    #[cfg(test)]
    mod tests {
        use super::*;
        use crate::adhoc::{next_ad_hoc_id, AdHocTrack};

        #[test]
        fn resolve_ad_hoc_display_reads_the_stash() {
            let state = AppState::for_test(crate::db::open_in_memory().unwrap(), std::env::temp_dir());
            let id = next_ad_hoc_id();
            state.ad_hoc.lock().unwrap().insert(
                id,
                AdHocTrack {
                    title: "Ad Hoc".to_string(),
                    artist: Some("Artist".to_string()),
                    cover: None,
                    path: None,
                    lyrics: None,
                },
            );

            let (title, artist, cover) = resolve_ad_hoc_display(&state, id);
            assert_eq!(title, "Ad Hoc");
            assert_eq!(artist, "Artist");
            assert!(cover.is_none(), "no stashed cover means no thumbnail path");
        }
    }
}
