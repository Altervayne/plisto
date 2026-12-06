/*
 * Snippets on the shared rig: a preview with an envelope heard under the user's volume, its fade to
 * a stop, the transport commands that stop it instead of pausing it, and the Play that continues its
 * track with a ramp that never reaches the next track.
 */

use super::*;
use crate::audio::Envelope;

// The test tone's peak at unity gain.
const TONE_PEAK: f32 = 0.915;

fn peak(samples: &[f32]) -> f32 {
    samples.iter().fold(0.0f32, |m, s| m.max(s.abs()))
}

impl Rig {
    fn snippet(&mut self, envelope: Option<Envelope>) {
        let path = self.track(9).path;
        self.handle(PlayerCmd::Preview {
            path,
            start_secs: 1.0,
            end_secs: 3.0,
            envelope,
            expect_seq: None,
        });
    }

    /// A snippet at `level` with no fade-in and no tail.
    fn flat_snippet(&mut self, level: f32) {
        self.snippet(Some(Envelope::new(level, 0, 0)));
    }

    fn faded(&self) -> bool {
        self.engine.snippet.as_ref().is_some_and(|ctl| ctl.faded())
    }

    /// Pulls until a sample above `share` of the tone's peak is heard, within `samples`. What a slow
    /// call pulled comes first, so no fixed count does.
    fn hears_above(&mut self, share: f32, samples: usize) -> bool {
        (0..samples / 100).any(|_| peak(&self.pull(100)) > share * TONE_PEAK)
    }

    /// Pulls and ticks until the playing track is `id`.
    fn play_until(&mut self, id: i64) {
        for _ in 0..1_000 {
            if self.status().track_id == Some(id) {
                return;
            }
            self.pull(500);
            self.tick();
        }
        panic!("track {id} never played");
    }
}

#[test]
fn a_preview_with_no_envelope_plays_and_pauses_as_before() {
    let mut r = rig();
    r.snippet(None);
    assert!(r.sounding());
    assert!(r.engine.snippet.is_none());
    r.pull(2_000);
    assert!(peak(&r.pull(2_000)) > 0.9 * TONE_PEAK);

    r.handle(PlayerCmd::TogglePlay);
    assert!(r.sink().is_paused());
    assert!(r.engine.stop_at_frame.is_some(), "paused, not stopped");
    r.handle(PlayerCmd::PreviewFade { ms: 0 });
    r.handle(PlayerCmd::TogglePlay);
    assert!(
        r.sounding(),
        "a fade leaves a preview with no envelope alone"
    );
}

#[test]
fn a_snippet_sounds_under_the_user_volume_and_leaves_it_alone() {
    let mut r = rig();
    r.handle(PlayerCmd::SetVolume(0.8));
    r.flat_snippet(0.35);
    r.pull(2_000);
    let heard = peak(&r.pull(4_000));
    let want = TONE_PEAK * 0.35 * 0.8;
    assert!((heard - want).abs() < 0.02, "heard {heard}, want {want}");
    let status = r.status();
    assert_eq!(status.volume, 0.8);
    assert_eq!(status.track_id, None);
    assert_eq!(r.sink().volume(), 0.8);
}

#[test]
fn a_faded_snippet_ends_stopped_with_no_track() {
    let mut r = rig();
    r.flat_snippet(0.5);
    r.pull(1_000);
    r.handle(PlayerCmd::PreviewFade { ms: 50 });
    // 50 ms is 400 frames at the rig's rate.
    for _ in 0..1_000 {
        if r.faded() {
            break;
        }
        r.pull(500);
    }
    assert!(r.faded());
    assert_eq!(peak(&r.pull(500)), 0.0);
    r.tick();
    let status = r.status();
    assert!(!status.playing);
    assert_eq!(status.track_id, None);
    assert!(r.sink().empty());
    assert!(r.engine.snippet.is_none());
}

#[test]
fn a_fade_never_touches_a_library_track() {
    let mut r = rig();
    let queue = r.library(2);
    r.handle(PlayerCmd::Play { queue, index: 0 });
    r.handle(PlayerCmd::PreviewFade { ms: 10 });
    r.pull(4_000);
    r.tick();
    let status = r.status();
    assert!(status.playing);
    assert_eq!(status.track_id, Some(1));
    assert!(peak(&r.pull(2_000)) > 0.9 * TONE_PEAK);
}

#[test]
fn play_pause_and_resume_stop_a_snippet() {
    let cmds: [fn() -> PlayerCmd; 3] = [
        || PlayerCmd::TogglePlay,
        || PlayerCmd::Pause,
        || PlayerCmd::Resume,
    ];
    for cmd in cmds {
        let mut r = rig();
        r.flat_snippet(0.35);
        r.pull(1_000);
        r.handle(cmd());
        let status = r.status();
        assert!(!status.playing);
        assert_eq!(status.track_id, None);
        assert!(r.sink().empty());
        assert!(r.engine.stop_at_frame.is_none());
        // A late fade finds nothing to act on.
        r.handle(PlayerCmd::PreviewFade { ms: 50 });
        r.tick();
        assert!(!r.status().playing);
    }
}

#[test]
fn a_snippet_is_refused_over_a_stream_and_leaves_the_item_paused() {
    let mut r = rig();
    let (item, mut p) = live();
    r.start(item, &mut p);
    r.handle(PlayerCmd::Pause);
    r.flat_snippet(0.35);
    assert!(r.engine.snippet.is_none());
    let status = r.status();
    assert_eq!(status.track_id, Some(ID));
    assert!(!status.playing);
    assert_eq!(r.stream().phase, StreamPhase::Paused);
    assert!(!p.control.is_cancelled());
}

#[test]
fn play_at_replaces_the_queue_and_opens_near_its_seconds() {
    let mut r = rig();
    let queue = r.library(2);
    r.handle(PlayerCmd::Play { queue, index: 0 });
    r.flat_snippet(0.35);
    r.pull(2_000);
    let before = start_seq(&r);
    let queue = r.library(3);
    r.handle(PlayerCmd::PlayAt {
        queue,
        index: 1,
        secs: 4.0,
        ramp_ms: 800,
        expect_seq: None,
    });
    let status = r.status();
    assert_eq!(status.track_id, Some(2));
    assert!(status.playing);
    assert_eq!(r.queue_ids(), vec![1, 2, 3]);
    assert_eq!(status.start_seq, before + 1);
    assert!((r.engine.position_secs() - 4.0).abs() < SLACK);
    assert!(r.engine.snippet.is_none());
}

#[test]
fn a_continued_track_ramps_from_the_snippet_gain_to_unity() {
    let mut r = rig();
    r.flat_snippet(0.35);
    r.pull(2_000);
    let queue = r.library(1);
    r.handle(PlayerCmd::PlayAt {
        queue,
        index: 0,
        secs: 2.0,
        ramp_ms: 800,
        expect_seq: None,
    });
    // 800 ms is 6_400 frames at the rig's rate: the first ones are near the snippet's level.
    let start = peak(&r.pull(400));
    assert!(start < 0.5 * TONE_PEAK, "the ramp starts low: {start}");
    assert!(r.hears_above(0.98, 200_000), "the ramp reaches unity");
    assert!(peak(&r.pull(2_000)) > 0.98 * TONE_PEAK, "and stays there");
    // A pause and resume carry on at unity.
    r.handle(PlayerCmd::TogglePlay);
    r.handle(PlayerCmd::TogglePlay);
    assert!(r.status().playing);
}

#[test]
fn the_next_track_never_inherits_a_ramp() {
    let mut r = rig();
    let queue = r.library(2);
    // A ramp far longer than what is left of the track, so it is still low at the track's end.
    r.handle(PlayerCmd::PlayAt {
        queue,
        index: 0,
        secs: 9.0,
        ramp_ms: 30_000,
        expect_seq: None,
    });
    r.play_until(2);
    // An inherited ramp would still be under half the tone two seconds in.
    assert!(r.hears_above(0.98, 2 * 2 * RATE as usize + 50_000));
}

#[test]
fn a_continued_track_whose_seek_fails_plays_from_its_top() {
    let mut r = rig();
    let queue = r.library(2);
    r.handle(PlayerCmd::PlayAt {
        queue,
        index: 0,
        secs: 50.0,
        ramp_ms: 0,
        expect_seq: None,
    });
    let status = r.status();
    assert_eq!(status.track_id, Some(1));
    assert!(status.playing);
    assert!(r.engine.position_secs() < SLACK);
}

#[test]
fn a_snippet_logs_no_play() {
    let mut r = rig();
    r.flat_snippet(0.35);
    for _ in 0..1_000 {
        if !r.sounding() {
            break;
        }
        r.pull(500);
        r.tick();
    }
    assert!(!r.sounding(), "the snippet plays out");
    assert!(!r.emitted("player:played"));
}

#[test]
fn a_play_over_a_snippet_starts_at_unity() {
    let mut r = rig();
    r.flat_snippet(0.35);
    r.pull(2_000);
    let queue = r.library(1);
    r.handle(PlayerCmd::Play { queue, index: 0 });
    assert!(r.hears_above(0.98, 200_000));
    // A ramp would hold the tone under unity for most of its first 800 ms.
    let at = r.engine.position_secs();
    assert!(at < 0.6, "unity heard at {at} s");
}

#[test]
fn a_volume_change_during_a_snippet_keeps_its_envelope_under_the_new_volume() {
    let mut r = rig();
    r.flat_snippet(0.5);
    r.pull(2_000);
    r.handle(PlayerCmd::SetVolume(0.5));
    let want = TONE_PEAK * 0.5 * 0.5;
    let settled = (0..100).any(|_| (peak(&r.pull(800)) - want).abs() < 0.02);
    assert!(
        settled,
        "the snippet settles at its level under the new volume"
    );
    assert!(r.sounding());
    assert_eq!(r.status().volume, 0.5);
    assert!(r.engine.snippet.is_some());
}

#[test]
fn a_preview_asked_against_a_stale_start_count_is_dropped() {
    let mut r = rig();
    let queue = r.library(2);
    r.handle(PlayerCmd::Play { queue, index: 0 });
    let path = r.track(9).path;
    let stale = start_seq(&r) - 1;
    r.handle(PlayerCmd::Preview {
        path: path.clone(),
        start_secs: 1.0,
        end_secs: 3.0,
        envelope: Some(Envelope::new(0.35, 0, 0)),
        expect_seq: Some(stale),
    });
    assert_eq!(r.status().track_id, Some(1));
    assert!(r.engine.snippet.is_none());

    r.handle(PlayerCmd::Stop);
    let seq = start_seq(&r);
    r.handle(PlayerCmd::Preview {
        path,
        start_secs: 1.0,
        end_secs: 3.0,
        envelope: Some(Envelope::new(0.35, 0, 0)),
        expect_seq: Some(seq),
    });
    assert!(r.sounding());
    assert!(r.engine.snippet.is_some());
}

#[test]
fn a_snippet_stop_acts_only_on_a_snippet_under_its_start_count() {
    let mut r = rig();
    r.flat_snippet(0.35);
    let seq = start_seq(&r);
    r.handle(PlayerCmd::PreviewStop {
        expect_seq: seq + 1,
    });
    assert!(r.sounding(), "a stale stop leaves the snippet alone");
    r.handle(PlayerCmd::PreviewStop { expect_seq: seq });
    assert!(!r.status().playing);
    assert!(r.engine.stop_at_frame.is_none());

    let queue = r.library(2);
    r.handle(PlayerCmd::Play { queue, index: 0 });
    r.handle(PlayerCmd::PreviewStop {
        expect_seq: start_seq(&r),
    });
    let status = r.status();
    assert!(status.playing, "a library track is never stopped by it");
    assert_eq!(status.track_id, Some(1));
}

#[test]
fn a_continue_under_the_snippet_start_count_continues_it() {
    let mut r = rig();
    r.flat_snippet(0.35);
    r.pull(2_000);
    let seq = start_seq(&r);
    let queue = r.library(3);
    r.handle(PlayerCmd::PlayAt {
        queue,
        index: 1,
        secs: 4.0,
        ramp_ms: 800,
        expect_seq: Some(seq),
    });
    assert_eq!(r.status().track_id, Some(2));
    assert!((r.engine.position_secs() - 4.0).abs() < SLACK);
}

#[test]
fn a_continue_that_lost_its_snippet_plays_from_the_top() {
    // Something else started since the snippet's request.
    let mut r = rig();
    r.flat_snippet(0.35);
    r.pull(2_000);
    let stale = start_seq(&r);
    let queue = r.library(2);
    r.handle(PlayerCmd::Play { queue, index: 1 });
    let queue = r.library(3);
    r.handle(PlayerCmd::PlayAt {
        queue,
        index: 1,
        secs: 4.0,
        ramp_ms: 800,
        expect_seq: Some(stale),
    });
    let status = r.status();
    assert_eq!(status.track_id, Some(1));
    assert!(status.playing);
    assert_eq!(status.start_seq, stale + 2);
    assert!(r.engine.position_secs() < SLACK);
    assert!(r.hears_above(0.98, 6_000), "no ramp");

    // The snippet played out under the same start count.
    let mut r = rig();
    r.flat_snippet(0.35);
    let seq = start_seq(&r);
    for _ in 0..1_000 {
        if !r.sounding() {
            break;
        }
        r.pull(500);
        r.tick();
    }
    let queue = r.library(3);
    r.handle(PlayerCmd::PlayAt {
        queue,
        index: 1,
        secs: 4.0,
        ramp_ms: 800,
        expect_seq: Some(seq),
    });
    assert_eq!(r.status().track_id, Some(1));
    assert!(r.engine.position_secs() < SLACK);
}
