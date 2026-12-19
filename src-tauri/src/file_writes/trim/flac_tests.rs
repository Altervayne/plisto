/*
 * The FLAC trim in place through the journaled frame: the kept frames land in the file and undo puts
 * the original back, and a stop after each durable step recovers to one whole file.
 */

use super::tests::{Fixture, NOW};
use super::*;
use crate::db::file_writes::undo_row;
use crate::file_writes::container::flac::trim::tests::flac_file;
use crate::file_writes::recover::{recover_root, sweep_pending};
use std::fs;

const FLAC: &str = "song.flac";

// 3200 samples at 44.1 kHz in frames of 16, trimmed to samples 1600..3200 on frame boundaries.
fn fixture(tag: &str) -> Fixture {
    let segment = Segment {
        start_frame: 1_600,
        end_frame: 3_200,
        title: None,
        artist: None,
        track_no: None,
    };
    Fixture::with_file(tag, FLAC, flac_file(&[], &[]), segment)
}

fn recover(f: &Fixture) -> WriteRecovery {
    let mut report = WriteRecovery::default();
    recover_root(&f.conn, f.root_id, &f.root, NOW + 5, &mut report).unwrap();
    sweep_pending(&f.conn, |_| true).unwrap();
    report
}

#[test]
fn a_flac_trim_writes_the_kept_frames_and_undo_puts_the_original_back() {
    let f = fixture("flac_trim");
    let trimmed = f.trim(Fault::NONE).unwrap();

    let cut = fs::read(f.source()).unwrap();
    assert!(cut.len() < f.original.len());
    assert_eq!(f.staged(), vec![trimmed.backup_name.clone()]);
    let undo = undo_row(&f.conn, trimmed.undo_id).unwrap().unwrap();
    assert_eq!(undo.post_duration_ms, Some(1_600 * 1000 / 44_100));
    let written: WrittenFile = serde_json::from_str(undo.written_json.as_deref().unwrap()).unwrap();
    assert_eq!(written.blake3, blake3::hash(&cut).to_hex().to_string());

    f.undo(trimmed.undo_id, Fault::NONE).unwrap();
    assert_eq!(fs::read(f.source()).unwrap(), f.original);
    assert_eq!(f.staged(), Vec::<String>::new());
}

#[test]
fn a_flac_trim_stopped_after_any_step_recovers_to_one_whole_file() {
    let reference = fixture("flac_fault_ref");
    reference.trim(Fault::NONE).unwrap();
    let cut = fs::read(reference.source()).unwrap();
    for step in Step::ALL {
        let f = fixture("flac_fault");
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
