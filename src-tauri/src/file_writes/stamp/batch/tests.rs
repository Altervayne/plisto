use super::*;
use crate::dto::{StampMode, StampSummary};
use crate::file_writes::stamp::preview::space_short;
use crate::file_writes::stamp::StampValues;
use std::path::PathBuf;

#[test]
fn the_failure_stop_fires_past_one_in_twenty_after_twenty_files() {
    assert!(!stops_for_failures(19, 19), "below the floor");
    assert!(!stops_for_failures(20, 1), "one in twenty is not more");
    assert!(stops_for_failures(20, 2));
    assert!(!stops_for_failures(40, 2));
    assert!(stops_for_failures(40, 3));
}

fn planned(track_id: i64, root: &str, size: u64) -> PlannedFile {
    PlannedFile {
        target: StampTarget {
            track_id,
            title: format!("Song {track_id}"),
            root_id: 1,
            root: PathBuf::from(root),
            path: PathBuf::from(root).join("a.flac"),
            missing: false,
            values: StampValues::default(),
            raw: Default::default(),
        },
        rel_path: "a.flac".to_string(),
        changes: Vec::new(),
        genres_kept: false,
        size,
    }
}

#[test]
fn space_is_short_per_drive_when_the_copies_do_not_fit() {
    let (a, b, c) = (
        planned(1, "C:\\Music", 600),
        planned(2, "C:\\Other", 600),
        planned(3, "D:\\Music", 600),
    );
    let files = [&a, &b, &c];
    // Every drive has 1000 bytes past the slack: the two copies on C: do not fit, the one on D: does.
    let free = |_: &Path| -> io::Result<u64> { Ok(SPACE_SLACK + 1_000) };
    let short = space_short(&files, free);
    assert_eq!(short.len(), 1);
    assert_eq!(
        (short[0].drive.as_str(), short[0].needed, short[0].free),
        ("C:", SPACE_SLACK + 1_200, SPACE_SLACK + 1_000)
    );
    let unknown = |_: &Path| -> io::Result<u64> { Err(io::Error::other("no answer")) };
    assert!(space_short(&files, unknown).is_empty());
}

#[test]
fn events_and_modes_use_the_front_end_names() {
    let file = StampEvent::File {
        index: 0,
        track_id: 7,
        outcome: StampOutcome::Skipped(SkipReason::InUse),
        detail: None,
    };
    assert_eq!(
        serde_json::to_string(&file).unwrap(),
        r#"{"kind":"file","index":0,"trackId":7,"outcome":"inUse"}"#
    );
    let finished = StampEvent::Finished {
        summary: StampSummary {
            batch_id: 3,
            cancelled: true,
            groups: vec![StampResultGroup {
                outcome: StampOutcome::Written,
                tracks: Vec::new(),
            }],
            point_saved: true,
            stopped_for_failures: true,
        },
    };
    assert_eq!(
        serde_json::to_string(&finished).unwrap(),
        r#"{"kind":"finished","summary":{"batchId":3,"cancelled":true,"groups":[{"outcome":"written","tracks":[]}],"pointSaved":true,"stoppedForFailures":true}}"#
    );
    let rest: StampMode = serde_json::from_str(r#"{"kind":"rest","batchId":4}"#).unwrap();
    assert_eq!(rest, StampMode::Rest { batch_id: 4 });
    let sample: StampMode = serde_json::from_str(r#"{"kind":"sample","trackId":9}"#).unwrap();
    assert_eq!(sample, StampMode::Sample { track_id: 9 });
}
