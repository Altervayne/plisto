/*
 * The snippet on the engine: a preview with an envelope, faded to a stop on request, and the Play
 * that continues its track in place with a ramp up to unity. A snippet never pauses: a play, pause
 * or resume from anywhere (media keys, the system controls, plugins) stops it, so nothing leaves it
 * held on the sink.
 */

// -- Library Imports --
use std::sync::Arc;

use rodio::Sink;

// -- Local Imports --
use super::Engine;
use crate::audio::envelope::{Shape, ShapeCtl, Shaped};
use crate::audio::source::{self, Cut, DecoderSource, Packets};
use crate::audio::PlayerCmd;

/// Where a continued track opens, and the ramp it takes from `from` to unity.
#[derive(Clone, Copy)]
pub(super) struct Opening {
    pub(super) secs: f64,
    pub(super) from: f32,
    pub(super) ramp_ms: u32,
}

impl Engine {
    /// Whether the source is a preview with an envelope.
    pub(super) fn snippet_sounding(&self) -> bool {
        self.stop_at_frame.is_some() && self.snippet.is_some()
    }

    /// Drops a snippet command that lost a race with a start: a preview asked for against a start
    /// count that has moved since, or a snippet stop with no snippet sounding under that count. A
    /// continue that lost its snippet the same way plays the queue from its top instead.
    pub(super) fn snippet_guard(&self, cmd: PlayerCmd) -> Option<PlayerCmd> {
        match cmd {
            PlayerCmd::Preview {
                expect_seq: Some(seq),
                ..
            } if seq != self.start_seq => None,
            PlayerCmd::PreviewStop { expect_seq } => {
                (expect_seq == self.start_seq && self.snippet_sounding()).then_some(PlayerCmd::Stop)
            }
            PlayerCmd::PlayAt {
                queue,
                expect_seq: Some(seq),
                ..
            } if seq != self.start_seq || !self.snippet_sounding() => {
                Some(PlayerCmd::Play { queue, index: 0 })
            }
            other => Some(other),
        }
    }

    /// A play, pause or resume becomes a Stop while a snippet sounds.
    pub(super) fn snippet_transport(&self, cmd: PlayerCmd) -> PlayerCmd {
        match cmd {
            PlayerCmd::TogglePlay | PlayerCmd::Pause | PlayerCmd::Resume
                if self.snippet_sounding() =>
            {
                PlayerCmd::Stop
            }
            other => other,
        }
    }

    /// Fades a sounding snippet to silence, where the tick stops it. With no device it stops now.
    pub(super) fn preview_fade(&mut self, ms: u32) {
        if !self.snippet_sounding() {
            return;
        }
        match (&self.sink, &self.snippet) {
            (Some(_), Some(ctl)) => ctl.fade(ms),
            _ => self.end_preview(),
        }
    }

    /// Whether a sounding snippet's fade has reached silence.
    pub(super) fn snippet_faded(&self) -> bool {
        self.snippet_sounding() && self.snippet.as_ref().is_some_and(|ctl| ctl.faded())
    }

    /// The gain a continued track's ramp starts from: the sounding snippet's, else silence.
    pub(super) fn snippet_gain(&self) -> f32 {
        match &self.snippet {
            Some(ctl) if self.snippet_sounding() => ctl.gain(),
            _ => 0.0,
        }
    }

    /// Ends a preview that stopped sounding, handing the engine back to a seated item.
    pub(super) fn end_preview(&mut self) {
        self.stop_playback();
        self.preview_ended();
        self.emit(true);
    }
}

/// `source::append_cold`, through `shape` when there is one.
pub(super) fn append_shaped<P: Packets + Send + 'static>(
    sink: &Sink,
    src: DecoderSource<P>,
    cut: Option<&Cut>,
    shape: Option<(Shape, Arc<ShapeCtl>)>,
) {
    match shape {
        Some((shape, ctl)) => {
            source::append_cold_with(sink, src, cut, |src| Shaped::new(src, shape, ctl))
        }
        None => source::append_cold(sink, src, cut),
    }
}
