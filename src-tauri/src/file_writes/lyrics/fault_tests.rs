/*
 * The real lyrics save and its undo stopped after each durable step, then recovered and swept as
 * the next launch would. A save stopped before its undo row is recorded leaves the prior file, or
 * no file for a create; one stopped after stays saved. An undo stopped before it is recorded leaves
 * the saved file; one stopped after has put the prior state back. No staging file is left behind.
 */

use super::tests::{Lyrics, PRIOR, SAVED};
use super::*;
use crate::dto::WriteRecovery;
use crate::file_writes::attrs::is_hidden;
use crate::file_writes::fault::Fault;
use crate::file_writes::recover::{recover_root, sweep_pending};
use crate::file_writes::trim::tests::NOW;

// Settles the folder's unfinished writes and sweeps, and returns what was left for the user.
fn recover(l: &Lyrics) -> WriteRecovery {
    let mut report = WriteRecovery::default();
    recover_root(&l.f.conn, l.f.root_id, &l.f.root, NOW + 5, &mut report).unwrap();
    sweep_pending(&l.f.conn, |_| true).unwrap();
    report
}

// What the lyrics file holds now, None when there is none.
fn on_disk(l: &Lyrics) -> Option<Vec<u8>> {
    fs::read(l.path()).ok()
}

// Asserts the folder is settled: nothing for the user, no journal row, no staging file, the audio
// untouched and the lyrics file, when there is one, not hidden.
fn settled(l: &Lyrics, report: &WriteRecovery, step: Step) {
    assert!(report.needs_attention.is_empty(), "after {step:?}");
    assert_eq!(l.f.rows(), 0, "after {step:?}");
    assert_eq!(l.f.staged(), Vec::<String>::new(), "after {step:?}");
    assert_eq!(
        fs::read(l.f.source()).unwrap(),
        l.f.original,
        "after {step:?}"
    );
    if l.path().exists() {
        assert!(!is_hidden(&l.path()).unwrap(), "after {step:?}");
    }
}

#[test]
fn a_save_over_a_file_stopped_after_any_step_recovers_to_one_whole_file() {
    for step in Step::ALL {
        let l = Lyrics::new("lrc_fault_replace", Some(PRIOR));
        let done = l.save(&l.side(), SAVED, Fault::abort_after(step));
        assert_eq!(done, Err(Halt::Aborted(step)));

        let report = recover(&l);
        settled(&l, &report, step);
        let expected = if step >= Step::Finished { SAVED } else { PRIOR };
        assert_eq!(on_disk(&l).as_deref(), Some(expected), "after {step:?}");
    }
}

#[test]
fn a_create_stopped_after_any_step_recovers_to_no_file_or_the_whole_file() {
    for step in Step::ALL {
        let l = Lyrics::new("lrc_fault_create", None);
        let done = l.save(&l.side(), SAVED, Fault::abort_after(step));
        assert_eq!(done, Err(Halt::Aborted(step)));

        let report = recover(&l);
        settled(&l, &report, step);
        let expected = (step >= Step::Finished).then_some(SAVED);
        assert_eq!(on_disk(&l).as_deref(), expected, "after {step:?}");
    }
}

#[test]
fn a_create_stopped_after_its_move_leaves_a_file_that_replaced_it_alone() {
    let l = Lyrics::new("lrc_fault_theirs", None);
    let done = l.save(&l.side(), SAVED, Fault::abort_after(Step::Replaced));
    assert_eq!(done, Err(Halt::Aborted(Step::Replaced)));
    fs::write(l.path(), b"theirs").unwrap();

    let report = recover(&l);

    settled(&l, &report, Step::Replaced);
    assert_eq!(on_disk(&l).as_deref(), Some(&b"theirs"[..]));
}

#[test]
fn an_undo_stopped_after_any_step_keeps_the_save_until_it_commits() {
    for prior in [Some(PRIOR), None] {
        for step in Step::ALL {
            let l = Lyrics::new("lrc_fault_undo", prior);
            let saved = l.save(&l.side(), SAVED, Fault::NONE).unwrap();
            // An undo that removes a created file writes no temp and syncs nothing, so it never
            // stops at those steps.
            let done = l.undo(saved.undo_id, Fault::abort_after(step));
            let committed = step >= Step::Finished || done.is_ok();
            if done.is_err() {
                assert_eq!(done, Err(Halt::Aborted(step)), "{prior:?} after {step:?}");
            }

            let report = recover(&l);
            settled(&l, &report, step);
            let expected = if committed { prior } else { Some(SAVED) };
            assert_eq!(on_disk(&l).as_deref(), expected, "{prior:?} after {step:?}");

            if !committed {
                // The save still serves a second undo.
                l.undo(saved.undo_id, Fault::NONE).unwrap();
                assert_eq!(on_disk(&l).as_deref(), prior, "{prior:?} after {step:?}");
                assert_eq!(l.f.staged(), Vec::<String>::new());
            }
        }
    }
}
