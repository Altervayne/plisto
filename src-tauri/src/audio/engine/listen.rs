/*
 * The accounting of one listen: when it first sounded, how long it was heard, and what the window
 * showed meanwhile. Time comes from the source's frame counter, which only moves while the output pulls
 * audio, so a pause adds nothing; a seek or a new source re-reads the counter before the next count, so
 * the jump adds nothing either. Counting is a load and an add per tick, with an allocation only the
 * first time a visualizer kind shows during the listen.
 */

// -- Library Imports --
use std::sync::atomic::Ordering;

// -- Local Imports --
use super::{now_ms, Engine};
use crate::adhoc::is_ad_hoc;
use crate::audio::{PlayFrom, PlayReport, Screen, SkipReport};

/// One listen's running totals. Cloned only when a snippet borrows the sink from a paused track.
#[derive(Clone, Debug, Default)]
pub(super) struct Listen {
    pub(super) from: Option<PlayFrom>,
    // The unix second the first counted frame sounded.
    pub(super) started_at: Option<i64>,
    pub(super) heard: f64,
    pub(super) karaoke: f64,
    // Seconds per visualizer kind, in the order they first showed.
    scenes: Vec<(String, f64)>,
    // The source frame counter as last read.
    pub(super) mark: u64,
}

impl Listen {
    pub(super) fn new(from: Option<PlayFrom>) -> Self {
        Self {
            from,
            ..Self::default()
        }
    }

    /// Adds the frames heard since the last read, at `rate`, to the totals and to what `screen` shows.
    /// A counter that went back (a fresh source) only moves the mark.
    pub(super) fn count(&mut self, frames: u64, rate: u32, screen: &Screen, now: i64) {
        let delta = frames.saturating_sub(self.mark);
        self.mark = frames;
        if delta == 0 || rate == 0 {
            return;
        }
        let secs = delta as f64 / rate as f64;
        if self.started_at.is_none() {
            self.started_at = Some(now - secs as i64);
        }
        self.heard += secs;
        if screen.karaoke {
            self.karaoke += secs;
        }
        if let Some(kind) = &screen.kind {
            match self.scenes.iter_mut().find(|(k, _)| k == kind) {
                Some((_, total)) => *total += secs,
                None => self.scenes.push((kind.clone(), secs)),
            }
        }
    }

    /// The kind shown for the most seconds, the first to show on a tie. None when none showed.
    pub(super) fn scene(&self) -> Option<String> {
        let mut best: Option<&(String, f64)> = None;
        for entry in &self.scenes {
            if best.is_none_or(|b| entry.1 > b.1) {
                best = Some(entry);
            }
        }
        best.map(|(kind, _)| kind.clone())
    }
}

impl Engine {
    /// Counts the frames the current source played since the last count into the listen. Only a
    /// library track counts: a preview, a snippet and an opened file or stream (an ad-hoc id) only
    /// move the mark.
    pub(super) fn count_listen(&mut self) {
        let Some(frames) = &self.cur_frames else {
            return;
        };
        let frames = frames.load(Ordering::Relaxed);
        let counted =
            self.stop_at_frame.is_none() && self.cur_track_id.is_some_and(|id| !is_ad_hoc(id));
        if counted {
            let now = (now_ms() / 1000) as i64;
            self.listen.count(frames, self.cur_rate, &self.screen, now);
        } else {
            self.listen.mark = frames;
        }
    }

    /// The report of a counted listen of `track_id`, read after a final count.
    pub(super) fn play_report(&self, track_id: i64, completed: bool) -> PlayReport {
        PlayReport {
            track_id,
            completed,
            started_at: self.listen.started_at,
            listened_secs: Some(self.listen.heard.round() as i64),
            shuffled: Some(self.shuffle),
            from: self.listen.from,
            visualizer_kind: self.listen.scene(),
            karaoke_secs: Some(self.listen.karaoke.round() as i64),
        }
    }

    /// The report of a listen of `track_id` ended before its half mark, None when it never sounded.
    pub(super) fn skip_report(&self, track_id: i64) -> Option<SkipReport> {
        Some(SkipReport {
            track_id,
            started_at: self.listen.started_at?,
            listened_secs: self.listen.heard.round() as i64,
            shuffled: self.shuffle,
            from: self.listen.from,
        })
    }

    /// Takes in what the window now shows, counting what played under the previous screen first.
    pub(super) fn set_screen(&mut self, screen: Screen) {
        self.count_listen();
        self.screen = screen;
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn screen(kind: Option<&str>, karaoke: bool) -> Screen {
        Screen {
            kind: kind.map(str::to_string),
            karaoke,
        }
    }

    #[test]
    fn frames_add_seconds_and_stamp_the_first_sound_once() {
        let mut l = Listen::new(None);
        l.count(0, 100, &Screen::default(), 1_000);
        assert_eq!(l.started_at, None, "nothing heard yet");
        l.count(250, 100, &Screen::default(), 1_010);
        assert_eq!(
            l.started_at,
            Some(1_008),
            "the first sound, back from the count"
        );
        l.count(450, 100, &Screen::default(), 1_020);
        assert_eq!(l.started_at, Some(1_008));
        assert!((l.heard - 4.5).abs() < 1e-9);
    }

    #[test]
    fn a_counter_that_goes_back_only_moves_the_mark() {
        let mut l = Listen::new(None);
        l.count(500, 100, &Screen::default(), 0);
        l.count(100, 100, &Screen::default(), 0);
        assert!((l.heard - 5.0).abs() < 1e-9);
        l.count(150, 100, &Screen::default(), 0);
        assert!((l.heard - 5.5).abs() < 1e-9);
    }

    #[test]
    fn the_scene_is_the_kind_shown_longest_and_karaoke_adds_up() {
        let mut l = Listen::new(None);
        l.count(100, 100, &screen(Some("ridge"), false), 0);
        l.count(400, 100, &screen(Some("orrery"), true), 0);
        l.count(500, 100, &screen(None, true), 0);
        l.count(700, 100, &screen(Some("ridge"), false), 0);
        assert_eq!(
            l.scene().as_deref(),
            Some("ridge"),
            "3 s of ridge against 3 s of orrery: first wins"
        );
        l.count(800, 100, &screen(Some("orrery"), false), 0);
        assert_eq!(l.scene().as_deref(), Some("orrery"));
        assert!((l.karaoke - 4.0).abs() < 1e-9);
        assert!((l.heard - 8.0).abs() < 1e-9);
    }

    #[test]
    fn no_scene_when_no_visualizer_showed() {
        let mut l = Listen::new(None);
        l.count(300, 100, &Screen::default(), 0);
        assert_eq!(l.scene(), None);
        assert_eq!(l.karaoke, 0.0);
    }
}
