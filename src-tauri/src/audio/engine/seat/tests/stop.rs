/*
 * Stop empties the queue from any state the library holds. Over a sounding preview it ends only the
 * preview, as `EndPreview` does, and a queue that stops by itself keeps its rows but holds no file.
 */

use super::*;
use crate::audio::Envelope;
use crate::file_writes::in_use::in_use;

impl Rig {
    fn audition(&mut self, envelope: Option<Envelope>) {
        let path = self.track(9).path;
        self.handle(PlayerCmd::Preview {
            path,
            start_secs: 0.0,
            end_secs: 0.5,
            envelope,
            expect_seq: None,
        });
    }

    fn held(&self) -> Vec<i64> {
        in_use(&self.status(), &mirror(self))
    }
}

fn playing(n: i64) -> Rig {
    let mut r = rig();
    let queue = r.library(n);
    r.handle(PlayerCmd::Play { queue, index: 0 });
    r
}

#[test]
fn a_stop_empties_the_queue_and_its_mirror() {
    for pause in [false, true] {
        let mut r = playing(3);
        if pause {
            r.handle(PlayerCmd::Pause);
        }
        r.handle(PlayerCmd::Stop);
        let status = r.status();
        assert_eq!(status.track_id, None);
        assert_eq!((status.queue_index, status.queue_len), (0, 0));
        assert!(mirror(&r).ids.is_empty());
        assert!(r.held().is_empty());
        // An editor closing has nothing to bring back.
        r.handle(PlayerCmd::RestoreLibrary {
            secs: 1.0,
            playing: true,
        });
        assert_eq!(r.status().track_id, None);
    }
}

#[test]
fn a_stop_over_a_preview_keeps_the_queue() {
    for cmd in [PlayerCmd::Stop, PlayerCmd::EndPreview] {
        let mut r = playing(3);
        r.handle(PlayerCmd::Pause);
        r.audition(None);
        assert_eq!(r.held(), [1, 2]);
        r.handle(cmd);
        assert!(!r.status().playing);
        assert_eq!(r.queue_ids(), [1, 2, 3]);
        assert!(r.held().is_empty());
        r.handle(PlayerCmd::RestoreLibrary {
            secs: 0.0,
            playing: false,
        });
        assert_eq!(r.status().track_id, Some(1));
    }
}

#[test]
fn a_preview_ended_by_itself_costs_nothing_to_end_again() {
    let mut r = playing(2);
    r.handle(PlayerCmd::Pause);
    r.audition(None);
    for _ in 0..1_000 {
        if !r.status().playing {
            break;
        }
        r.pull(500);
        r.tick();
    }
    assert!(!r.status().playing, "the preview never ended");
    r.handle(PlayerCmd::EndPreview);
    assert_eq!(r.queue_ids(), [1, 2]);
}

#[test]
fn a_stop_or_a_toggle_over_a_snippet_keeps_the_queue() {
    for cmd in [PlayerCmd::Stop, PlayerCmd::TogglePlay] {
        let mut r = playing(2);
        // A queue that stopped by itself, so no track is lent to the snippet.
        r.handle(PlayerCmd::Jump(1));
        r.handle(PlayerCmd::Next);
        r.audition(Some(Envelope::new(0.35, 0, 0)));
        r.handle(cmd);
        assert!(r.engine.snippet.is_none());
        assert_eq!(r.queue_ids(), [1, 2]);
    }
}

#[test]
fn a_queue_played_to_its_end_holds_nothing() {
    let mut r = playing(2);
    r.handle(PlayerCmd::Jump(1));
    r.handle(PlayerCmd::Next);
    assert_eq!(r.status().track_id, None);
    assert_eq!(r.queue_ids(), [1, 2]);
    assert!(r.held().is_empty());
}
