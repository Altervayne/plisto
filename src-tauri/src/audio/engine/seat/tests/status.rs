/*
 * The periodic status: sent while it changes, silent while the player is idle or paused.
 */

use super::*;

impl Rig {
    fn statuses(&self) -> usize {
        let log = self.log.lock().unwrap();
        log.iter().filter(|(e, _)| e == "player:status").count()
    }
}

#[test]
fn an_unchanged_status_is_sent_once() {
    let mut rig = rig();
    rig.engine.throttle = ProgressThrottle::new(0);
    for _ in 0..5 {
        rig.tick();
    }
    assert_eq!(rig.statuses(), 1, "idle");

    let queue = rig.library(1);
    rig.handle(PlayerCmd::Play { queue, index: 0 });
    for _ in 0..3 {
        let before = rig.statuses();
        rig.pull(2_000);
        rig.tick();
        assert!(rig.statuses() > before, "a moving position is sent");
    }

    rig.handle(PlayerCmd::Pause);
    // The source reads the pause on a later pull, and the position settles there.
    rig.pull(2_000);
    rig.tick();
    let paused = rig.statuses();
    for _ in 0..5 {
        rig.tick();
    }
    assert_eq!(rig.statuses(), paused, "paused");

    rig.handle(PlayerCmd::SetVolume(0.5));
    assert_eq!(rig.statuses(), paused + 1, "a change is sent at once");
}
