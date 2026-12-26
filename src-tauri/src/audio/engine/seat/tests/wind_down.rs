/*
 * Wind-down on the engine: the rest row read from the play order, no preload behind it, the ease
 * on its source under an untouched user volume, the stop at its end whatever the repeat mode, and a
 * next play at unity. The ten-second test tracks are shorter than the fade, so the rest row eases
 * over its whole length.
 */

use super::*;
use crate::audio::engine::wind_down::WindDown;
use crate::audio::{AlbumSlot, Envelope, WindDownStatus};

impl Rig {
    /// Tracks `ids` filed in album 7 at positions 0, 1, 2..., sent as loose rows.
    fn filed(&self, ids: &[i64]) -> Vec<QueueTrack> {
        ids.iter()
            .enumerate()
            .map(|(pos, &id)| QueueTrack {
                album: Some(AlbumSlot {
                    id: 7,
                    pos: pos as u32,
                }),
                ..self.track(id)
            })
            .collect()
    }

    fn wind_down(&self) -> Option<WindDownStatus> {
        self.status().wind_down
    }

    /// The rest row the status reports, on or easing.
    fn rest_row(&self) -> Option<usize> {
        match self.wind_down() {
            Some(WindDownStatus::On { rest_index })
            | Some(WindDownStatus::Easing { rest_index, .. }) => Some(rest_index),
            _ => None,
        }
    }

    /// The gain of the frame the current source last played, and the play head then.
    fn gain_at_head(&mut self) -> (f32, f64) {
        self.pull(4_000);
        let ctl = self
            .engine
            .cur_shape
            .as_ref()
            .expect("a library source plays");
        (ctl.gain(), self.engine.position_secs())
    }

    /// Plays the current source out and ticks the end.
    fn play_out(&mut self) {
        self.pull_until_drained();
        self.tick();
    }
}

// The rest row eases from unity at its start to silence at its end.
fn eased(secs: f64) -> f32 {
    (1.0 - secs / 10.0) as f32
}

#[test]
fn the_rest_point_follows_a_reorder_and_a_play_next() {
    let mut r = rig();
    let queue = r.filed(&[1, 2, 3]);
    r.handle(PlayerCmd::Play { queue, index: 0 });
    assert_eq!(r.wind_down(), None);
    r.handle(PlayerCmd::WindDown(true));
    assert_eq!(r.wind_down(), Some(WindDownStatus::On { rest_index: 2 }));

    let loose = r.track(9);
    r.handle(PlayerCmd::InsertNext(vec![loose]));
    assert_eq!(r.queue_ids(), vec![1, 9, 2, 3]);
    assert_eq!(
        r.wind_down(),
        Some(WindDownStatus::Easing {
            rest_index: 0,
            fade_from_secs: 0.0
        })
    );
    r.handle(PlayerCmd::RemoveQueueItem { index: 1 });
    assert_eq!(r.rest_row(), Some(2));

    r.handle(PlayerCmd::MoveQueueItem { from: 2, to: 1 });
    assert_eq!(r.queue_ids(), vec![1, 3, 2]);
    assert_eq!(r.rest_row(), Some(0));
    r.handle(PlayerCmd::MoveQueueItem { from: 2, to: 1 });
    assert_eq!(r.rest_row(), Some(2));

    r.handle(PlayerCmd::Jump(1));
    assert_eq!(r.rest_row(), Some(2));
    r.handle(PlayerCmd::Pause);
    assert_eq!(r.rest_row(), Some(2), "a pause keeps it");
    r.handle(PlayerCmd::Stop);
    assert_eq!(r.wind_down(), None, "a stop turns it off");
}

#[test]
fn an_emptied_queue_turns_it_off() {
    let mut r = rig();
    let queue = r.filed(&[1]);
    r.handle(PlayerCmd::Play { queue, index: 0 });
    r.handle(PlayerCmd::WindDown(true));
    r.handle(PlayerCmd::RemoveQueueItem { index: 0 });
    assert_eq!(r.engine.wind_down, WindDown::Off);
    assert_eq!(r.wind_down(), None);
    r.handle(PlayerCmd::WindDown(true));
    assert_eq!(
        r.engine.wind_down,
        WindDown::Off,
        "an empty queue refuses it"
    );
}

#[test]
fn no_preload_while_the_rest_row_plays() {
    let mut r = rig();
    let mut queue = r.filed(&[1, 2]);
    queue.push(r.track(3));
    r.handle(PlayerCmd::Play { queue, index: 0 });
    r.handle(PlayerCmd::WindDown(true));

    // Track 1 is not the rest row, so it joins track 2 gaplessly.
    gapless_boundary(&mut r);
    assert_eq!(r.status().track_id, Some(2));
    assert_eq!(r.status().queue_index, 1);
    let (gain, secs) = r.gain_at_head();
    assert!((gain - eased(secs)).abs() < 0.01, "{gain} at {secs}");

    r.handle(PlayerCmd::Seek(9.5));
    for _ in 0..3 {
        r.tick();
        assert!(r.engine.pending.is_none());
        assert!(r.engine.preload_tried.is_none());
    }
}

#[test]
fn turning_it_on_drops_a_preload_behind_the_rest_row() {
    let mut r = rig();
    let mut queue = r.filed(&[1, 2]);
    queue.push(r.track(3));
    r.handle(PlayerCmd::Play { queue, index: 1 });
    r.handle(PlayerCmd::Pause);
    r.handle(PlayerCmd::Seek(9.5));
    r.tick();
    assert_eq!(r.engine.pending.as_ref().map(|p| p.id), Some(3));

    r.handle(PlayerCmd::WindDown(true));
    assert!(r.engine.pending.is_none());
    r.tick();
    assert!(r.engine.pending.is_none());
}

#[test]
fn the_engine_stops_at_the_rest_row_with_repeat_all_and_with_repeat_one() {
    for repeat in [RepeatMode::All, RepeatMode::One] {
        let mut r = rig();
        let mut queue = r.filed(&[1, 2]);
        queue.push(r.track(3));
        r.handle(PlayerCmd::Play { queue, index: 1 });
        r.handle(PlayerCmd::SetRepeat(repeat));
        r.handle(PlayerCmd::Seek(9.5));
        r.tick();
        assert!(r.engine.pending.is_some(), "{repeat:?} arms a preload");
        r.handle(PlayerCmd::WindDown(true));
        assert!(r.engine.pending.is_none(), "{repeat:?}");
        let started = start_seq(&r);

        r.play_out();
        let status = r.status();
        assert_eq!(status.wind_down, Some(WindDownStatus::Rested), "{repeat:?}");
        assert_eq!(status.track_id, None);
        assert!(!status.playing);
        assert_eq!((status.queue_index, status.queue_len), (1, 3));
        assert_eq!(status.start_seq, started, "{repeat:?} starts nothing");
        assert!(r.emitted("player:played"), "the rest row counts as played");
        r.tick();
        assert!(r.sink().empty());
        assert!(r.engine.pending.is_none());
    }
}

#[test]
fn the_user_volume_never_moves() {
    let mut r = rig();
    let queue = r.filed(&[1]);
    r.handle(PlayerCmd::Play { queue, index: 0 });
    r.handle(PlayerCmd::SetVolume(0.6));
    r.handle(PlayerCmd::WindDown(true));
    r.handle(PlayerCmd::Seek(5.0));
    let (gain, _) = r.gain_at_head();
    assert!(gain < 0.5, "the ease is under way: {gain}");
    assert_eq!(r.status().volume, 0.6);
    assert_eq!(r.sink().volume(), 0.6);

    r.play_out();
    assert_eq!(r.wind_down(), Some(WindDownStatus::Rested));
    assert_eq!(r.status().volume, 0.6);
    assert_eq!(r.sink().volume(), 0.6);
}

#[test]
fn a_seek_into_the_fade_window_starts_the_shape_at_its_gain() {
    let mut r = rig();
    let queue = r.filed(&[1]);
    r.handle(PlayerCmd::Play { queue, index: 0 });
    r.handle(PlayerCmd::WindDown(true));
    r.handle(PlayerCmd::Seek(7.5));
    let (gain, secs) = r.gain_at_head();
    assert!((gain - eased(secs)).abs() < 0.01, "{gain} at {secs}");
    // The test tone peaks near 0.92, so the heard peak follows the gain.
    let peak = r.pull(800).iter().fold(0.0f32, |m, s| m.max(s.abs()));
    assert!(peak > 0.1 && peak < 0.92 * 0.3, "heard {peak}");

    // Off lifts the ease from the next frame; the status volume never moved.
    r.handle(PlayerCmd::WindDown(false));
    let (gain, _) = r.gain_at_head();
    assert_eq!(gain, 1.0);
}

#[test]
fn a_stop_at_rest_empties_the_queue() {
    let mut r = rig();
    let queue = r.filed(&[1]);
    r.handle(PlayerCmd::Play { queue, index: 0 });
    r.handle(PlayerCmd::WindDown(true));
    r.handle(PlayerCmd::Seek(9.5));
    r.play_out();
    assert_eq!(r.wind_down(), Some(WindDownStatus::Rested));

    r.handle(PlayerCmd::Stop);
    assert_eq!(r.wind_down(), None);
    assert!(r.queue_ids().is_empty());
}

#[test]
fn the_next_play_starts_at_unity() {
    let mut r = rig();
    let queue = r.filed(&[1]);
    r.handle(PlayerCmd::Play { queue, index: 0 });
    r.handle(PlayerCmd::WindDown(true));
    r.handle(PlayerCmd::Seek(9.5));
    r.play_out();
    assert_eq!(r.wind_down(), Some(WindDownStatus::Rested));

    let queue = r.filed(&[1]);
    r.handle(PlayerCmd::Play { queue, index: 0 });
    assert_eq!(r.wind_down(), None, "a start ends the rest");
    let (gain, _) = r.gain_at_head();
    assert_eq!(gain, 1.0);
    let peak = r.pull(800).iter().fold(0.0f32, |m, s| m.max(s.abs()));
    assert!(peak > 0.85, "heard {peak}");
}

#[test]
fn a_stream_seat_refuses_it_and_a_stream_start_turns_it_off() {
    let mut r = rig();
    let queue = r.library(2);
    r.handle(PlayerCmd::Play { queue, index: 0 });
    let (item, mut p) = live();
    r.start(item, &mut p);
    r.handle(PlayerCmd::WindDown(true));
    assert_eq!(r.engine.wind_down, WindDown::Off);
    assert_eq!(r.wind_down(), None);

    let mut r = rig();
    let queue = r.filed(&[1, 2]);
    r.handle(PlayerCmd::Play { queue, index: 0 });
    r.handle(PlayerCmd::WindDown(true));
    let (item, mut p) = live();
    r.start(item, &mut p);
    assert_eq!(r.engine.wind_down, WindDown::Off);
    assert_eq!(r.wind_down(), None);
}

#[test]
fn a_snippet_over_a_paused_wind_down_track_does_not_fire_the_stop() {
    let mut r = rig();
    let queue = r.filed(&[1]);
    r.handle(PlayerCmd::Play { queue, index: 0 });
    r.handle(PlayerCmd::Seek(9.0));
    r.handle(PlayerCmd::Pause);
    r.handle(PlayerCmd::WindDown(true));
    let seq = start_seq(&r);

    // A snippet that runs into the end of its file.
    let path = r.track(9).path;
    r.handle(PlayerCmd::Preview {
        path,
        start_secs: 9.5,
        end_secs: 10.5,
        envelope: Some(Envelope::new(0.35, 0, 0)),
        expect_seq: Some(seq),
    });
    assert!(r.status().snippet);
    r.handle(PlayerCmd::WindDown(true));
    assert!(
        r.status().snippet,
        "turning it on leaves the snippet sounding"
    );
    for _ in 0..1_000 {
        if !r.status().snippet {
            break;
        }
        r.pull(500);
        r.tick();
    }
    assert!(!r.status().snippet);
    r.tick();

    let status = r.status();
    assert_eq!(status.track_id, Some(1));
    assert!(!status.playing);
    assert_eq!(status.start_seq, seq);
    assert_eq!(r.rest_row(), Some(0));
    assert!(!r.emitted("player:played"));
    assert_eq!(r.engine.wind_down, WindDown::On);
}
