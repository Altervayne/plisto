use super::*;
use crate::db::file_writes::{backup_names, journal_rows, kept_backups, undo_rows, UndoRow};
use crate::dto::WriteRecovery;
use crate::dto::{SkipReason, StampOutcome, StampSummary};
use crate::file_writes::backups::{describe, expire, kept_places};
use crate::file_writes::fault::Step;
use crate::file_writes::recover::{recover_root, sweep_pending};
use crate::file_writes::stamp::tests::{flac, info, item, m4a_tagged, mp3, text, wav};
use crate::file_writes::stamp::write::StampWritten;
use crate::scan::{read_tags_detailed, run_scan, ScanRoot};
use std::collections::HashMap;
use std::fs;
use std::path::PathBuf;
use std::sync::atomic::{AtomicBool, AtomicU32};
use std::sync::Arc;

const DAY: i64 = 86_400;

pub(super) struct Rig {
    pub(super) state: AppState,
    pub(super) root: PathBuf,
    pub(super) root_id: i64,
    dir: PathBuf,
}

impl Drop for Rig {
    fn drop(&mut self) {
        let _ = fs::remove_dir_all(&self.dir);
    }
}

impl Rig {
    // A library folder holding one FLAC per name, titled "Old", scanned, with the stamp switch on.
    pub(super) fn new(tag: &str, names: &[&str]) -> Self {
        let files: Vec<(&str, Vec<u8>)> = names
            .iter()
            .map(|name| (*name, flac(&["TITLE=Old", "ARTIST=Band"])))
            .collect();
        Rig::with_files(tag, &files)
    }

    pub(super) fn with_files(tag: &str, files: &[(&str, Vec<u8>)]) -> Self {
        static COUNTER: AtomicU32 = AtomicU32::new(0);
        let n = COUNTER.fetch_add(1, Ordering::Relaxed);
        let dir =
            std::env::temp_dir().join(format!("plisto_stamp_{tag}_{}_{n}", std::process::id()));
        let _ = fs::remove_dir_all(&dir);
        let root = dir.join("music");
        fs::create_dir_all(&root).unwrap();
        let db_path = dir.join("index.sqlite");
        let conn = db::open_db(&db_path).unwrap();
        let root_id = db::get_or_create_root(&conn, &root.to_string_lossy(), 1)
            .unwrap()
            .0;
        for (name, bytes) in files {
            fs::write(root.join(name), bytes).unwrap();
        }
        let roots = [ScanRoot {
            id: root_id,
            path: root.clone(),
            units: None,
        }];
        let cancel = Arc::new(AtomicBool::new(false));
        run_scan(&roots, &db_path, &cancel, 10, &HashMap::new(), |_| {}).unwrap();
        db::set_setting(&conn, "stampFiles", "1").unwrap();
        let mut state = AppState::for_test(conn, PathBuf::new());
        state.db_path = db_path;
        Rig {
            state,
            root,
            root_id,
            dir,
        }
    }

    pub(super) fn id(&self, name: &str) -> i64 {
        self.state
            .db
            .lock()
            .unwrap()
            .query_row("SELECT id FROM tracks WHERE filename = ?1", [name], |r| {
                r.get(0)
            })
            .unwrap()
    }

    pub(super) fn retitle(&self, name: &str, title: &str) {
        let id = self.id(name);
        let conn = self.state.db.lock().unwrap();
        db::set_track_edit(
            &conn,
            id,
            Some(title.to_string()),
            None,
            None,
            None,
            None,
            None,
        )
        .unwrap();
    }

    pub(super) fn preview(&self, scope: StampScope) -> StampPreview {
        preview_scope(&self.state, &scope).unwrap()
    }

    pub(super) fn run(
        &self,
        preview: &StampPreview,
        mode: StampMode,
    ) -> (Result<Vec<i64>, String>, Vec<StampEvent>) {
        self.run_with(preview, mode, Fault::NONE)
    }

    pub(super) fn run_with(
        &self,
        preview: &StampPreview,
        mode: StampMode,
        fault: Fault,
    ) -> (Result<Vec<i64>, String>, Vec<StampEvent>) {
        let mut events = Vec::new();
        let done = run_preview(
            &self.state,
            &preview.preview_id,
            mode,
            || true,
            fault,
            &mut |e| events.push(e),
        );
        (done, events)
    }

    pub(super) fn source(&self, name: &str) -> PathBuf {
        self.root.join(name)
    }

    pub(super) fn title(&self, name: &str) -> Option<String> {
        read_tags_detailed(&self.source(name)).0.title
    }

    pub(super) fn undo_rows(&self, batch_id: i64) -> Vec<UndoRow> {
        undo_rows(&self.state.db.lock().unwrap(), batch_id).unwrap()
    }
}

pub(super) fn summary(events: &[StampEvent]) -> StampSummary {
    match events.last() {
        Some(StampEvent::Finished { summary }) => summary.clone(),
        other => panic!("no finished event: {other:?}"),
    }
}

pub(super) fn group(summary: &StampSummary, outcome: StampOutcome) -> Vec<i64> {
    summary
        .groups
        .iter()
        .filter(|g| g.outcome == outcome)
        .flat_map(|g| g.tracks.iter().map(|t| t.track_id))
        .collect()
}

pub(super) fn tracks(ids: &[i64]) -> StampScope {
    StampScope::Tracks {
        track_ids: ids.to_vec(),
    }
}

#[test]
fn a_run_writes_the_file_keeps_its_backup_and_clears_the_edit_it_wrote() {
    let rig = Rig::new("write", &["a.flac"]);
    rig.retitle("a.flac", "New");
    let id = rig.id("a.flac");
    let original = fs::read(rig.source("a.flac")).unwrap();

    let preview = rig.preview(tracks(&[id]));
    assert_eq!(preview.files.len(), 1);
    assert_eq!(preview.files[0].changes[0].from.as_deref(), Some("Old"));
    assert_eq!(preview.backup_bytes, original.len() as u64);
    assert!(preview.space_short.is_empty() && preview.sample_track_id.is_none());

    let (done, events) = rig.run(&preview, StampMode::All);
    done.unwrap();
    assert_eq!(events[0], StampEvent::Started { total: 1 });
    let summary = summary(&events);
    assert_eq!(group(&summary, StampOutcome::Written), [id]);
    assert!(!summary.cancelled && !summary.stopped_for_failures && summary.point_saved);
    assert_eq!(rig.title("a.flac").as_deref(), Some("New"));

    let rows = rig.undo_rows(summary.batch_id);
    assert_eq!(rows.len(), 1);
    let row = &rows[0];
    assert_eq!(row.kind, "stamp");
    assert!(row.prior_json.is_some());
    let written: StampWritten = serde_json::from_str(row.written_json.as_deref().unwrap()).unwrap();
    assert!(!written.units.is_empty());
    assert_eq!(
        written.file.size,
        fs::metadata(rig.source("a.flac")).unwrap().len()
    );
    let backup = rig.root.join(row.backup_name.as_deref().unwrap());
    assert_eq!(fs::read(&backup).unwrap(), original, "the original is kept");
    assert!(row.cleared_edits_json.as_deref().unwrap().contains("New"));
    assert!(row.expires_at.is_some());

    let conn = rig.state.db.lock().unwrap();
    let edits: i64 = conn
        .query_row("SELECT COUNT(*) FROM track_edits", [], |r| r.get(0))
        .unwrap();
    assert_eq!(edits, 0, "the edit now lives in the file");
    let listed = describe(kept_places(&conn).unwrap(), true, |_| true);
    assert_eq!(listed.len(), 1);
    assert_eq!(
        (
            listed[0].kind.as_str(),
            listed[0].batch_id,
            listed[0].batch_label.as_deref()
        ),
        ("stamp", summary.batch_id, Some("New"))
    );
    assert!(
        !listed[0].can_undo,
        "a stamp backup is put back with its batch"
    );
    assert!(backup_names(&conn)
        .unwrap()
        .contains(row.backup_name.as_deref().unwrap()));
    sweep_pending(&conn, |_| true).unwrap();
    assert!(backup.is_file(), "the sweep leaves a kept stamp backup");
}

#[test]
fn a_library_sample_and_the_rest_share_one_batch() {
    let rig = Rig::new("sample", &["a.flac", "b.flac", "c.flac"]);
    for name in ["a.flac", "b.flac", "c.flac"] {
        rig.retitle(name, "New");
    }
    let preview = rig.preview(StampScope::Library);
    let sample = preview.sample_track_id.unwrap();
    assert_eq!(sample, preview.files[0].track_id);

    let (done, events) = rig.run(&preview, StampMode::Sample { track_id: sample });
    done.unwrap();
    let first = summary(&events);
    assert_eq!(
        first.groups.len(),
        1,
        "the sample's summary holds the sample alone"
    );
    assert_eq!(group(&first, StampOutcome::Written), [sample]);

    let rest = StampMode::Rest {
        batch_id: first.batch_id,
    };
    let (done, events) = rig.run(&preview, rest);
    done.unwrap();
    let second = summary(&events);
    assert_eq!(second.batch_id, first.batch_id);
    let written = group(&second, StampOutcome::Written);
    assert_eq!(written.len(), 2);
    assert!(!written.contains(&sample));
    assert_eq!(rig.undo_rows(first.batch_id).len(), 3);
    for name in ["a.flac", "b.flac", "c.flac"] {
        assert_eq!(rig.title(name).as_deref(), Some("New"));
    }
}

#[test]
fn a_file_edited_after_the_preview_or_held_by_the_player_is_left_alone() {
    let rig = Rig::new("skips", &["a.flac", "b.flac"]);
    rig.retitle("a.flac", "New");
    rig.retitle("b.flac", "New");
    let (a, b) = (rig.id("a.flac"), rig.id("b.flac"));
    let preview = rig.preview(tracks(&[a, b]));
    rig.retitle("a.flac", "Other");
    rig.state.player_status.lock().unwrap().track_id = Some(b);

    let (done, events) = rig.run(&preview, StampMode::All);
    done.unwrap();
    let summary = summary(&events);
    assert_eq!(
        group(&summary, StampOutcome::Skipped(SkipReason::Edited)),
        [a]
    );
    assert_eq!(
        group(&summary, StampOutcome::Skipped(SkipReason::InUse)),
        [b]
    );
    assert_eq!(rig.title("a.flac").as_deref(), Some("Old"));
    assert_eq!(rig.title("b.flac").as_deref(), Some("Old"));
}

#[test]
fn a_run_is_refused_with_the_switch_off_during_an_export_or_for_a_stale_preview() {
    let rig = Rig::new("refused", &["a.flac"]);
    rig.retitle("a.flac", "New");
    let preview = rig.preview(tracks(&[rig.id("a.flac")]));

    let stale = StampPreview {
        preview_id: "gone".to_string(),
        ..preview.clone()
    };
    assert_eq!(
        rig.run(&stale, StampMode::All).0,
        Err("unavailable: the preview is gone".to_string())
    );

    rig.state.export_running.store(true, Ordering::SeqCst);
    assert_eq!(
        rig.run(&preview, StampMode::All).0,
        Err("busy: an export is running".to_string())
    );
    rig.state.export_running.store(false, Ordering::SeqCst);

    db::set_setting(&rig.state.db.lock().unwrap(), "stampFiles", "0").unwrap();
    assert_eq!(
        rig.run(&preview, StampMode::All).0,
        Err("unavailable: tag writes are off".to_string())
    );
    assert_eq!(rig.title("a.flac").as_deref(), Some("Old"));
}

#[test]
fn a_retry_writes_into_the_same_batch() {
    let rig = Rig::new("retry", &["a.flac"]);
    rig.retitle("a.flac", "New");
    let id = rig.id("a.flac");
    let preview = rig.preview(tracks(&[id]));
    let (_, events) = rig.run(&preview, StampMode::All);
    let batch_id = summary(&events).batch_id;

    rig.retitle("a.flac", "Third");
    let mut events = Vec::new();
    let files = [RunFile::Retry(id)];
    run_batch(
        &rig.state,
        Batch::<fn() -> bool>::Join(batch_id),
        &files,
        &[],
        Fault::NONE,
        &mut |e| events.push(e),
    )
    .unwrap();
    let retried = summary(&events);
    assert_eq!(retried.batch_id, batch_id);
    assert_eq!(group(&retried, StampOutcome::Written), [id]);
    assert_eq!(retried.groups[0].tracks[0].title, "Third");
    assert_eq!(rig.undo_rows(batch_id).len(), 2);
    assert_eq!(rig.title("a.flac").as_deref(), Some("Third"));
}

#[test]
fn a_later_batch_keeps_the_earlier_backup_until_it_expires() {
    let rig = Rig::new("expiry", &["a.flac", "b.flac"]);
    rig.retitle("a.flac", "New");
    rig.retitle("b.flac", "New");
    let (_, first) = rig.run(&rig.preview(tracks(&[rig.id("a.flac")])), StampMode::All);
    let (_, second) = rig.run(&rig.preview(tracks(&[rig.id("b.flac")])), StampMode::All);
    let (first, second) = (summary(&first).batch_id, summary(&second).batch_id);

    let old = rig.undo_rows(first).remove(0);
    assert!(
        old.prior_json.is_none(),
        "a later batch retires the undo data"
    );
    assert!(old.written_json.is_some() && old.backup_name.is_some());
    let conn = rig.state.db.lock().unwrap();
    assert_eq!(kept_backups(&conn).unwrap().len(), 2);

    let later = old.expires_at.unwrap() + DAY;
    assert_eq!(expire(&conn, later, |_| true, || false).unwrap(), 2);
    assert!(kept_backups(&conn).unwrap().is_empty());
    assert!(!rig.root.join(old.backup_name.as_deref().unwrap()).exists());
    drop(conn);
    assert!(
        rig.undo_rows(first).is_empty(),
        "nothing is left to undo the first batch by"
    );
    let newest = rig.undo_rows(second).remove(0);
    assert!(
        newest.prior_json.is_some() && newest.backup_name.is_none(),
        "its unit undo stays"
    );
}

#[test]
fn a_stop_at_any_step_before_the_finish_leaves_the_original_after_recovery() {
    let steps = [
        Step::Journaled,
        Step::TempWritten,
        Step::Verified,
        Step::TempSynced,
        Step::Replaced,
        Step::SourceSynced,
    ];
    for step in steps {
        let rig = Rig::new("fault", &["a.flac"]);
        // A title of another length: recovery tells the files apart by size and mtime in seconds, and
        // holds a row whose stamped file reads the same as the original on both.
        rig.retitle("a.flac", "New title");
        let original = fs::read(rig.source("a.flac")).unwrap();
        let preview = rig.preview(tracks(&[rig.id("a.flac")]));

        let (done, _) = rig.run_with(&preview, StampMode::All, Fault::abort_after(step));
        assert!(done.is_err(), "{step:?}");
        let conn = rig.state.db.lock().unwrap();
        let mut report = WriteRecovery::default();
        recover_root(&conn, rig.root_id, &rig.root, 100, &mut report).unwrap();
        sweep_pending(&conn, |_| true).unwrap();
        assert!(report.needs_attention.is_empty(), "{step:?}");
        assert!(
            journal_rows(&conn, rig.root_id).unwrap().is_empty(),
            "{step:?}"
        );
        assert_eq!(
            fs::read(rig.source("a.flac")).unwrap(),
            original,
            "{step:?}"
        );
        let staged = fs::read_dir(&rig.root)
            .unwrap()
            .filter(|e| {
                e.as_ref()
                    .unwrap()
                    .file_name()
                    .to_string_lossy()
                    .starts_with(".plisto")
            })
            .count();
        assert_eq!(staged, 0, "{step:?}");
    }
}

#[test]
fn every_tagged_format_takes_the_stamp_and_reads_it_back() {
    let files = [
        ("a.flac", flac(&["TITLE=Old", "ARTIST=Band"])),
        (
            "b.mp3",
            mp3(
                3,
                &[text(3, b"TIT2", &["Old"]), text(3, b"TPE1", &["Band"])],
            ),
        ),
        (
            "c.wav",
            wav(&[info(&[(b"INAM", "Old"), (b"IART", "Band")])]),
        ),
        (
            "d.m4a",
            m4a_tagged(&[item(b"\xA9nam", &["Old"]), item(b"\xA9ART", &["Band"])]),
        ),
    ];
    let rig = Rig::with_files("formats", &files);
    let names = ["a.flac", "b.mp3", "c.wav", "d.m4a"];
    for name in names {
        rig.retitle(name, "A longer title");
    }
    let ids: Vec<i64> = names.iter().map(|name| rig.id(name)).collect();
    let preview = rig.preview(tracks(&ids));
    assert_eq!(preview.files.len(), 4, "{:?}", preview.skips);

    let (done, events) = rig.run(&preview, StampMode::All);
    done.unwrap();
    let summary = summary(&events);
    assert_eq!(
        group(&summary, StampOutcome::Written).len(),
        4,
        "{:?}",
        events
    );
    for name in names {
        assert_eq!(rig.title(name).as_deref(), Some("A longer title"), "{name}");
        assert_eq!(
            read_tags_detailed(&rig.source(name)).0.artist.as_deref(),
            Some("Band"),
            "{name}"
        );
    }
}

#[test]
fn a_preview_still_runs_after_another_finished_later() {
    let rig = Rig::new("preview_order", &["a.flac"]);
    rig.retitle("a.flac", "New");
    let id = rig.id("a.flac");
    let shown = rig.preview(tracks(&[id]));
    rig.preview(tracks(&[id]));
    rig.state.player_status.lock().unwrap().track_id = Some(id);

    let (done, events) = rig.run(&shown, StampMode::All);
    done.unwrap();
    assert_eq!(
        group(&summary(&events), StampOutcome::Skipped(SkipReason::InUse)),
        [id]
    );
}
