/*
 * The snippet on the engine: a preview with an envelope, faded to a stop on request, and the Play
 * that continues its track in place with a ramp up to unity. A snippet never pauses: a play, pause
 * or resume from anywhere (media keys, the system controls, plugins) stops it, so nothing leaves it
 * held on the sink.
 *
 * A snippet over a paused library track borrows the sink for as long as it sounds: the track stays
 * current in the status and the feed, paused at its position, with its queue and cursor. It comes back
 * on the sink, paused and silent, when the snippet ends or another command needs it, or playing on a
 * play or resume. A Play or a stop takes it over as the current track and replaces it. Neither the lend
 * nor the return is a start, so the start count stays where the snippet was asked under, and the
 * snippet never counts a listen. A snippet never displaces a playing track or a seated stream.
 */

// -- Library Imports --
use std::sync::Arc;

use rodio::Sink;

// -- Local Imports --
use super::wind_down::append_library;
use super::{Engine, Listen, SourceHandles};
use crate::audio::envelope::{Shape, ShapeCtl, Shaped};
use crate::audio::feed::FeedCause;
use crate::audio::source::{self, Cut, DecoderSource, Packets};
use crate::audio::{PlayerCmd, PlayerStatus};

/// Where a continued track opens, and the ramp it takes from `from` to unity.
#[derive(Clone, Copy)]
pub(super) struct Opening {
    pub(super) secs: f64,
    pub(super) from: f32,
    pub(super) ramp_ms: u32,
}

/// The paused library track a snippet took the sink from, as the engine read it.
pub(super) struct Lent {
    track_id: i64,
    block: Option<u64>,
    secs: f64,
    duration: f64,
    rate: u32,
    channels: u16,
    album_ctx: bool,
    played_half: bool,
    listen_recorded: bool,
    listen: Listen,
}

/// The library track the feed reports: the lent one while a snippet has the sink.
pub(super) struct FeedTrack {
    pub(super) library: bool,
    pub(super) paused: bool,
    pub(super) rate: u32,
    pub(super) channels: u16,
    pub(super) secs: f64,
}

impl Engine {
    /// Whether the source is a preview with an envelope.
    pub(super) fn snippet_sounding(&self) -> bool {
        self.stop_at_frame.is_some() && self.snippet.is_some()
    }

    /// Drops a snippet command that lost a race with a start: a preview asked for against a start
    /// count that has moved since, or a snippet stop with no snippet sounding under that count. A
    /// continue that lost its snippet the same way plays the queue from its top instead. A snippet
    /// asked for over a playing track or a seated stream is dropped too: a resume is no start, so
    /// one asked while the track was paused can land after it played on.
    pub(super) fn snippet_guard(&self, cmd: PlayerCmd) -> Option<PlayerCmd> {
        match cmd {
            PlayerCmd::Preview {
                envelope: Some(_), ..
            } if self.seating.is_seated() || (self.has_library_track() && !self.paused) => None,
            PlayerCmd::Preview {
                expect_seq: Some(seq),
                ..
            } if seq != self.start_seq => None,
            PlayerCmd::PreviewStop { expect_seq } => (expect_seq == self.start_seq
                && self.snippet_sounding())
            .then_some(PlayerCmd::PreviewStop { expect_seq }),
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

    /// A play, pause or resume ends the preview while a snippet sounds.
    pub(super) fn snippet_transport(&self, cmd: PlayerCmd) -> PlayerCmd {
        match cmd {
            PlayerCmd::TogglePlay | PlayerCmd::Pause | PlayerCmd::Resume
                if self.snippet_sounding() =>
            {
                PlayerCmd::EndPreview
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

    /// Ends a preview that stopped sounding, handing the engine back to a seated item or a lent track.
    pub(super) fn end_preview(&mut self) {
        self.stop_playback();
        self.preview_ended();
        self.take_back(false);
        self.emit(true);
    }

    /// Lends the paused library track to the snippet about to take the sink. Called once the
    /// snippet's file opened; a track already lent stays lent.
    pub(super) fn lend(&mut self) {
        if self.lent.is_some()
            || !self.paused
            || self.seating.is_seated()
            || !self.has_library_track()
        {
            return;
        }
        let Some(track_id) = self.cur_track_id else {
            return;
        };
        self.count_listen();
        self.lent = Some(Lent {
            track_id,
            block: self.cur_block,
            secs: self.position_secs(),
            duration: self.cur_duration,
            rate: self.cur_rate,
            channels: self.cur_channels,
            album_ctx: self.cur_album_ctx,
            played_half: self.played_half,
            listen_recorded: self.listen_recorded,
            listen: self.listen.clone(),
        });
    }

    /// Routes a command while a track is lent. Snippet and volume commands leave the lend alone; a
    /// play or resume brings the track back playing, while a pause or an end of preview only ends the
    /// snippet; a Play or a stop take the track over; anything else, a load included, gets the track
    /// back paused first.
    /// Returns the command when the ordinary path should run it.
    pub(super) fn lent_command(&mut self, cmd: PlayerCmd) -> Option<PlayerCmd> {
        if self.lent.is_none() {
            return Some(cmd);
        }
        match cmd {
            PlayerCmd::Preview {
                envelope: Some(_), ..
            }
            | PlayerCmd::PreviewStop { .. }
            | PlayerCmd::PreviewFade { .. }
            | PlayerCmd::SetVolume(_)
            | PlayerCmd::SetRepeat(_)
            | PlayerCmd::SetSound(_)
            | PlayerCmd::SetFineSpectrum(_)
            | PlayerCmd::SetWaveform(_)
            | PlayerCmd::FeedSnapshot
            | PlayerCmd::SetOutputTakeover(_)
            | PlayerCmd::WindDown(_) => Some(cmd),
            PlayerCmd::TogglePlay | PlayerCmd::Resume => {
                self.take_back(true);
                None
            }
            PlayerCmd::Pause | PlayerCmd::EndPreview => {
                self.end_preview();
                None
            }
            PlayerCmd::Play { .. } | PlayerCmd::PlayAt { .. } | PlayerCmd::Stop => {
                self.take_over_lent();
                Some(cmd)
            }
            other => {
                self.take_back(false);
                Some(other)
            }
        }
    }

    /// Seats the lent track again at its position, playing with `play`, after stopping a snippet
    /// still sounding. It opens behind a silent primer on a paused sink, so nothing of it is heard
    /// before `play`. Its listen carries on where it stood. A track that left the cursor or whose
    /// file no longer opens is gone: the engine is left stopped with its queue and cursor, as after
    /// a Stop.
    fn take_back(&mut self, play: bool) {
        let Some(lent) = self.lent.take() else {
            return;
        };
        if self.stop_at_frame.is_some() {
            self.stop_playback();
        }
        let track = self
            .queue
            .get(self.index)
            .filter(|t| (t.id, t.block) == (lent.track_id, lent.block))
            .cloned();
        let tap = Some(self.tap.cold());
        let start = (lent.secs > 0.0).then_some(lent.secs);
        let Some(src) = track.and_then(|t| self.open_track(&t, lent.album_ctx, start, tap)) else {
            self.feed(FeedCause::Stop);
            self.emit(true);
            return;
        };
        let cut = self.outgoing();
        self.clear_pending();
        self.begin_listen(self.index, lent.track_id, lent.album_ctx);
        self.played_half = lent.played_half;
        self.listen_recorded = lent.listen_recorded;
        // The mark is set from the reopened source by the seat below.
        self.listen = lent.listen;
        let ctl = self.seat(SourceHandles::of(&src));
        if let Some(sink) = &self.sink {
            sink.clear();
            sink.pause();
            append_library(sink, src, cut.as_ref(), Shape::unity(), ctl);
            sink.set_volume(self.output_volume());
            if play {
                sink.play();
            }
        }
        self.playing = true;
        self.paused = !play;
        if play {
            self.feed(FeedCause::Resume);
        }
        self.emit(true);
    }

    /// Makes the lent track current again, still on the snippet's sink, for a Play or a stop that
    /// replaces it at once. Its listen then ends by hand there and the feed hears the stop, as over
    /// the paused track itself.
    fn take_over_lent(&mut self) {
        let Some(lent) = self.lent.take() else {
            return;
        };
        self.seating.forget_library();
        self.cur_track_id = Some(lent.track_id);
        self.cur_block = lent.block;
        self.cur_album_ctx = lent.album_ctx;
        self.played_half = lent.played_half;
        self.listen_recorded = lent.listen_recorded;
        self.listen = lent.listen;
    }

    /// The library track for the feed: a lent one reads as paused where it stood.
    pub(super) fn feed_track(&self) -> FeedTrack {
        match &self.lent {
            Some(lent) => FeedTrack {
                library: true,
                paused: true,
                rate: lent.rate,
                channels: lent.channels,
                secs: lent.secs,
            },
            None => FeedTrack {
                library: self.has_library_track(),
                paused: self.paused,
                rate: self.cur_rate,
                channels: self.cur_channels,
                secs: self.position_secs(),
            },
        }
    }

    /// Reports a lent track as the current one, paused where it stood, and whether a snippet sounds.
    pub(super) fn lent_snapshot(&self, status: &mut PlayerStatus) {
        status.snippet = self.snippet_sounding();
        let Some(lent) = &self.lent else {
            return;
        };
        status.playing = false;
        status.track_id = Some(lent.track_id);
        status.position_secs = lent.secs;
        status.duration_secs = lent.duration;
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
