use super::*;
use crate::file_writes::container::riff::tests::chunk;
use crate::file_writes::container::riff::trim::tests::{wav_with, Sample};
use crate::file_writes::corpus::TempDir;
use std::fs;
use std::path::PathBuf;

fn segment(start_frame: u64, end_frame: u64) -> Segment {
    Segment {
        start_frame,
        end_frame,
        title: None,
        artist: None,
        track_no: None,
    }
}

fn cue(at: u32) -> Vec<u8> {
    let mut body = 1u32.to_le_bytes().to_vec();
    body.extend_from_slice(&1u32.to_le_bytes());
    body.extend_from_slice(&at.to_le_bytes());
    body.extend_from_slice(b"data");
    body.extend_from_slice(&[0; 8]);
    body.extend_from_slice(&at.to_le_bytes());
    chunk(b"cue ", &body)
}

fn written(dir: &TempDir, bytes: &[u8]) -> PathBuf {
    let path = dir.path.join("song.wav");
    fs::write(&path, bytes).unwrap();
    path
}

#[test]
fn an_opus_trim_keeps_the_job_as_it_is() {
    let plan = plan_trim(Path::new("C:/missing/song.opus"), &segment(480, 96_000)).unwrap();
    assert_eq!(
        plan,
        TrimPlan {
            start_frame: 480,
            end_frame: 96_000,
            snapped: false,
            moved: None,
            loudness_removed: false,
            refusal: None,
        }
    );
}

#[test]
fn a_wav_plan_names_the_markers_it_moves_and_snaps_only_a_clamped_end() {
    let dir = TempDir::new("trim_plan_wav");
    let path = written(&dir, &wav_with(Sample::I16, 2, 1000, &[cue(600)], &[]));

    let head = plan_trim(&path, &segment(100, 900)).unwrap();
    assert_eq!(
        (head.start_frame, head.end_frame, head.snapped),
        (100, 900, false)
    );
    assert_eq!(
        head.moved,
        Some(TrimMoved {
            kind: MovedKind::Markers,
            n: 1
        })
    );
    let tail = plan_trim(&path, &segment(0, 5_000)).unwrap();
    assert_eq!(
        (tail.end_frame, tail.snapped, tail.moved),
        (1000, true, None)
    );
    assert_eq!(tail.refusal, None);
}

#[test]
fn a_wav_plan_refuses_a_marker_in_the_cut_and_a_shape_it_does_not_trim() {
    let dir = TempDir::new("trim_plan_refuse");
    let path = written(&dir, &wav_with(Sample::I16, 2, 1000, &[cue(600)], &[]));
    let cut = plan_trim(&path, &segment(700, 900)).unwrap();
    assert_eq!(cut.refusal, Some(TrimRefusal::PointInCut));
    assert_eq!((cut.start_frame, cut.end_frame), (700, 900));

    let peak = written(
        &dir,
        &wav_with(Sample::I16, 2, 100, &[chunk(b"PEAK", &[0; 8])], &[]),
    );
    let shape = plan_trim(&peak, &segment(0, 50)).unwrap();
    assert_eq!(shape.refusal, Some(TrimRefusal::Layout));
}

#[test]
fn the_plan_serializes_as_the_front_end_reads_it() {
    let plan = TrimPlan {
        start_frame: 10,
        end_frame: 20,
        snapped: true,
        moved: Some(TrimMoved {
            kind: MovedKind::Markers,
            n: 2,
        }),
        loudness_removed: true,
        refusal: Some(TrimRefusal::PointInCut),
    };
    assert_eq!(
        serde_json::to_value(plan).unwrap(),
        serde_json::json!({
            "startFrame": 10,
            "endFrame": 20,
            "snapped": true,
            "moved": { "kind": "markers", "n": 2 },
            "loudnessRemoved": true,
            "refusal": "pointInCut",
        })
    );
    let job: crate::dto::TrimReplaceJob = serde_json::from_value(serde_json::json!({
        "trackId": 1,
        "segment": { "start_frame": 0, "end_frame": 5 },
        "expect": { "sizeBytes": 1, "mtime": 2 },
    }))
    .unwrap();
    assert_eq!(job.plan, None);
    let job: crate::dto::TrimReplaceJob = serde_json::from_value(serde_json::json!({
        "trackId": 1,
        "segment": { "start_frame": 0, "end_frame": 5 },
        "expect": { "sizeBytes": 1, "mtime": 2 },
        "plan": { "startFrame": 1, "endFrame": 4 },
    }))
    .unwrap();
    let frames = job.plan.map(|p| (p.start_frame, p.end_frame));
    assert_eq!(frames, Some((1, 4)));
}
