/*
 * The shared, framework-free audio core. Two consumers lean on it at two drain rates: the realtime
 * player pulls packets incrementally as it plays, and the splicer drains a whole file to compute
 * waveform peaks and silence spans. Only `decode` touches symphonia; `peaks` and `silence` are pure
 * functions over interleaved f32 PCM, so they test on synthetic buffers with no decoder and no device.
 */

// Not every item of this core's public surface and convenience re-exports is used in-crate. Allow it
// across the module rather than mark each item.
#![allow(dead_code, unused_imports)]

// -- Library Imports --
use std::io;
use std::path::PathBuf;
use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::{Arc, LazyLock};

use serde::{Deserialize, Serialize};

use crate::sound_settings::SoundSettings;

// -- Module Declarations --
pub mod decode;
mod dsp;
pub mod engine;
mod envelope;
pub mod feed;
pub mod flac_frames;
pub mod levelling;
pub mod peaks;
mod queue;
pub mod silence;
mod source;
pub mod spectrum;
pub mod stream;
mod tap;
mod tap_map;

// -- Re-exports --
pub use decode::{DecodeError, Decoder};
pub use envelope::Envelope;
pub use dsp::gain::{album_gain_db, track_gain_db, AlbumMember, GainInputs};
pub use levelling::{AlbumSlot, Level};
pub use feed::{FeedCause, FeedConsumer, FeedEvent, FeedHub, FeedSource, FeedState, Transport};
pub use peaks::{compute_peaks, Peak, PeakAccumulator};
pub(crate) use queue::{index_of_id, preload_target};
pub use silence::{find_silence, SilenceDetector, SilenceSpan};

/// The event the engine emits when the queue changes, listened to by the plugin events hub.
pub const EVENT_QUEUE_STATE: &str = "player:queue_state";

// ---- Audio feed for out-of-process readers ----

static FEED: LazyLock<FeedHub> = LazyLock::new(FeedHub::new);

/// The process's one feed hub. The engine takes its tap slot at spawn and publishes through it.
pub(crate) fn feed_hub() -> &'static FeedHub {
    &FEED
}

/// Attaches a feed consumer: a receiver of playback snapshots and, with `tap`, the name of the tap
/// mapping to open. Any thread but the audio thread; the first tap attach creates the mapping. While
/// at least one tap consumer is attached the engine writes the tap.
pub fn attach_feed_consumer(tap: bool) -> io::Result<FeedConsumer> {
    FEED.attach(tap)
}

/// Detaches a consumer by its id. Any thread but the audio thread. Detaching the last tap consumer
/// stops the tap writes at the next packet; the mapping is kept for the next attach.
pub fn detach_feed_consumer(id: u64) {
    FEED.detach(id);
}

/// Asks the engine for one snapshot of the current state, so a consumer that attached mid-session
/// learns it without waiting for a transport change. Any thread; never blocks. False when the engine
/// thread is gone.
pub fn request_feed_snapshot(player: &crossbeam_channel::Sender<PlayerCmd>) -> bool {
    player.try_send(PlayerCmd::FeedSnapshot).is_ok()
}

/// Snapshots dropped on full consumer channels since launch. Any thread.
pub fn feed_dropped() -> u64 {
    FEED.dropped()
}

// The player's shared vocabulary: the command layer speaks these, the engine thread consumes them,
// and the frontend reads the status snapshot back. Defined here beside the audio core so both the
// engine and the IPC surface pull from one place.

/// How the queue behaves at the end of a track: play once through, loop the whole queue, or repeat
/// the current track forever. Serialized lowercase so the frontend reads `"off"`/`"all"`/`"one"`.
#[derive(Clone, Copy, Debug, PartialEq, Eq, Serialize, Deserialize, Default)]
#[serde(rename_all = "lowercase")]
pub enum RepeatMode {
    #[default]
    Off,
    All,
    One,
}

/// One entry in the play queue: the track id the frontend keys on, its resolved file path, its
/// levelling gains in dB (applied only while levelling is on) and its place in its filed album. The
/// command layer resolves these so the engine stays DB-free and never touches a connection.
/// Cloned only when the queue is (re)built - on a Play or a shuffle toggle - never per tick.
#[derive(Clone)]
pub struct QueueTrack {
    pub id: i64,
    pub path: PathBuf,
    pub gain_db: f32,
    // None when the row has no album gain: not in a filed album, or the album is not fully measured.
    pub album_gain_db: Option<f32>,
    pub album: Option<AlbumSlot>,
    // Tracks sharing a token play together and in order, through shuffle and queue edits. A command
    // carries batch-local marks; the engine swaps them for tokens unique in its queue on intake. The
    // token never changes after that: with the id it names this copy of the track.
    pub block: Option<u64>,
    // Set on a member dragged out of its block in this order. It keeps its token, but plays and
    // shuffles as a loose track.
    pub detached: bool,
    // Where the row was queued from, copied into the listen's report. None when the caller did not say.
    pub from: Option<PlayFrom>,
}

/// The kinds of place a play can start from, the closed set the play log stores.
#[derive(Clone, Copy, Debug, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum FromKind {
    Album,
    Single,
    Playlist,
    Favourites,
    Pinned,
    History,
    Home,
    Browse,
    Spin,
    Finder,
    Tracks,
    Queue,
    Resume,
}

impl FromKind {
    const ALL: [FromKind; 13] = [
        FromKind::Album,
        FromKind::Single,
        FromKind::Playlist,
        FromKind::Favourites,
        FromKind::Pinned,
        FromKind::History,
        FromKind::Home,
        FromKind::Browse,
        FromKind::Spin,
        FromKind::Finder,
        FromKind::Tracks,
        FromKind::Queue,
        FromKind::Resume,
    ];

    /// The stored name.
    pub fn as_str(self) -> &'static str {
        match self {
            FromKind::Album => "album",
            FromKind::Single => "single",
            FromKind::Playlist => "playlist",
            FromKind::Favourites => "favourites",
            FromKind::Pinned => "pinned",
            FromKind::History => "history",
            FromKind::Home => "home",
            FromKind::Browse => "browse",
            FromKind::Spin => "spin",
            FromKind::Finder => "finder",
            FromKind::Tracks => "tracks",
            FromKind::Queue => "queue",
            FromKind::Resume => "resume",
        }
    }

    /// The kind a stored or sent name names, None for any other string.
    pub fn parse(name: &str) -> Option<Self> {
        Self::ALL.into_iter().find(|k| k.as_str() == name)
    }
}

/// Where a play started: the kind of place and, for an album, single, playlist or pinned box, its id.
#[derive(Clone, Copy, Debug, PartialEq, Eq, Serialize, Deserialize)]
pub struct PlayFrom {
    pub kind: FromKind,
    pub id: Option<i64>,
}

/// What the window shows of the playing track, as the frontend last reported it: the visualizer kind on
/// screen (None when no visualizer shows) and whether the karaoke view shows.
#[derive(Clone, Debug, Default, PartialEq, Eq)]
pub struct Screen {
    pub kind: Option<String>,
    pub karaoke: bool,
}

/// The queue as the windows read it: track ids in play order, and each block as a `[start, length]`
/// span over `ids`.
#[derive(Clone, Debug, Default, PartialEq, Serialize)]
pub struct QueueMirror {
    pub ids: Vec<i64>,
    pub blocks: Vec<[usize; 2]>,
}

/// A transport instruction sent to the resident engine thread over the command channel. The engine
/// owns all playback state; these are the only way to move it.
pub enum PlayerCmd {
    Play { queue: Vec<QueueTrack>, index: usize },
    // A Play whose first track opens at `secs`, its gain ramping over `ramp_ms` from the gain a
    // sounding snippet has now (silence with none) to unity. Every later track plays at unity. With
    // `expect_seq`, a snippet that no longer sounds under that start count turns it into a Play of the
    // queue from its top.
    PlayAt {
        queue: Vec<QueueTrack>,
        index: usize,
        secs: f64,
        ramp_ms: u32,
        expect_seq: Option<u64>,
    },
    // Seats the queue and cursor on a track at `secs`, paused, without playing or counting a listen.
    // Volume rides its own command. A dead file reports a notice and leaves the engine as it was.
    Load {
        queue: Vec<QueueTrack>,
        index: usize,
        secs: f64,
    },
    TogglePlay,
    Pause,
    Resume,
    // Ends the playback session: the queue is emptied. Over a sounding preview it is `EndPreview`; with
    // a stream seated it ends the stream and the parked queue stays.
    Stop,
    // Ends a sounding preview or snippet and leaves the queue and cursor. Ignored with none sounding.
    EndPreview,
    Next,
    Prev,
    // Jumps the cursor straight to the queue slot at this index, like a click in the up-next list.
    // Clamped to the last slot; landing on a dead track skips forward to the next playable one.
    Jump(usize),
    // Appends tracks to the end of the queue. New tracks land last in up-next whether shuffled or
    // not; the live source plays on across the append.
    Enqueue(Vec<QueueTrack>),
    // Inserts tracks right after the playing track, or after the end of its block, in order;
    // shuffled, they land the same way in the pristine order. Cancels a stale preload so the inserted
    // track plays next. Starts playing when nothing is.
    InsertNext(Vec<QueueTrack>),
    // Moves the queue item at `from` to `to`, reindexing the rest. A block member dropped outside its
    // block leaves it, and a track dropped inside another block lands after it. Never touches the
    // sink; the current track keeps playing under a new cursor.
    MoveQueueItem { from: usize, to: usize },
    // Removes the queue item at `index`. Removing an up-next track leaves playback alone; removing
    // the current track skips to whatever slid into its slot.
    RemoveQueueItem { index: usize },
    Seek(f64),
    SetVolume(f32),
    SetRepeat(RepeatMode),
    // Materializes a shuffled queue order (true) or restores the original insertion order (false),
    // keeping the current track playing across the toggle.
    SetShuffle(bool),
    // None follows the system default output; Some(name) pins that named device.
    SetOutputDevice(Option<String>),
    // A transient audition of `path` between two seconds, stopped at the out-point. It plays on the
    // resident sink but leaves the queue and cursor untouched, so library playback restores after.
    // With an envelope it is a snippet: shaped under the user's volume, and stopped rather than
    // paused by a play, pause or resume. With `expect_seq` it is dropped when the start count has
    // moved since the caller last saw it: a start that raced it wins.
    Preview {
        path: PathBuf,
        start_secs: f64,
        end_secs: f64,
        envelope: Option<Envelope>,
        expect_seq: Option<u64>,
    },
    // Ends a sounding snippet as EndPreview does, only while the start count is still `expect_seq`.
    // Anything else, a library track or a preview without an envelope included, is left alone.
    PreviewStop {
        expect_seq: u64,
    },
    // Fades a sounding snippet to silence over `ms`, then ends it. Anything else,
    // a preview without an envelope included, is left alone.
    PreviewFade {
        ms: u32,
    },
    // Reopens the current queue track at `secs` and reseats it as the library source, setting the
    // paused state from `playing`. A preview clears the sink, so a bare resume would play silence;
    // this restores the exact track and play head instead. A no-op with an empty queue.
    RestoreLibrary {
        secs: f64,
        playing: bool,
    },
    // Publishes new EQ, preamp and levelling settings. Every source picks them up at its next packet
    // and glides to them.
    SetSound(SoundSettings),
    // Turns the 128-band `player:spectrum_fine` emit on or off. Off by default, so nothing beyond the
    // regular bands is analyzed unless a visualizer asks for it.
    SetFineSpectrum(bool),
    // Turns the 256-value `player:wave` window emit on or off. Off by default.
    SetWaveform(bool),
    // Sends the feed consumers one snapshot of the current state. Changes nothing.
    FeedSnapshot,
    // Mutes Plisto's own output (true) while another player renders the music, or restores it (false).
    // The sink keeps playing at volume 0, so position, the tap and the spectrum carry on, and the
    // user's volume is kept for the restore. A preview stays audible.
    SetOutputTakeover(bool),
    // Seats a stream over the local queue, which is parked as it is: the library track playing (or
    // the one under a preview) is remembered with its position, and nothing in the queue changes. A
    // stream already seated is dropped and the parked slot it kept is kept. Plays once enough is
    // queued.
    StreamStart(StreamItem),
    // Ends the seated stream when `id` is still the one seated, then re-seats the parked track
    // paused. Sends no `Ended` signal: the sender already knows.
    StreamEnd {
        id: i64,
        reason: StreamEndReason,
    },
    // The stream owner's own pause (true) or resume (false). Ignored for any other id.
    StreamPause {
        id: i64,
        pause: bool,
    },
    // What a fetched stream's producer learned about it after its seat: its response head, then its
    // length once the decoder opened it. Applies whether or not a source is attached and leaves
    // the play head alone. Ignored for any other id.
    StreamFacts {
        id: i64,
        live: bool,
        seekable: bool,
        duration_secs: Option<f64>,
    },
    // Gives the seated stream a fresh producer: what the old queue holds is dropped unheard and the
    // next run starts cold from `pcm`. Ignored for any other id, whose `control` is then cancelled.
    StreamEpoch {
        id: i64,
        pcm: stream::PcmReader,
        control: Arc<stream::StreamControl>,
    },
    // Empties the parked queue while a stream is seated; the stream plays on. Ignored with no stream.
    ClearParked,
    // What the window now shows. Sent only when it changes; it counts toward the current listen from here
    // on and changes nothing in playback.
    SetScreen(Screen),
    // Finishes the current album's run, then stops (true), or plays on as before (false). Refused
    // while a stream is seated or the queue is empty; Stop or an emptied queue turns it off.
    WindDown(bool),
}

/// A stream ready to seat: a fresh ad-hoc id, the consumer half of its PCM queue and the controls
/// it shares with its producer. The engine never starts or stops a producer; it cancels `control`
/// when the item ends.
pub struct StreamItem {
    pub id: i64,
    pub live: bool,
    pub seekable: bool,
    pub duration_secs: Option<f64>,
    pub pcm: stream::PcmReader,
    pub control: Arc<stream::StreamControl>,
    // Which skips the owner takes, changed by the owner at any time.
    pub skip: Arc<SkipFlags>,
    // The engine only ever `try_send`s here, so it never blocks: the channel must be unbounded, or a
    // full one loses signals, `Ended` among them.
    pub signals: crossbeam_channel::Sender<StreamSignal>,
}

/// The skips a stream's owner accepts. Next and Previous do nothing without them.
#[derive(Debug, Default)]
pub struct SkipFlags {
    next: AtomicBool,
    prev: AtomicBool,
}

impl SkipFlags {
    pub fn new(next: bool, prev: bool) -> Self {
        let flags = Self::default();
        flags.set(next, prev);
        flags
    }

    pub fn set(&self, next: bool, prev: bool) {
        self.next.store(next, Ordering::Relaxed);
        self.prev.store(prev, Ordering::Relaxed);
    }

    pub fn accepts(&self, dir: SkipDir) -> bool {
        match dir {
            SkipDir::Next => self.next.load(Ordering::Relaxed),
            SkipDir::Prev => self.prev.load(Ordering::Relaxed),
        }
    }
}

/// What the engine tells a stream's owner, keyed by item id.
#[derive(Clone, Copy, Debug, PartialEq)]
pub enum StreamSignal {
    Phase(i64, StreamPhase),
    Skip(i64, SkipDir),
    // The engine ended the item on its own: a user action, a local play, or the end of its audio.
    Ended(i64, StreamEndReason),
}

#[derive(Clone, Copy, Debug, PartialEq, Eq, Serialize)]
#[serde(rename_all = "snake_case")]
pub enum SkipDir {
    Next,
    Prev,
}

/// The engine's phase for a seated stream. Only `Playing` produces sound.
#[derive(Clone, Copy, Debug, PartialEq, Eq, Serialize)]
#[serde(rename_all = "snake_case")]
pub enum StreamPhase {
    Connecting,
    Buffering,
    Playing,
    Paused,
}

/// Why a stream item ended.
#[derive(Clone, Copy, Debug, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum StreamEndReason {
    User,
    Replaced,
    Stopped,
    Finished,
    PluginGone,
    ProducerGone,
    Network,
    Denied,
    Unsupported,
    NoAudio,
    Stalled,
}

/// The library track a stream's end returns to, and where in it.
#[derive(Clone, Copy, Debug, PartialEq, Serialize)]
pub struct ParkedStatus {
    pub track_id: i64,
    pub secs: f64,
}

/// The seated stream as the status reports it. `parked_cleared` is true from a Clear queue until
/// the parked queue gains a track.
#[derive(Clone, Debug, PartialEq, Serialize)]
pub struct StreamStatus {
    pub live: bool,
    pub seekable: bool,
    pub phase: StreamPhase,
    pub parked: Option<ParkedStatus>,
    pub parked_cleared: bool,
}

/// One selectable output device, for the settings picker. `is_default` marks the current OS default
/// so the UI can badge it. Named devices are pinned by `name`; the picker's "System default" entry
/// carries no name and maps to `SetOutputDevice(None)`.
#[derive(Clone, Debug, Serialize)]
pub struct OutputDeviceInfo {
    pub name: String,
    pub is_default: bool,
}

/// A user-facing player notice, the single payload on `player:error`. `File` names a track that
/// could not be opened or decoded, `Output` a lost audio device, and `DeviceFallback` a pinned device
/// that no longer enumerates so playback fell back to the system default. Serialized to the bare
/// strings `"file"`/`"output"`/`"device_fallback"` the toast maps to a localized line.
#[derive(Clone, Copy, Serialize)]
#[serde(rename_all = "snake_case")]
pub enum PlayerNotice {
    File,
    Output,
    DeviceFallback,
}

/// The app-global playback snapshot: what the engine is doing right now. Written every engine tick
/// and mirrored into shared state, so `get_player_status` reads it without waiting on an event.
#[derive(Clone, Debug, PartialEq, Serialize)]
pub struct PlayerStatus {
    pub playing: bool,
    pub track_id: Option<i64>,
    pub position_secs: f64,
    pub duration_secs: f64,
    pub volume: f32,
    pub repeat: RepeatMode,
    pub queue_index: usize,
    pub queue_len: usize,
    // Whether the queue is playing in a shuffled order. The order itself lives in the engine's queue
    // and the separate `player:queue_state` mirror; this is only the toggle state for the UI.
    pub shuffle: bool,
    // The name of the device actually rendering, or None while output is following the system
    // default before a device is resolved / when no device is open.
    pub output_device: Option<String>,
    // Whether Plisto's own output is muted for another player. `volume` stays the user's value.
    pub output_taken_over: bool,
    // The seated stream. While set, `track_id` is its id, the position its listened time or play
    // head, and the queue fields describe the parked queue.
    pub stream: Option<StreamStatus>,
    // Counters a consumer compares between snapshots, never interprets. `start_seq` moves when an item
    // starts cold or gaplessly or is loaded; `seek_seq` only when a user seek took effect. Both start
    // at 0 per process.
    pub start_seq: u64,
    pub seek_seq: u64,
    // A snippet sounds. A paused library track it took the sink from stays `track_id`, paused.
    pub snippet: bool,
    // None while wind-down is off or a stream is seated.
    pub wind_down: Option<WindDownStatus>,
}

/// Wind-down as the status reports it. `rest_index` is the queue row playback stops after; it is
/// `easing` once that row plays past `fade_from_secs`, and `rested` from its end until the next
/// start.
#[derive(Clone, Copy, Debug, PartialEq, Serialize)]
#[serde(tag = "state", rename_all = "snake_case")]
pub enum WindDownStatus {
    On {
        rest_index: usize,
    },
    Easing {
        rest_index: usize,
        fade_from_secs: f64,
    },
    Rested,
}

impl Default for PlayerStatus {
    fn default() -> Self {
        Self {
            playing: false,
            track_id: None,
            position_secs: 0.0,
            duration_secs: 0.0,
            volume: 1.0,
            repeat: RepeatMode::Off,
            queue_index: 0,
            queue_len: 0,
            shuffle: false,
            output_device: None,
            output_taken_over: false,
            stream: None,
            start_seq: 0,
            seek_seq: 0,
            snippet: false,
            wind_down: None,
        }
    }
}

/// One counted listen the engine emits on `player:played`, for the play-log listener to insert. The
/// engine stays DB-free: it resolves each listen's verdict and emits, and a thin Rust listener does the
/// write. `completed` is true for a full play to the end, false for a manual end past the halfway mark.
/// `started_at` is the unix second the listen first sounded, None when it never did (a file that held no
/// frames). `listened_secs` counts the frames heard, so pauses and seeks add nothing.
/// `visualizer_kind` is the kind on screen for most of that time, None when none showed.
#[derive(Clone, Debug, PartialEq, Serialize, Deserialize)]
pub struct PlayReport {
    pub track_id: i64,
    pub completed: bool,
    #[serde(default)]
    pub started_at: Option<i64>,
    #[serde(default)]
    pub listened_secs: Option<i64>,
    #[serde(default)]
    pub shuffled: Option<bool>,
    #[serde(default)]
    pub from: Option<PlayFrom>,
    #[serde(default)]
    pub visualizer_kind: Option<String>,
    #[serde(default)]
    pub karaoke_secs: Option<i64>,
}

/// A listen ended by hand before its half mark, emitted on `player:skipped` once it sounded at all. It
/// counts as no play; the play-log listener logs it apart.
#[derive(Clone, Debug, PartialEq, Serialize, Deserialize)]
pub struct SkipReport {
    pub track_id: i64,
    pub started_at: i64,
    pub listened_secs: i64,
    pub shuffled: bool,
    #[serde(default)]
    pub from: Option<PlayFrom>,
}

/// The loudness of the playing audio, the payload on `player:level`, read from the same window as the
/// spectrum. `rms` and `peak` are in 0..1 through the spectrum's dB window. `flux` is the positive
/// change across the spectrum bands since the previous frame, in 0..1: an onset signal. `rms_db` is the
/// RMS in dBFS, not clamped to that window, with a finite floor for silence.
#[derive(Clone, Copy, Debug, PartialEq, Serialize)]
pub struct LevelFrame {
    pub rms: f32,
    pub peak: f32,
    pub flux: f32,
    #[serde(rename = "rmsDb")]
    pub rms_db: f32,
    /// The play head in seconds at the end of the analysed window.
    pub at: f64,
}

impl Default for LevelFrame {
    /// The rest frame: every figure at silence.
    fn default() -> Self {
        Self {
            rms: 0.0,
            peak: 0.0,
            flux: 0.0,
            rms_db: spectrum::RMS_DB_FLOOR,
            at: 0.0,
        }
    }
}

/// The sample format of a decoded stream: the rate in Hz and the interleaved channel count.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub struct AudioSpec {
    pub sample_rate: u32,
    pub channels: u16,
}

/// One decoded block: interleaved f32 samples in [-1.0, 1.0] and the spec they carry. Interleaved
/// means frame N occupies `samples[N * channels .. (N + 1) * channels]`.
#[derive(Clone, Debug)]
pub struct PcmChunk {
    pub samples: Vec<f32>,
    pub spec: AudioSpec,
}

impl PcmChunk {
    /// The number of frames in this chunk: one frame is one sample per channel. Zero channels reads
    /// as zero frames rather than dividing by zero.
    pub fn frames(&self) -> usize {
        self.samples
            .len()
            .checked_div(self.spec.channels as usize)
            .unwrap_or(0)
    }
}

/// Collapses interleaved samples to one mono track by averaging each frame's channels. The shared
/// downmix behind both analysis passes, so a stereo file's peaks and silence read the same signal.
/// Zero channels or empty input yields an empty track.
pub(crate) fn downmix_mono(samples: &[f32], channels: u16) -> Vec<f32> {
    let channels = channels as usize;
    if channels == 0 || samples.is_empty() {
        return Vec::new();
    }
    if channels == 1 {
        return samples.to_vec();
    }
    let frames = samples.len() / channels;
    let mut mono = Vec::with_capacity(frames);
    for frame in 0..frames {
        let base = frame * channels;
        let sum: f32 = samples[base..base + channels].iter().sum();
        mono.push(sum / channels as f32);
    }
    mono
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn frames_divides_samples_by_channels() {
        let chunk = PcmChunk {
            samples: vec![0.0; 8],
            spec: AudioSpec {
                sample_rate: 44_100,
                channels: 2,
            },
        };
        assert_eq!(chunk.frames(), 4);
    }

    #[test]
    fn frames_with_zero_channels_is_zero() {
        let chunk = PcmChunk {
            samples: vec![0.0; 8],
            spec: AudioSpec {
                sample_rate: 44_100,
                channels: 0,
            },
        };
        assert_eq!(chunk.frames(), 0);
    }

    #[test]
    fn downmix_averages_stereo_frames() {
        // Two frames of L/R: (1.0, -1.0) averages to 0.0, (0.5, 0.5) stays 0.5.
        let mono = downmix_mono(&[1.0, -1.0, 0.5, 0.5], 2);
        assert_eq!(mono, vec![0.0, 0.5]);
    }

    #[test]
    fn downmix_mono_passes_through() {
        let mono = downmix_mono(&[0.1, 0.2, 0.3], 1);
        assert_eq!(mono, vec![0.1, 0.2, 0.3]);
    }

    #[test]
    fn downmix_empty_or_zero_channels_is_empty() {
        assert!(downmix_mono(&[], 2).is_empty());
        assert!(downmix_mono(&[1.0, 2.0], 0).is_empty());
    }
}
