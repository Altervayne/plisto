/*
 * The listen accounting: when a listen first sounded, how long it was heard, what the screen showed
 * meanwhile, and the skip a listen ended early reports. Time is read off the frames the output pulled,
 * so the figures below are the frames the test pulled, give or take the primer and a call's service.
 */

use super::*;
use crate::audio::{Envelope, PlayReport, SkipReport};

// Samples in one second of the two-channel rig output.
const SECOND: usize = 2 * RATE as usize;

impl Rig {
    /// Pulls `secs` of output, ticking between pulls as the idle loop would.
    fn listen_for(&mut self, secs: f64) {
        let samples = (secs * SECOND as f64) as usize;
        let mut pulled = 0;
        while pulled < samples {
            let n = 1_000.min(samples - pulled);
            self.pull(n);
            pulled += n;
            self.tick();
        }
    }

    fn reports<T: serde::de::DeserializeOwned>(&self, event: &str) -> Vec<T> {
        self.log
            .lock()
            .unwrap()
            .iter()
            .filter(|(e, _)| e == event)
            .map(|(_, v)| serde_json::from_value(v.clone()).expect("a report"))
            .collect()
    }

    fn plays(&self) -> Vec<PlayReport> {
        self.reports("player:played")
    }

    fn skips(&self) -> Vec<SkipReport> {
        self.reports("player:skipped")
    }

    fn screen(&mut self, kind: Option<&str>, karaoke: bool) {
        self.handle(PlayerCmd::SetScreen(Screen {
            kind: kind.map(str::to_string),
            karaoke,
        }));
    }
}

fn unix_now() -> i64 {
    std::time::SystemTime::now()
        .duration_since(std::time::UNIX_EPOCH)
        .map(|d| d.as_secs() as i64)
        .unwrap_or(0)
}

#[test]
fn a_listen_reports_its_start_and_the_time_heard_without_pauses_or_seeks() {
    let mut r = rig();
    let before = unix_now();
    let queue = r.library(2);
    r.handle(PlayerCmd::Play { queue, index: 0 });
    r.listen_for(2.0);

    // Paused, the output plays silence and the source does not move.
    r.handle(PlayerCmd::Pause);
    r.listen_for(2.0);
    r.handle(PlayerCmd::Resume);
    // The jump past the half mark adds nothing; the second after it does, and latches the half.
    r.handle(PlayerCmd::Seek(7.0));
    r.listen_for(1.0);
    r.handle(PlayerCmd::Stop);

    let plays = r.plays();
    assert_eq!(plays.len(), 1, "a manual end past half is a partial play");
    let play = &plays[0];
    assert_eq!(play.track_id, 1);
    assert!(!play.completed);
    assert_eq!(
        play.listened_secs,
        Some(3),
        "two seconds, then one after the seek"
    );
    let started = play.started_at.expect("the listen sounded");
    assert!(
        started >= before && started <= unix_now(),
        "started at {started}"
    );
    assert_eq!(play.shuffled, Some(false));
    assert_eq!(play.visualizer_kind, None, "no visualizer was reported");
    assert_eq!(play.karaoke_secs, Some(0));
    assert!(r.skips().is_empty());
}

#[test]
fn a_track_played_out_reports_a_completed_listen_and_the_next_starts_from_zero() {
    let mut r = rig();
    let queue = r.library(2);
    r.handle(PlayerCmd::Play { queue, index: 0 });
    r.listen_for(1.5);
    // Track 1 plays out across the gapless boundary into track 2.
    gapless_boundary(&mut r);
    assert_eq!(r.status().track_id, Some(2));
    r.listen_for(2.0);
    r.handle(PlayerCmd::Stop);

    let plays = r.plays();
    assert_eq!(plays.len(), 1);
    assert!(plays[0].completed);
    assert_eq!(
        plays[0].listened_secs,
        Some(2),
        "a second and a half, then the half second after the seek"
    );
    let skips = r.skips();
    assert_eq!(skips.len(), 1, "track 2 ended by hand before its half");
    assert_eq!(skips[0].track_id, 2);
    assert_eq!(
        skips[0].listened_secs, 2,
        "track 2 counts only its own frames"
    );
}

#[test]
fn a_manual_end_before_half_emits_a_skip_and_no_play() {
    let mut r = rig();
    let before = unix_now();
    let queue = r.library(3);
    r.handle(PlayerCmd::Play { queue, index: 0 });
    r.listen_for(1.0);
    r.handle(PlayerCmd::Next);

    assert!(r.plays().is_empty(), "a skip is no play");
    let skips = r.skips();
    assert_eq!(skips.len(), 1);
    let skip = &skips[0];
    assert_eq!(skip.track_id, 1);
    assert_eq!(skip.listened_secs, 1);
    assert!(skip.started_at >= before && skip.started_at <= unix_now());
    assert!(!skip.shuffled);

    // The same listen never reports twice, whatever ends it next.
    r.listen_for(0.5);
    r.handle(PlayerCmd::Stop);
    r.handle(PlayerCmd::Stop);
    let tracks: Vec<i64> = r.skips().iter().map(|s| s.track_id).collect();
    assert_eq!(tracks, vec![1, 2]);
}

#[test]
fn a_listen_that_never_sounded_is_no_skip() {
    let mut r = rig();
    let queue = r.library(2);
    // A restored session sits paused; ending it unheard logs nothing.
    r.handle(PlayerCmd::Load {
        queue,
        index: 0,
        secs: 3.0,
    });
    r.listen_for(0.5);
    r.handle(PlayerCmd::Next);
    r.handle(PlayerCmd::Stop);
    assert!(r.plays().is_empty());
    let tracks: Vec<i64> = r.skips().iter().map(|s| s.track_id).collect();
    assert!(!tracks.contains(&1), "the loaded track was never heard");
}

#[test]
fn a_snippet_never_reports_a_play_or_a_skip() {
    let mut r = rig();
    let path = r.track(9).path;
    r.handle(PlayerCmd::Preview {
        path,
        start_secs: 1.0,
        end_secs: 3.0,
        envelope: Some(Envelope::new(0.35, 0, 0)),
        expect_seq: None,
    });
    r.listen_for(1.0);
    r.handle(PlayerCmd::Stop);
    assert!(r.plays().is_empty());
    assert!(r.skips().is_empty());
}

#[test]
fn a_lend_keeps_the_listen_and_the_snippet_adds_nothing() {
    let mut r = rig();
    let queue = r.library(2);
    r.handle(PlayerCmd::Play { queue, index: 0 });
    r.listen_for(2.0);
    r.handle(PlayerCmd::Pause);
    let path = r.track(9).path;
    r.handle(PlayerCmd::Preview {
        path,
        start_secs: 1.0,
        end_secs: 4.0,
        envelope: Some(Envelope::new(0.35, 0, 0)),
        expect_seq: Some(r.engine.start_seq),
    });
    assert!(r.engine.lent.is_some(), "the snippet borrowed the sink");
    r.listen_for(1.5);
    // Resume takes the track back playing, its listen where it stood.
    r.handle(PlayerCmd::Resume);
    assert!(r.engine.lent.is_none());
    r.listen_for(1.0);
    r.handle(PlayerCmd::Next);

    let skips = r.skips();
    assert_eq!(skips.len(), 1);
    assert_eq!(skips[0].track_id, 1);
    assert_eq!(
        skips[0].listened_secs, 3,
        "two seconds before the lend, one after"
    );
    assert!(r.plays().is_empty());
}

#[test]
fn the_screen_counts_the_longest_shown_kind_and_the_karaoke_time() {
    let mut r = rig();
    let queue = r.library(1);
    r.handle(PlayerCmd::Play { queue, index: 0 });
    let seqs = (r.status().start_seq, r.status().seek_seq);
    r.screen(Some("ridge"), false);
    r.listen_for(3.0);
    r.screen(None, true);
    r.listen_for(1.0);
    r.screen(Some("orrery"), true);
    r.listen_for(1.0);
    assert!(
        !r.sink().is_paused(),
        "a screen report leaves playback alone"
    );
    assert_eq!((r.status().start_seq, r.status().seek_seq), seqs);
    // Played out from 9 s: one more second of orrery.
    r.handle(PlayerCmd::Seek(9.0));
    r.pull_until_drained();
    r.tick();

    let plays = r.plays();
    assert_eq!(plays.len(), 1);
    let play = &plays[0];
    assert!(play.completed);
    assert_eq!(play.listened_secs, Some(6));
    assert_eq!(
        play.visualizer_kind.as_deref(),
        Some("ridge"),
        "three seconds of ridge against two of orrery"
    );
    assert_eq!(play.karaoke_secs, Some(3));
}

#[test]
fn a_screen_report_during_a_lend_leaves_the_snippet_sounding() {
    let mut r = rig();
    let queue = r.library(2);
    r.handle(PlayerCmd::Play { queue, index: 0 });
    r.listen_for(1.0);
    r.handle(PlayerCmd::Pause);
    let path = r.track(9).path;
    r.handle(PlayerCmd::Preview {
        path,
        start_secs: 1.0,
        end_secs: 4.0,
        envelope: Some(Envelope::new(0.35, 0, 0)),
        expect_seq: Some(r.engine.start_seq),
    });
    r.screen(Some("ridge"), false);
    assert!(r.status().snippet, "the snippet still sounds");
    assert!(r.engine.lent.is_some(), "the track stays lent");
}
