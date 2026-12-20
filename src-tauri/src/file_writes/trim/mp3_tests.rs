/*
 * The MP3 trim in place through the journaled frame: the kept frames land in the file and undo puts
 * the original back, and a stop after each durable step recovers to one whole file.
 */

use super::tests::{Fixture, NOW};
use super::*;
use crate::db::file_writes::undo_row;
use crate::file_writes::container::mp3::trim::tests::{cbr, lame_file, plain_tag, FRAMES};
use crate::file_writes::recover::{recover_root, sweep_pending};
use std::fs;

const MP3: &str = "song.mp3";

// A gapless 44.1 kHz stream trimmed to samples 4410..26460, 500 ms.
fn fixture(tag: &str) -> Fixture {
    let segment = Segment {
        start_frame: 4_410,
        end_frame: 26_460,
        title: None,
        artist: None,
        track_no: None,
    };
    Fixture::with_file(tag, MP3, lame_file(&plain_tag(), &cbr(FRAMES)), segment)
}

fn recover(f: &Fixture) -> WriteRecovery {
    let mut report = WriteRecovery::default();
    recover_root(&f.conn, f.root_id, &f.root, NOW + 5, &mut report).unwrap();
    sweep_pending(&f.conn, |_| true).unwrap();
    report
}

#[test]
fn an_mp3_trim_writes_the_kept_frames_and_undo_puts_the_original_back() {
    let f = fixture("mp3_trim");
    let trimmed = f.trim(Fault::NONE).unwrap();

    let cut = fs::read(f.source()).unwrap();
    assert!(cut.len() < f.original.len());
    assert_eq!(f.staged(), vec![trimmed.backup_name.clone()]);
    let undo = undo_row(&f.conn, trimmed.undo_id).unwrap().unwrap();
    assert_eq!(undo.post_duration_ms, Some(500));
    let written: WrittenFile = serde_json::from_str(undo.written_json.as_deref().unwrap()).unwrap();
    assert_eq!(written.blake3, blake3::hash(&cut).to_hex().to_string());

    f.undo(trimmed.undo_id, Fault::NONE).unwrap();
    assert_eq!(fs::read(f.source()).unwrap(), f.original);
    assert_eq!(f.staged(), Vec::<String>::new());
}

#[test]
fn an_mp3_trim_stopped_after_any_step_recovers_to_one_whole_file() {
    let reference = fixture("mp3_fault_ref");
    reference.trim(Fault::NONE).unwrap();
    let cut = fs::read(reference.source()).unwrap();
    for step in Step::ALL {
        let f = fixture("mp3_fault");
        let done = f.trim(Fault::abort_after(step));
        if step == Step::Swept {
            assert!(done.is_ok(), "after {step:?}");
        } else {
            assert_eq!(done.unwrap_err(), Halt::Aborted(step));
        }

        let report = recover(&f);
        assert!(report.needs_attention.is_empty(), "after {step:?}");
        assert_eq!(f.rows(), 0, "after {step:?}");
        let committed = step >= Step::Finished;
        let expected = if committed { &cut } else { &f.original };
        assert_eq!(&fs::read(f.source()).unwrap(), expected, "after {step:?}");
    }
}
