/*
 * Wind-down on the engine: finish the current album's run, then rest. The rest row is read from the
 * play order whenever it is needed, so a queue edit, a shuffle or a track change moves it with no
 * bookkeeping. While the rest row plays, an ease on its source takes it to silence under the sink
 * volume, so the user's volume never moves; no preload is queued behind it, and at its end the engine
 * stops with the queue as it is, whatever the repeat mode.
 */

// -- Library Imports --
use std::sync::Arc;

use rodio::Sink;

// -- Local Imports --
use super::snippet::append_shaped;
use super::Engine;
use crate::audio::envelope::{Shape, ShapeCtl};
use crate::audio::queue::rest_index;
use crate::audio::source::{Cut, DecoderSource, Packets};
use crate::audio::{PlayerStatus, RepeatMode, WindDownStatus};

// How long the ease on the rest row takes; a shorter track eases over its whole length.
pub(super) const WIND_FADE_SECS: f64 = 60.0;

/// Whether wind-down is set. Session-only: it never rides the resume blob.
#[derive(Clone, Copy, Debug, Default, PartialEq, Eq)]
pub(super) enum WindDown {
    #[default]
    Off,
    On,
    // The rest row played out and the engine stopped. Lasts until the next start.
    Rested,
}

impl Engine {
    /// Turns wind-down on or off. On is refused while a stream is seated or the queue is empty.
    pub(super) fn set_wind_down(&mut self, on: bool) {
        if on && (self.seating.is_seated() || self.queue.is_empty()) {
            return;
        }
        self.wind_down = if on { WindDown::On } else { WindDown::Off };
        // The repeat mode the preload follows changes with it.
        self.revalidate_pending();
        self.emit(true);
    }

    /// The repeat mode a natural end and the preload follow: off while wind-down is on.
    pub(super) fn end_repeat(&self) -> RepeatMode {
        match self.wind_down {
            WindDown::On => RepeatMode::Off,
            _ => self.repeat,
        }
    }

    /// Whether the library row playing is the rest row.
    pub(super) fn rests_here(&self) -> bool {
        self.wind_down == WindDown::On
            && self.cur_track_id.is_some()
            && self.stop_at_frame.is_none()
            && !self.seating.is_seated()
            && rest_index(&self.queue, self.index) == Some(self.index)
    }

    /// The ease window of the rest row in source frames, None unless it plays with a known length.
    fn ease_window(&self) -> Option<(u64, u64)> {
        if !self.rests_here() || self.cur_duration <= 0.0 || self.cur_rate == 0 {
            return None;
        }
        let rate = f64::from(self.cur_rate);
        let total = (self.cur_duration * rate).round() as u64;
        let len = (self.cur_duration.min(WIND_FADE_SECS) * rate).round() as u64;
        Some((total.saturating_sub(len), len))
    }

    /// Sets or lifts the ease on the playing source to match the rest row.
    pub(super) fn sync_ease(&self) {
        if let Some(ctl) = &self.cur_shape {
            ctl.set_ease(self.ease_window());
        }
    }

    /// Brings wind-down in line after a command: an emptied queue turns it off, a preload behind the
    /// rest row is dropped, and the ease follows the rest row.
    pub(super) fn settle_wind_down(&mut self) {
        if self.wind_down == WindDown::On && self.queue.is_empty() {
            self.wind_down = WindDown::Off;
            self.emit(true);
        }
        if self.pending.is_some() && self.rests_here() {
            self.clear_pending();
        }
        self.sync_ease();
    }

    /// Stops at the end of the rest row, leaving the queue and cursor where they are.
    pub(super) fn rest(&mut self) {
        self.stop_playback();
        self.wind_down = WindDown::Rested;
        self.emit(true);
    }

    /// A rested wind-down ends with the next start.
    pub(super) fn wake(&mut self) {
        if self.wind_down == WindDown::Rested {
            self.wind_down = WindDown::Off;
        }
    }

    /// The wind-down the status reports, read after the rest of `status` is filled in.
    pub(super) fn wind_down_snapshot(&self, status: &mut PlayerStatus) {
        status.wind_down = match self.wind_down {
            WindDown::Off => None,
            WindDown::Rested => Some(WindDownStatus::Rested),
            _ if self.seating.is_seated() => None,
            WindDown::On => rest_index(&self.queue, self.index).map(|rest_index| {
                let fade_from_secs = (status.duration_secs - WIND_FADE_SECS).max(0.0);
                let easing = rest_index == self.index
                    && status.track_id.is_some()
                    && status.duration_secs > 0.0
                    && status.position_secs >= fade_from_secs;
                if easing {
                    WindDownStatus::Easing {
                        rest_index,
                        fade_from_secs,
                    }
                } else {
                    WindDownStatus::On { rest_index }
                }
            }),
        };
    }
}

/// Starts a library `src` cold through `base`, under its own shape control `ctl`, so an ease can be
/// set on it while it plays.
pub(super) fn append_library<P: Packets + Send + 'static>(
    sink: &Sink,
    src: DecoderSource<P>,
    cut: Option<&Cut>,
    base: Shape,
    ctl: Arc<ShapeCtl>,
) {
    append_shaped(sink, src, cut, Some((base, ctl)));
}
