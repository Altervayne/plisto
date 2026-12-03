/*
 * The album context a library source opens with, heard through the output under Smart levelling:
 * taken from the play order when a source opens, and kept by a seek, a restore after a preview and a
 * parked track's reseat, even after a queue edit breaks the album order around the track.
 */

use super::*;
use crate::audio::AlbumSlot;
use crate::sound_settings::{Levelling, SoundSettings};

// The album gain of the test album: far enough from the 0 dB track gain to hear which one applies.
const ALBUM_DB: f32 = -12.0;

impl Rig {
    /// Tracks `1..=n` filed in album 7 in order, under Smart levelling.
    fn filed_album(&mut self, n: i64) -> Vec<QueueTrack> {
        self.handle(PlayerCmd::SetSound(SoundSettings {
            levelling: Levelling::Smart,
            ..SoundSettings::default()
        }));
        (1..=n)
            .map(|id| QueueTrack {
                album_gain_db: Some(ALBUM_DB),
                album: Some(AlbumSlot {
                    id: 7,
                    pos: (id - 1) as u32,
                }),
                ..self.track(id)
            })
            .collect()
    }

    /// Whether the playing source is levelled by the album gain. The test tone peaks near 0.92;
    /// the album gain takes it near 0.23.
    fn album_levelled(&mut self) -> bool {
        self.pull(4_000);
        let peak = self.pull(4_000).iter().fold(0.0f32, |m, s| m.max(s.abs()));
        assert!(peak > 0.1, "the track sounds: {peak}");
        peak < 0.5
    }

    /// Moves track 2 of a three-track album between 3 and 1, so it has no album neighbour.
    fn break_album_order(&mut self) {
        self.handle(PlayerCmd::MoveQueueItem { from: 0, to: 2 });
        self.handle(PlayerCmd::MoveQueueItem { from: 0, to: 1 });
        assert_eq!(self.queue_ids(), vec![3, 2, 1]);
    }
}

#[test]
fn an_album_played_in_order_opens_with_album_context() {
    let mut r = rig();
    let queue = r.filed_album(3);
    r.handle(PlayerCmd::Play { queue, index: 1 });
    assert!(r.album_levelled());
    r.break_album_order();
    // A fresh open in the broken order levels by track.
    r.handle(PlayerCmd::Jump(1));
    assert_eq!(r.status().track_id, Some(2));
    assert!(!r.album_levelled());
}

#[test]
fn a_seek_keeps_the_album_context_of_the_playing_track() {
    let mut r = rig();
    let queue = r.filed_album(3);
    r.handle(PlayerCmd::Play { queue, index: 1 });
    assert!(r.album_levelled());
    r.break_album_order();
    r.handle(PlayerCmd::Seek(1.0));
    assert_eq!(r.status().track_id, Some(2));
    assert!(r.album_levelled(), "the playing track keeps its level");
}

#[test]
fn a_restore_after_a_preview_keeps_the_album_context() {
    let mut r = rig();
    let queue = r.filed_album(3);
    r.handle(PlayerCmd::Play { queue, index: 1 });
    assert!(r.album_levelled());
    r.enter_editor();
    r.preview();
    r.break_album_order();
    r.handle(PlayerCmd::RestoreLibrary {
        secs: 0.25,
        playing: true,
    });
    assert_eq!(r.status().track_id, Some(2));
    assert!(r.album_levelled(), "the restored track keeps its level");
}

#[test]
fn a_reseated_parked_track_keeps_the_album_context() {
    let mut r = rig();
    let queue = r.filed_album(3);
    r.handle(PlayerCmd::Play { queue, index: 1 });
    assert!(r.album_levelled());
    let (item, mut p) = live();
    r.start(item, &mut p);
    r.break_album_order();
    r.pull_until_starved(&p.control);
    r.tick();
    p.push(REBUFFER_CHUNKS);
    p.queue.push_end().expect("queues the end");
    r.tick();
    r.pull_until_drained();
    r.tick();
    assert_eq!(r.status().track_id, Some(2));
    r.handle(PlayerCmd::Resume);
    assert!(r.album_levelled(), "the reseated track keeps its level");
}
