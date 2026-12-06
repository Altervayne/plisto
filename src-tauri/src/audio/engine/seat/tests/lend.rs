/*
 * A snippet over a paused library track: the track stays current and paused in the status while the
 * snippet has the sink, comes back where it stood, and neither moves the start count nor counts a
 * listen.
 */

use super::*;
use crate::audio::Envelope;

impl Rig {
    /// Track 1 of a two-track queue, paused at 4 s.
    fn paused_at_four(&mut self) {
        let queue = self.library(2);
        self.handle(PlayerCmd::Play { queue, index: 0 });
        self.handle(PlayerCmd::Seek(4.0));
        self.handle(PlayerCmd::Pause);
    }

    /// A snippet of track 9 between `start` and `end`, at a flat level.
    fn snippet_between(&mut self, start: f64, end: f64) {
        let path = self.track(9).path;
        self.handle(PlayerCmd::Preview {
            path,
            start_secs: start,
            end_secs: end,
            envelope: Some(Envelope::new(0.35, 0, 0)),
            expect_seq: Some(self.engine.start_seq),
        });
    }

    /// Pulls and ticks until the snippet has played out.
    fn play_out_snippet(&mut self) {
        for _ in 0..1_000 {
            if !self.status().snippet {
                return;
            }
            self.pull(500);
            self.tick();
        }
        panic!("the snippet never ended");
    }

    /// The status shows track 1 paused at 4 s on the two-track queue, under `seq`.
    fn shows_paused_at_four(&self, seq: u64) {
        let status = self.status();
        assert_eq!(status.track_id, Some(1));
        assert!(!status.playing);
        assert!(
            (status.position_secs - 4.0).abs() < SLACK,
            "at {}",
            status.position_secs
        );
        assert_eq!((status.queue_index, status.queue_len), (0, 2));
        assert_eq!(status.start_seq, seq);
    }
}

#[test]
fn a_paused_track_stays_current_under_a_snippet() {
    let mut r = rig();
    r.paused_at_four();
    let seq = start_seq(&r);
    r.snippet_between(1.0, 3.0);
    assert!(r.status().snippet);
    assert!(r.engine.stop_at_frame.is_some(), "the snippet has the sink");
    r.shows_paused_at_four(seq);
    r.pull(2_000);
    r.tick();
    r.shows_paused_at_four(seq);
}

#[test]
fn a_snippet_end_leaves_the_track_paused_where_it_stood() {
    let mut r = rig();
    r.paused_at_four();
    let seq = start_seq(&r);
    r.snippet_between(1.0, 1.5);
    r.play_out_snippet();
    r.shows_paused_at_four(seq);
    assert!(r.engine.lent.is_none(), "the track is back on the sink");
    assert!(r.sink().is_paused());

    r.handle(PlayerCmd::Resume);
    let status = r.status();
    assert!(status.playing);
    assert_eq!(status.track_id, Some(1));
    assert!((r.engine.position_secs() - 4.0).abs() < SLACK);
    assert_eq!(status.start_seq, seq, "a return is no start");
}

#[test]
fn a_play_or_resume_during_a_snippet_resumes_the_track_at_its_position() {
    let cmds: [fn() -> PlayerCmd; 2] = [|| PlayerCmd::TogglePlay, || PlayerCmd::Resume];
    for cmd in cmds {
        let mut r = rig();
        r.paused_at_four();
        let seq = start_seq(&r);
        r.snippet_between(1.0, 3.0);
        r.pull(1_000);
        r.handle(cmd());
        let status = r.status();
        assert!(status.playing);
        assert!(!status.snippet);
        assert_eq!(status.track_id, Some(1));
        assert_eq!(status.start_seq, seq);
        assert!((r.engine.position_secs() - 4.0).abs() < SLACK);
        assert!(r.engine.stop_at_frame.is_none());
    }
}

#[test]
fn a_pause_or_a_snippet_stop_ends_only_the_snippet() {
    let mut r = rig();
    r.paused_at_four();
    let seq = start_seq(&r);
    r.snippet_between(1.0, 3.0);
    r.handle(PlayerCmd::Pause);
    assert!(!r.status().snippet);
    r.shows_paused_at_four(seq);

    r.snippet_between(1.0, 3.0);
    r.handle(PlayerCmd::PreviewStop { expect_seq: seq });
    assert!(!r.status().snippet);
    r.shows_paused_at_four(seq);
}

#[test]
fn a_play_during_a_snippet_replaces_the_track() {
    let mut r = rig();
    r.paused_at_four();
    let seq = start_seq(&r);
    r.snippet_between(1.0, 3.0);
    let queue = r.library(3);
    r.handle(PlayerCmd::Play { queue, index: 2 });
    let status = r.status();
    assert_eq!(status.track_id, Some(3));
    assert!(status.playing);
    assert_eq!((status.queue_index, status.queue_len), (2, 3));
    assert_eq!(status.start_seq, seq + 1);
    assert!(r.engine.position_secs() < SLACK);
    assert!(r.engine.lent.is_none());
}

#[test]
fn a_queue_edit_during_a_snippet_keeps_the_track_paused_and_current() {
    let mut r = rig();
    r.paused_at_four();
    let seq = start_seq(&r);
    r.snippet_between(1.0, 3.0);
    let more = vec![r.track(5)];
    r.handle(PlayerCmd::Enqueue(more));
    let status = r.status();
    assert_eq!(status.track_id, Some(1));
    assert!(!status.playing);
    assert!(!status.snippet);
    assert_eq!(r.queue_ids(), vec![1, 2, 5]);
    assert_eq!(status.start_seq, seq);
    assert!((r.engine.position_secs() - 4.0).abs() < SLACK);
}

#[test]
fn a_snippet_and_the_return_count_no_listen() {
    let mut r = rig();
    let queue = r.library(2);
    r.handle(PlayerCmd::Play { queue, index: 0 });
    r.handle(PlayerCmd::Seek(1.0));
    r.handle(PlayerCmd::Pause);
    // Past the half mark of the snippet's own file, so its play head would latch it.
    r.snippet_between(6.0, 7.0);
    r.play_out_snippet();
    r.handle(PlayerCmd::Resume);
    r.handle(PlayerCmd::Stop);
    assert!(!r.emitted("player:played"));

    let queue = r.library(2);
    r.handle(PlayerCmd::Play { queue, index: 0 });
    r.handle(PlayerCmd::Pause);
    r.snippet_between(6.0, 7.0);
    r.play_out_snippet();
    let queue = r.library(2);
    r.handle(PlayerCmd::Play { queue, index: 1 });
    assert!(!r.emitted("player:played"));
}

/// What a command leaves: the current track, whether it plays, the cursor, the queue length, the
/// start count and the play head.
type Outcome = (Option<i64>, bool, usize, usize, u64, f64);

fn outcome(r: &Rig) -> Outcome {
    let s = r.status();
    let secs = (s.position_secs * 2.0).round() / 2.0;
    (
        s.track_id,
        s.playing,
        s.queue_index,
        s.queue_len,
        s.start_seq,
        secs,
    )
}

/// Runs `cmd` over track 1 paused at 4 s, with and without a snippet sounding: the snippet makes no
/// difference to what the command does.
fn same_as_without_snippet(cmd: impl Fn(&Rig) -> PlayerCmd) {
    let mut runs = Vec::new();
    for with_snippet in [false, true] {
        let mut r = rig();
        r.paused_at_four();
        if with_snippet {
            r.snippet_between(1.0, 3.0);
        }
        let c = cmd(&r);
        r.handle(c);
        assert!(!r.status().snippet);
        assert!(r.engine.lent.is_none());
        runs.push(outcome(&r));
    }
    assert_eq!(runs[0], runs[1]);
}

#[test]
fn a_snippet_is_refused_over_a_playing_track() {
    let mut r = rig();
    let queue = r.library(2);
    r.handle(PlayerCmd::Play { queue, index: 0 });
    r.snippet_between(1.0, 3.0);
    let status = r.status();
    assert!(!status.snippet);
    assert!(status.playing);
    assert_eq!(status.track_id, Some(1));
    assert!(r.engine.stop_at_frame.is_none());
}

#[test]
fn seek_next_jump_and_removing_the_lent_row_act_as_over_the_paused_track() {
    same_as_without_snippet(|_| PlayerCmd::Seek(2.0));
    same_as_without_snippet(|_| PlayerCmd::Next);
    same_as_without_snippet(|_| PlayerCmd::Jump(1));
    same_as_without_snippet(|_| PlayerCmd::RemoveQueueItem { index: 0 });
}

#[test]
fn a_lyrics_preview_and_a_restore_act_as_over_the_paused_track() {
    same_as_without_snippet(|r| PlayerCmd::Preview {
        path: r.dir.path.join("t1.wav"),
        start_secs: 0.0,
        end_secs: 0.5,
        envelope: None,
        expect_seq: None,
    });
    same_as_without_snippet(|_| PlayerCmd::RestoreLibrary {
        secs: 6.0,
        playing: false,
    });
}

#[test]
fn a_stream_started_during_a_snippet_parks_the_track_where_it_stood() {
    let mut r = rig();
    r.paused_at_four();
    r.snippet_between(1.0, 3.0);
    let (item, mut p) = live();
    r.start(item, &mut p);
    assert!(!r.status().snippet);
    let parked = r.stream().parked.expect("the track is parked");
    assert_eq!(parked.track_id, 1);
    assert!(
        (parked.secs - 4.0).abs() < SLACK,
        "parked at {}",
        parked.secs
    );
}

#[test]
fn a_continue_from_a_snippet_over_a_lent_track_replaces_the_queue() {
    let mut r = rig();
    r.paused_at_four();
    let seq = start_seq(&r);
    r.snippet_between(1.0, 3.0);
    r.pull(1_000);
    let queue = r.library(3);
    r.handle(PlayerCmd::PlayAt {
        queue,
        index: 1,
        secs: 5.0,
        ramp_ms: 800,
        expect_seq: Some(seq),
    });
    let status = r.status();
    assert_eq!(status.track_id, Some(2));
    assert!(status.playing);
    assert_eq!(status.queue_len, 3);
    assert_eq!(status.start_seq, seq + 1);
    assert!((r.engine.position_secs() - 5.0).abs() < SLACK);
    assert!(r.engine.lent.is_none());
}

#[test]
fn the_feed_sees_the_lent_track_paused_and_hears_a_stop() {
    let mut r = rig();
    let feed = r.hub.attach(false).expect("attaches");
    r.paused_at_four();
    feed.events.try_iter().count();
    r.snippet_between(1.0, 3.0);
    r.handle(PlayerCmd::SetVolume(0.5));
    r.handle(PlayerCmd::FeedSnapshot);
    let events: Vec<FeedEvent> = feed.events.try_iter().collect();
    let seen: Vec<_> = events
        .iter()
        .map(|e| (e.cause, e.state.transport))
        .collect();
    assert_eq!(
        seen,
        vec![
            (FeedCause::Volume, Transport::Paused),
            (FeedCause::Snapshot, Transport::Paused)
        ]
    );
    assert!(events
        .iter()
        .all(|e| (e.state.position_secs - 4.0).abs() < SLACK));
    assert!(events.iter().all(|e| e.state.sample_rate == RATE));

    r.handle(PlayerCmd::Stop);
    assert_eq!(
        feed_events(&feed.events),
        vec![(FeedCause::Stop, Transport::Stopped)]
    );

    // A Play during a snippet whose every file is dead stops the lent track for the feed too.
    r.paused_at_four();
    r.snippet_between(1.0, 3.0);
    feed.events.try_iter().count();
    let dead = QueueTrack {
        path: r.dir.path.join("gone.wav"),
        ..r.track(1)
    };
    r.handle(PlayerCmd::Play {
        queue: vec![dead],
        index: 0,
    });
    assert_eq!(
        feed_events(&feed.events),
        vec![(FeedCause::Stop, Transport::Stopped)]
    );
}

#[test]
fn a_load_during_a_snippet_that_fails_leaves_the_track_paused() {
    let mut r = rig();
    r.paused_at_four();
    let seq = start_seq(&r);
    r.snippet_between(1.0, 3.0);
    let dead = QueueTrack {
        path: r.dir.path.join("gone.wav"),
        ..r.track(7)
    };
    r.handle(PlayerCmd::Load {
        queue: vec![dead],
        index: 0,
        secs: 0.0,
    });
    r.shows_paused_at_four(seq);
    assert!(r.engine.lent.is_none());
}

#[test]
fn a_track_that_will_not_reopen_leaves_a_stopped_queue_like_a_stop() {
    let mut runs = Vec::new();
    for with_snippet in [false, true] {
        let mut r = rig();
        r.paused_at_four();
        if with_snippet {
            r.snippet_between(1.0, 1.5);
            std::fs::remove_file(r.dir.path.join("t1.wav")).expect("removes the file");
            r.play_out_snippet();
        } else {
            r.handle(PlayerCmd::Stop);
        }
        let status = r.status();
        assert_eq!(status.track_id, None);
        assert_eq!((status.queue_index, status.queue_len), (0, 2));
        let more = vec![r.track(5)];
        r.handle(PlayerCmd::Enqueue(more));
        let status = r.status();
        runs.push((status.track_id, status.playing, status.queue_len));
    }
    assert_eq!(runs[0], runs[1]);
}
