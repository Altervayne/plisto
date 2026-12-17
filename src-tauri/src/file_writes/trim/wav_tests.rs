/*
 * The WAV trim in place through the journaled frame: the kept frames land in the file and undo puts
 * the original back, a stop after each durable step recovers to one whole file, a marker in the cut
 * is refused before any row, and a yield mid-write leaves the source whole for the restart.
 */

use super::tests::{Fixture, NOW};
use super::*;
use crate::db::file_writes::undo_row;
use crate::file_writes::container::riff::tests::chunk;
use crate::file_writes::container::riff::trim::tests::{samples, wav_with, Sample};
use crate::file_writes::recover::{recover_root, sweep_pending};
use std::cell::Cell;
use std::fs;
use std::sync::atomic::Ordering;
use std::time::{Duration, Instant};

const WAV: &str = "song.wav";

fn segment(start_frame: u64, end_frame: u64) -> Segment {
    Segment {
        start_frame,
        end_frame,
        title: None,
        artist: None,
        track_no: None,
    }
}

// One second of 16-bit stereo at 8 kHz, trimmed to 0.1 s..0.9 s.
fn fixture(tag: &str, before: &[Vec<u8>]) -> Fixture {
    let bytes = wav_with(Sample::I16, 2, 8_000, before, &[]);
    Fixture::with_file(tag, WAV, bytes, segment(800, 7_200))
}

// The data chunk body of a canonical test WAV: everything past its header, as no chunk follows.
fn data_of(bytes: &[u8]) -> &[u8] {
    let at = bytes.windows(4).position(|w| w == b"data").unwrap();
    &bytes[at + 8..]
}

fn recover(f: &Fixture) -> WriteRecovery {
    let mut report = WriteRecovery::default();
    recover_root(&f.conn, f.root_id, &f.root, NOW + 5, &mut report).unwrap();
    sweep_pending(&f.conn, |_| true).unwrap();
    report
}

#[test]
fn a_wav_trim_writes_the_kept_frames_and_undo_puts_the_original_back() {
    let f = fixture("wav_trim", &[]);
    let trimmed = f.trim(Fault::NONE).unwrap();

    let cut = fs::read(f.source()).unwrap();
    assert_eq!(data_of(&cut), &samples(4, 8_000)[800 * 4..7_200 * 4]);
    assert_eq!(f.staged(), vec![trimmed.backup_name.clone()]);
    let undo = undo_row(&f.conn, trimmed.undo_id).unwrap().unwrap();
    assert_eq!(undo.post_duration_ms, Some(800));
    let written: WrittenFile = serde_json::from_str(undo.written_json.as_deref().unwrap()).unwrap();
    assert_eq!(written.blake3, blake3::hash(&cut).to_hex().to_string());
    assert_eq!(trimmed.reread, vec![f.track_id]);

    f.undo(trimmed.undo_id, Fault::NONE).unwrap();
    assert_eq!(fs::read(f.source()).unwrap(), f.original);
    assert_eq!(f.staged(), Vec::<String>::new());
}

#[test]
fn a_wav_trim_stopped_after_any_step_recovers_to_one_whole_file() {
    let reference = fixture("wav_fault_ref", &[]);
    reference.trim(Fault::NONE).unwrap();
    let cut = fs::read(reference.source()).unwrap();
    for step in Step::ALL {
        let f = fixture("wav_fault", &[]);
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
        let staged = f.staged();
        if committed {
            assert_eq!(staged.len(), 1, "after {step:?}");
            assert_eq!(fs::read(f.root.join(&staged[0])).unwrap(), f.original);
        } else {
            assert_eq!(staged, Vec::<String>::new(), "after {step:?}");
        }
    }
}

#[test]
fn a_marker_in_the_cut_is_refused_before_any_row() {
    let mut cue = 1u32.to_le_bytes().to_vec();
    cue.extend_from_slice(&1u32.to_le_bytes());
    cue.extend_from_slice(&100u32.to_le_bytes());
    cue.extend_from_slice(b"data");
    cue.extend_from_slice(&[0; 8]);
    cue.extend_from_slice(&100u32.to_le_bytes());
    let f = fixture("wav_point", &[chunk(b"cue ", &cue)]);

    let halt = f.trim(Fault::NONE).unwrap_err();
    assert_eq!(halt.to_string(), "layout: pointInCut: cue 1 at 100");
    assert_eq!(fs::read(f.source()).unwrap(), f.original);
    assert_eq!(f.staged(), Vec::<String>::new());
    assert_eq!(f.rows(), 0);
}

#[test]
fn a_yield_mid_write_leaves_the_source_whole_and_the_restart_trims_it() {
    // Twelve MiB of audio, so the write crosses several pacer chunks after the temp appears.
    const FRAMES: u32 = 3 << 20;
    let bytes = wav_with(Sample::I16, 2, FRAMES, &[], &[]);
    let kept = segment(1_000, u64::from(FRAMES) - 1_000);
    let f = Fixture::with_file("wav_yield", WAV, bytes, kept);
    let flag = AtomicBool::new(false);
    let root = f.root.clone();

    let halt = std::thread::scope(|s| {
        s.spawn(|| {
            let deadline = Instant::now() + Duration::from_secs(60);
            while Instant::now() < deadline {
                let mut names = fs::read_dir(&root).unwrap().map(|e| e.unwrap().file_name());
                let temp = |n: &std::ffi::OsString| {
                    let n = n.to_string_lossy();
                    n.starts_with(".plisto-tmp-") && !n.starts_with(".plisto-tmp-bak-")
                };
                if names.any(|n| temp(&n)) {
                    flag.store(true, Ordering::SeqCst);
                    return;
                }
                std::thread::sleep(Duration::from_millis(1));
            }
        });
        let mut run = WriteRun::new(&f.conn, Fault::NONE, NOW);
        run.yield_flag = &flag;
        trim_in_place(&mut run, &f.file(), &f.segment, Some(30), &|| false)
    });
    assert_eq!(halt.unwrap_err(), Halt::Yielded);
    assert_eq!(fs::read(f.source()).unwrap(), f.original);
    assert_eq!(f.staged(), Vec::<String>::new());
    assert_eq!(f.rows(), 0);

    flag.store(false, Ordering::SeqCst);
    let trimmed = f.trim(Fault::NONE).unwrap();
    let cut = fs::read(f.source()).unwrap();
    assert_eq!(data_of(&cut).len() as u64, (u64::from(FRAMES) - 2_000) * 4);
    assert_eq!(f.staged(), vec![trimmed.backup_name]);
}

#[test]
fn a_yielded_trim_restarts_until_its_third_yield_fails_as_busy() {
    let (attempts, retakes) = (&Cell::new(0), &Cell::new(0));
    let yields_then = |n: u32| {
        move || {
            attempts.set(attempts.get() + 1);
            match attempts.get() <= n {
                true => Err(Halt::Yielded),
                false => Ok(attempts.get()),
            }
        }
    };
    let retake = || {
        retakes.set(retakes.get() + 1);
        Ok(())
    };
    assert_eq!(restart_on_yield(yields_then(2), retake), Ok(3));
    assert_eq!(retakes.get(), 2);

    attempts.set(0);
    retakes.set(0);
    let halt = restart_on_yield(yields_then(5), retake).unwrap_err();
    assert_eq!(halt, Halt::Yielded);
    assert_eq!(halt.to_string(), "busy: yielded");
    assert_eq!(
        (attempts.get(), retakes.get()),
        (MAX_YIELDS, MAX_YIELDS - 1)
    );

    let cancelled = restart_on_yield(yields_then(5), || Err(TrimFailure::Cancelled.into()));
    assert_eq!(cancelled, Err(Halt::Failed(TrimFailure::Cancelled)));
}
