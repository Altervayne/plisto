use super::tests::{group, summary, tracks, Rig};
use super::*;
use crate::audio::stream::test_media::mp3_silence;
use crate::commands::kept_backups::put_back_batch;
use crate::db::file_writes::{batch_row, journal_rows, kept_backups, undo_rows};
use crate::db::stamp_diff::differ_count;
use crate::dto::{KeptPutBackOutcome, SkipReason, StampOutcome, WriteRecovery};
use crate::file_writes::backups::discard_batch;
use crate::file_writes::container::flac::Flac;
use crate::file_writes::container::id3v2::frame::{text_body, UTF16};
use crate::file_writes::container::mp3::Mp3;
use crate::file_writes::container::pace::Pace;
use crate::file_writes::container::riff::walk_riff;
use crate::file_writes::fault::Step;
use crate::file_writes::recover::{recover_root, sweep_pending};
use crate::file_writes::stamp::tests::{chunk, flac, id3, info, item, m4a_tagged, mp3, text, wav};
use crate::file_writes::verify::Walk;
use crate::scan::read_tags_detailed;
use std::fs;
use std::sync::atomic::AtomicBool;

const STEPS_TO_SYNC: [Step; 6] = [
    Step::Journaled,
    Step::TempWritten,
    Step::Verified,
    Step::TempSynced,
    Step::Replaced,
    Step::SourceSynced,
];

impl Rig {
    fn edit(&self, name: &str, title: Option<&str>, artist: Option<&str>) {
        let id = self.id(name);
        let conn = self.state.db.lock().unwrap();
        db::set_track_edit(
            &conn,
            id,
            title.map(str::to_string),
            artist.map(str::to_string),
            None,
            None,
            None,
            None,
        )
        .unwrap();
    }

    // Stamps `names` in one batch and returns its id.
    fn stamp(&self, names: &[&str]) -> i64 {
        let ids: Vec<i64> = names.iter().map(|n| self.id(n)).collect();
        let preview = self.preview(tracks(&ids));
        let (done, events) = self.run(&preview, StampMode::All);
        done.unwrap();
        let summary = summary(&events);
        assert_eq!(group(&summary, StampOutcome::Written).len(), names.len());
        summary.batch_id
    }

    fn undo(&self, batch_id: i64, fault: Fault) -> (Result<Vec<i64>, String>, Vec<StampEvent>) {
        let mut events = Vec::new();
        let done = undo::undo_batch(&self.state, batch_id, || true, fault, &mut |e| {
            events.push(e)
        });
        (done, events)
    }

    fn put_back(&self, batch_id: i64, fault: Fault) -> Result<KeptPutBackOutcome, String> {
        put_back_batch(&self.state, batch_id, fault, &mut Vec::new())
    }

    fn artist(&self, name: &str) -> Option<String> {
        read_tags_detailed(&self.source(name)).0.artist
    }

    fn edit_of(&self, name: &str) -> (Option<String>, Option<String>) {
        let id = self.id(name);
        let conn = self.state.db.lock().unwrap();
        conn.query_row(
            "SELECT title, artist FROM track_edits WHERE track_id = ?1",
            [id],
            |r| Ok((r.get(0)?, r.get(1)?)),
        )
        .unwrap_or((None, None))
    }

    fn recover(&self) -> WriteRecovery {
        let conn = self.state.db.lock().unwrap();
        let mut report = WriteRecovery::default();
        recover_root(&conn, self.root_id, &self.root, 100, &mut report).unwrap();
        sweep_pending(&conn, |_| true).unwrap();
        assert!(journal_rows(&conn, self.root_id).unwrap().is_empty());
        report
    }

    fn staged(&self) -> usize {
        fs::read_dir(&self.root)
            .unwrap()
            .filter(|e| {
                let name = e.as_ref().unwrap().file_name();
                name.to_string_lossy().starts_with(".plisto")
            })
            .count()
    }

    fn batch_undone(&self, batch_id: i64) -> bool {
        let conn = self.state.db.lock().unwrap();
        batch_row(&conn, batch_id)
            .unwrap()
            .unwrap()
            .undone_at
            .is_some()
    }
}

// Rewrites a FLAC file as another program would: the same audio, the comment holding `entries`.
fn retag(rig: &Rig, name: &str, entries: &[&str]) {
    fs::write(rig.source(name), flac(entries)).unwrap();
}

#[test]
fn an_undo_reverts_the_units_still_as_written_and_keeps_an_outside_retag() {
    let rig = Rig::with_files(
        "undo_retag",
        &[("a.flac", flac(&["TITLE=Old", "ARTIST=Band"]))],
    );
    rig.edit("a.flac", Some("New"), Some("Crew"));
    let batch = rig.stamp(&["a.flac"]);
    assert_eq!(
        rig.edit_of("a.flac"),
        (None, None),
        "both edits now live in the file"
    );
    // Another program changes the artist and adds a comment; the title stays as written.
    retag(
        &rig,
        "a.flac",
        &["TITLE=New", "ARTIST=Outside", "COMMENT=Later"],
    );

    let (done, events) = rig.undo(batch, Fault::NONE);
    done.unwrap();
    let summary = summary(&events);
    assert_eq!(group(&summary, StampOutcome::Reverted), [rig.id("a.flac")]);
    assert!(!summary.cancelled);
    assert_eq!(rig.title("a.flac").as_deref(), Some("Old"));
    assert_eq!(rig.artist("a.flac").as_deref(), Some("Outside"));
    let bytes = fs::read(rig.source("a.flac")).unwrap();
    let later = b"COMMENT=Later";
    assert!(
        bytes.windows(later.len()).any(|w| w == later),
        "an unrelated edit stays"
    );
    assert_eq!(
        rig.edit_of("a.flac"),
        (Some("New".to_string()), None),
        "only the reverted field gets its edit back"
    );
    assert!(rig.batch_undone(batch));
    let conn = rig.state.db.lock().unwrap();
    assert!(
        kept_backups(&conn).unwrap().is_empty(),
        "the kept original is swept"
    );
    drop(conn);
    assert_eq!(rig.staged(), 0);
}

#[test]
fn a_newer_edit_wins_over_the_cleared_one_and_a_wholly_changed_file_keeps_what_it_holds() {
    let files = [
        ("a.flac", flac(&["TITLE=Old"])),
        ("b.flac", flac(&["TITLE=Old"])),
    ];
    let rig = Rig::with_files("undo_newer", &files);
    rig.edit("a.flac", Some("New"), None);
    rig.edit("b.flac", Some("New"), None);
    let batch = rig.stamp(&["a.flac", "b.flac"]);
    rig.edit("a.flac", Some("Newer"), None);
    retag(&rig, "b.flac", &["TITLE=Outside"]);
    let b_before = fs::read(rig.source("b.flac")).unwrap();

    let (done, events) = rig.undo(batch, Fault::NONE);
    done.unwrap();
    let summary = summary(&events);
    assert_eq!(group(&summary, StampOutcome::Reverted), [rig.id("a.flac")]);
    assert_eq!(
        group(&summary, StampOutcome::Skipped(SkipReason::Changed)),
        [rig.id("b.flac")]
    );
    assert_eq!(rig.title("a.flac").as_deref(), Some("Old"));
    assert_eq!(rig.edit_of("a.flac").0.as_deref(), Some("Newer"));
    assert_eq!(fs::read(rig.source("b.flac")).unwrap(), b_before);
    let b = rig.id("b.flac");
    let conn = rig.state.db.lock().unwrap();
    let kept = kept_backups(&conn).unwrap();
    assert_eq!(kept.len(), 1, "the changed file keeps its original");
    assert_eq!(kept[0].track_id, Some(b));
}

#[test]
fn an_undo_of_a_stamp_that_grew_the_tag_restores_every_unit() {
    let long = "A title long enough that the tag outgrows its padding and the audio moves on";
    let files = [
        ("a.flac", flac(&["TITLE=Old"])),
        ("b.mp3", mp3(3, &[text(3, b"TIT2", &["Old"])])),
    ];
    let rig = Rig::with_files("undo_grow", &files);
    let originals: Vec<Vec<u8>> = ["a.flac", "b.mp3"]
        .iter()
        .map(|n| fs::read(rig.source(n)).unwrap())
        .collect();
    rig.edit("a.flac", Some(long), Some("Crew"));
    rig.edit("b.mp3", Some(long), Some("Crew"));
    let batch = rig.stamp(&["a.flac", "b.mp3"]);
    assert!(fs::metadata(rig.source("b.mp3")).unwrap().len() > originals[1].len() as u64);

    let (done, events) = rig.undo(batch, Fault::NONE);
    done.unwrap();
    assert_eq!(group(&summary(&events), StampOutcome::Reverted).len(), 2);
    let walkers: [(&str, &dyn Walk); 2] = [("a.flac", &Flac), ("b.mp3", &Mp3)];
    for ((name, walker), original) in walkers.iter().zip(&originals) {
        let units = |bytes: Option<&[u8]>| {
            let path = rig.root.join("walk.tmp");
            if let Some(bytes) = bytes {
                fs::write(&path, bytes).unwrap();
            }
            let file = if bytes.is_some() {
                path.clone()
            } else {
                rig.source(name)
            };
            let (never_yield, never) = (AtomicBool::new(false), || false);
            let layout = walker
                .walk(
                    &mut fs::File::open(&file).unwrap(),
                    &mut Pace::new(&never_yield, &never),
                )
                .unwrap();
            let _ = fs::remove_file(&path);
            layout
                .units
                .into_iter()
                .map(|u| (u.key, u.blake3))
                .collect::<Vec<_>>()
        };
        assert_eq!(units(None), units(Some(original)), "{name}");
        assert_eq!(rig.artist(name), None, "{name}: the added artist is gone");
    }
}

#[test]
fn every_tagged_format_takes_the_undo() {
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
    let rig = Rig::with_files("undo_formats", &files);
    let names = ["a.flac", "b.mp3", "c.wav", "d.m4a"];
    for name in names {
        rig.retitle(name, "A longer title");
    }
    let batch = rig.stamp(&names);

    let (done, events) = rig.undo(batch, Fault::NONE);
    done.unwrap();
    assert_eq!(
        group(&summary(&events), StampOutcome::Reverted).len(),
        4,
        "{events:?}"
    );
    for name in names {
        assert_eq!(rig.title(name).as_deref(), Some("Old"), "{name}");
        assert_eq!(rig.artist(name).as_deref(), Some("Band"), "{name}");
    }
}

#[test]
fn a_stopped_undo_leaves_the_batch_to_undo_and_a_finished_one_closes_it() {
    let rig = Rig::new("undo_stop", &["a.flac"]);
    rig.retitle("a.flac", "New");
    let batch = rig.stamp(&["a.flac"]);
    rig.state.file_write_cancel.store(true, Ordering::SeqCst);
    let (done, events) = rig.undo(batch, Fault::NONE);
    done.unwrap();
    assert!(summary(&events).cancelled);
    assert!(!rig.batch_undone(batch));
    assert_eq!(rig.title("a.flac").as_deref(), Some("New"));

    let (done, events) = rig.undo(batch, Fault::NONE);
    done.unwrap();
    assert_eq!(group(&summary(&events), StampOutcome::Reverted).len(), 1);
    assert!(rig.batch_undone(batch));
    assert_eq!(
        rig.undo(batch, Fault::NONE).0,
        Err("unavailable: nothing to undo".to_string())
    );
}

#[test]
fn a_stop_at_any_step_of_an_undo_leaves_one_whole_file_after_recovery() {
    for step in STEPS_TO_SYNC
        .into_iter()
        .chain([Step::Finished, Step::Swept])
    {
        let rig = Rig::new("undo_fault", &["a.flac"]);
        rig.retitle("a.flac", "New title");
        let batch = rig.stamp(&["a.flac"]);
        let stamped = fs::read(rig.source("a.flac")).unwrap();

        let (done, _) = rig.undo(batch, Fault::abort_after(step));
        assert!(done.is_err(), "{step:?}");
        let report = rig.recover();
        assert!(report.needs_attention.is_empty(), "{step:?}");
        let now = fs::read(rig.source("a.flac")).unwrap();
        let committed = matches!(step, Step::Finished | Step::Swept);
        // The undone file keeps the padding the stamp added, so it reads as the original by its units.
        match committed {
            true => assert_eq!(rig.title("a.flac").as_deref(), Some("Old"), "{step:?}"),
            false => assert_eq!(now, stamped, "{step:?}"),
        }
        let conn = rig.state.db.lock().unwrap();
        assert_eq!(
            kept_backups(&conn).unwrap().is_empty(),
            committed,
            "{step:?}"
        );
        drop(conn);
        assert_eq!(rig.staged(), if committed { 0 } else { 1 }, "{step:?}");
    }
}

#[test]
fn putting_back_restores_files_as_written_and_counts_the_changed_and_the_missing() {
    let rig = Rig::new("put_back", &["a.flac", "b.flac", "c.flac"]);
    let originals: Vec<Vec<u8>> = ["a.flac", "b.flac", "c.flac"]
        .iter()
        .map(|n| fs::read(rig.source(n)).unwrap())
        .collect();
    for name in ["a.flac", "b.flac", "c.flac"] {
        rig.retitle(name, "New");
    }
    let batch = rig.stamp(&["a.flac", "b.flac", "c.flac"]);
    retag(&rig, "b.flac", &["TITLE=New", "ARTIST=Outside"]);
    let b_changed = fs::read(rig.source("b.flac")).unwrap();
    let rows = rig.undo_rows(batch);
    let c_row = rows
        .iter()
        .find(|r| r.track_id == Some(rig.id("c.flac")))
        .unwrap();
    fs::remove_file(rig.root.join(c_row.backup_name.as_deref().unwrap())).unwrap();

    let out = rig.put_back(batch, Fault::NONE).unwrap();
    assert_eq!(
        out,
        KeptPutBackOutcome {
            restored: 1,
            changed: 1,
            missing: 1,
            in_use: 0,
            failed: 0,
        }
    );
    assert_eq!(fs::read(rig.source("a.flac")).unwrap(), originals[0]);
    assert_eq!(fs::read(rig.source("b.flac")).unwrap(), b_changed);
    assert_eq!(rig.title("c.flac").as_deref(), Some("New"));
    assert!(!rig.batch_undone(batch), "a file is still kept");
    let (a, b) = (rig.id("a.flac"), rig.id("b.flac"));
    let conn = rig.state.db.lock().unwrap();
    let kept = kept_backups(&conn).unwrap();
    assert!(kept.iter().any(|r| r.track_id == Some(b)));
    assert!(kept.iter().all(|r| r.track_id != Some(a)));
    drop(conn);
    rig.recover();
    assert_eq!(rig.staged(), 1, "the changed file keeps its original");
}

#[test]
fn a_stop_at_any_step_of_a_put_back_leaves_one_whole_file_after_recovery() {
    for step in STEPS_TO_SYNC
        .into_iter()
        .chain([Step::Finished, Step::Swept])
    {
        let rig = Rig::new("put_back_fault", &["a.flac"]);
        let original = fs::read(rig.source("a.flac")).unwrap();
        rig.retitle("a.flac", "New title");
        let batch = rig.stamp(&["a.flac"]);
        let stamped = fs::read(rig.source("a.flac")).unwrap();

        assert!(
            rig.put_back(batch, Fault::abort_after(step)).is_err(),
            "{step:?}"
        );
        let report = rig.recover();
        assert!(report.needs_attention.is_empty(), "{step:?}");
        let committed = matches!(step, Step::Finished | Step::Swept);
        let now = fs::read(rig.source("a.flac")).unwrap();
        assert_eq!(
            &now,
            if committed { &original } else { &stamped },
            "{step:?}"
        );
        let conn = rig.state.db.lock().unwrap();
        let kept = kept_backups(&conn).unwrap();
        assert_eq!(kept.is_empty(), committed, "{step:?}");
        if let Some(row) = kept.first() {
            let backup = rig.root.join(row.backup_name.as_deref().unwrap());
            assert_eq!(fs::read(backup).unwrap(), original, "{step:?}");
        }
        drop(conn);
        assert_eq!(rig.staged(), if committed { 0 } else { 1 }, "{step:?}");
    }
}

#[test]
fn discarding_a_batch_leaves_the_other_batches_backups() {
    let rig = Rig::new("discard_batch", &["a.flac", "b.flac"]);
    rig.retitle("a.flac", "New");
    rig.retitle("b.flac", "New");
    let first = rig.stamp(&["a.flac"]);
    let second = rig.stamp(&["b.flac"]);
    let conn = rig.state.db.lock().unwrap();
    let out = discard_batch(&conn, first, |_| true).unwrap();
    assert_eq!((out.discarded, out.failed, out.offline), (1, 0, 0));
    let kept = kept_backups(&conn).unwrap();
    assert_eq!(kept.len(), 1);
    assert_eq!(kept[0].batch_id, second);
    assert!(undo_rows(&conn, first)
        .unwrap()
        .iter()
        .all(|r| r.backup_name.is_none()));
}

#[test]
fn a_stamp_that_keeps_the_size_in_the_same_second_is_rolled_back_by_its_hash() {
    let rig = Rig::new("tie", &["a.flac"]);
    // A title of the same length keeps the file's size.
    rig.retitle("a.flac", "New");
    let original = fs::read(rig.source("a.flac")).unwrap();
    let modified = fs::metadata(rig.source("a.flac"))
        .unwrap()
        .modified()
        .unwrap();
    let preview = rig.preview(tracks(&[rig.id("a.flac")]));

    let (done, _) = rig.run_with(&preview, StampMode::All, Fault::abort_after(Step::Replaced));
    assert!(done.is_err());
    let stamped = fs::read(rig.source("a.flac")).unwrap();
    assert_eq!(stamped.len(), original.len());
    assert_ne!(stamped, original);
    fs::File::options()
        .write(true)
        .open(rig.source("a.flac"))
        .unwrap()
        .set_modified(modified)
        .unwrap();

    let report = rig.recover();
    assert!(report.needs_attention.is_empty());
    assert_eq!(report.restored, 1);
    assert_eq!(fs::read(rig.source("a.flac")).unwrap(), original);
    assert_eq!(rig.staged(), 0);
}

// Adds a comment frame to the ID3 tag of a WAV file, every other byte kept, as another program would.
fn add_comment(path: &std::path::Path) {
    use crate::file_writes::container::emit::emit;
    use crate::file_writes::container::id3v2::rebuild::{Change, FrameEdit};
    use crate::file_writes::container::riff::tags::TagChanges;
    use crate::file_writes::stamp::{plan_edits, StampEdits};
    let body = [&[0u8][..], b"eng", b"\0", b"hi"].concat();
    let mut frame = b"COMM".to_vec();
    frame.extend_from_slice(&(body.len() as u32).to_be_bytes());
    frame.extend_from_slice(&[0, 0]);
    frame.extend(body);
    let edits = StampEdits::Wav(TagChanges {
        restore: None,
        info: Vec::new(),
        id3: vec![Change {
            id: *b"COMM",
            occurrence: 0,
            edit: FrameEdit::Raw(frame),
        }],
    });
    let (never_yield, never) = (AtomicBool::new(false), || false);
    let mut pace = Pace::new(&never_yield, &never);
    let planned = plan_edits(&mut fs::File::open(path).unwrap(), &edits, &mut pace).unwrap();
    let temp = path.with_extension("retag");
    emit(path, &planned.layout, &planned.plan, &temp, &mut pace).unwrap();
    fs::rename(&temp, path).unwrap();
}

#[test]
fn an_undo_whose_reverted_fields_would_not_read_as_before_is_refused() {
    let files = [(
        "a.wav",
        wav(&[info(&[(b"INAM", "Old"), (b"IART", "Band")])]),
    )];
    let rig = Rig::with_files("undo_reads", &files);
    rig.retitle("a.wav", "A longer title");
    let batch = rig.stamp(&["a.wav"]);
    // The stamp gave the file an ID3 tag; a comment added to it keeps the tag once the undo takes the
    // stamp's frames out, and the scan would then read no title where the original read "Old".
    add_comment(&rig.source("a.wav"));
    let before = fs::read(rig.source("a.wav")).unwrap();

    let (done, events) = rig.undo(batch, Fault::NONE);
    done.unwrap();
    let failed = events.iter().find_map(|e| match e {
        StampEvent::File {
            outcome: StampOutcome::Skipped(SkipReason::Failed),
            detail,
            ..
        } => detail.clone(),
        _ => None,
    });
    assert!(
        failed.is_some_and(|d| d.starts_with("refused")),
        "{events:?}"
    );
    assert_eq!(fs::read(rig.source("a.wav")).unwrap(), before);
    assert_eq!(rig.staged(), 1, "the stamp's original stays kept");
}

#[test]
fn a_file_the_player_holds_is_counted_as_failed_by_a_put_back() {
    let rig = Rig::new("put_back_held", &["a.flac"]);
    rig.retitle("a.flac", "New");
    let batch = rig.stamp(&["a.flac"]);
    rig.state.player_status.lock().unwrap().track_id = Some(rig.id("a.flac"));
    let out = rig.put_back(batch, Fault::NONE).unwrap();
    assert_eq!((out.restored, out.in_use, out.failed), (0, 1, 0));
    assert_eq!(rig.title("a.flac").as_deref(), Some("New"));
}

// ---- WAV INFO ----

// Files the track into an album and gives it a title, an artist and `genres`.
fn file_it(rig: &Rig, name: &str, artist: &str, genres: &[&str]) {
    let id = rig.id(name);
    {
        let mut conn = rig.state.db.lock().unwrap();
        db::create_album(
            &mut conn,
            Some("Album".to_string()),
            Some("Band".to_string()),
            Some(2020),
            None,
            None,
            &[id],
            "album",
            1,
        )
        .unwrap();
        let ids: Vec<i64> = genres
            .iter()
            .map(|g| db::get_or_create_genre(&conn, g, 1).unwrap())
            .collect();
        db::set_track_genres(&conn, id, &ids).unwrap();
    }
    rig.edit(name, Some("Title"), Some(artist));
}

// The INFO strings of a WAV, id and value in list order.
fn info_of(path: &std::path::Path) -> Vec<(String, String)> {
    let bytes = fs::read(path).unwrap();
    let (never_yield, never) = (AtomicBool::new(false), || false);
    let mut pace = Pace::new(&never_yield, &never);
    let riff = walk_riff(
        &mut std::io::Cursor::new(&bytes),
        bytes.len() as u64,
        &mut pace,
    )
    .unwrap();
    let subs = riff
        .info()
        .map(|i| i.subchunks.as_slice())
        .unwrap_or_default();
    subs.iter()
        .map(|sub| {
            let range = &sub.unit.range;
            let body = &bytes[range.start as usize + 8..range.end as usize];
            let text = body.split(|&b| b == 0).next().unwrap_or_default();
            (
                String::from_utf8_lossy(&sub.unit.key.id).into_owned(),
                String::from_utf8_lossy(text).into_owned(),
            )
        })
        .collect()
}

fn pairs(of: &[(&str, &str)]) -> Vec<(String, String)> {
    of.iter()
        .map(|(a, b)| (a.to_string(), b.to_string()))
        .collect()
}

// Stamps `file`, checks its INFO list, undoes and compares the bytes.
fn round_trip(tag: &str, file: Vec<u8>, artist: &str, genres: &[&str], after: &[(&str, &str)]) {
    let rig = Rig::with_files(tag, &[("a.wav", file.clone())]);
    file_it(&rig, "a.wav", artist, genres);
    let batch = rig.stamp(&["a.wav"]);
    assert_eq!(info_of(&rig.source("a.wav")), pairs(after), "{tag}");
    assert_eq!(rig.title("a.wav").as_deref(), Some("Title"));
    let (done, events) = rig.undo(batch, Fault::NONE);
    done.unwrap();
    assert_eq!(
        fs::read(rig.source("a.wav")).unwrap(),
        file,
        "{tag} {events:?}"
    );
    assert_eq!(rig.staged(), 0);
}

const ALL_SIX: [(&str, &str); 6] = [
    ("INAM", "Title"),
    ("IART", "Singer"),
    ("IPRD", "Album"),
    ("ICRD", "2020"),
    ("ITRK", "1"),
    ("IGNR", "Pop"),
];

#[test]
fn a_bare_wav_gets_every_info_field_and_undo_restores_its_bytes() {
    let file = wav(&[chunk(b"bext", &[7u8; 603]), chunk(b"cue ", &[0u8; 4])]);
    round_trip("info_bare", file, "Singer", &["Pop"], &ALL_SIX);
}

#[test]
fn an_info_list_holding_an_album_is_completed_beside_a_tight_id3_tag_and_restored() {
    let tag = id3(3, &[text(3, b"TALB", &["Album"])]);
    let file = wav(&[info(&[(b"IPRD", "Album")]), chunk(b"id3 ", &tag)]);
    let after = [2, 0, 1, 3, 4, 5].map(|i| ALL_SIX[i]);
    round_trip("info_album", file, "Singer", &["Pop"], &after);
}

#[test]
fn a_full_info_list_takes_the_library_values_and_is_restored() {
    let file = wav(&[info(&[
        (b"INAM", "Old"),
        (b"IART", "Old"),
        (b"IPRD", "Old"),
        (b"ICRD", "1999-01-02"),
        (b"ITRK", "07"),
        (b"IGNR", "Old"),
        (b"ICMT", "kept"),
    ])]);
    let after = [
        ("INAM", "Title"),
        ("IART", "Singer"),
        ("IPRD", "Album"),
        ("ICRD", "2020"),
        ("ITRK", "01"),
        ("IGNR", "Pop"),
        ("ICMT", "kept"),
    ];
    round_trip("info_full", file, "Singer", &["Pop"], &after);
}

#[test]
fn a_non_ascii_artist_is_left_out_of_info_and_undo_restores_the_bytes() {
    let after = [0, 2, 3, 4, 5].map(|i| ALL_SIX[i]);
    round_trip("info_ascii", wav(&[]), "Caf\u{e9}", &["Pop"], &after);
}

#[test]
fn several_genres_are_joined_in_info_and_undo_restores_the_bytes() {
    let mut after = ALL_SIX;
    after[5].1 = "Pop; Rock";
    round_trip("info_genres", wav(&[]), "Singer", &["Pop", "Rock"], &after);

    let old = wav(&[info(&[(b"IGNR", "Old")])]);
    let after = [5, 0, 1, 2, 3, 4].map(|i| after[i]);
    round_trip("info_genres_old", old, "Singer", &["Pop", "Rock"], &after);
}

#[test]
fn a_write_adding_info_recovers_to_one_whole_file_after_any_step() {
    let original = wav(&[]);
    for (n, step) in STEPS_TO_SYNC.into_iter().enumerate() {
        let rig = Rig::with_files(&format!("info_fault_{n}"), &[("a.wav", original.clone())]);
        file_it(&rig, "a.wav", "Singer", &["Pop"]);
        let preview = rig.preview(tracks(&[rig.id("a.wav")]));
        let (done, _) = rig.run_with(&preview, StampMode::All, Fault::abort_after(step));
        assert!(done.is_err(), "{step:?}");
        rig.recover();
        assert_eq!(fs::read(rig.source("a.wav")).unwrap(), original, "{step:?}");
        assert_eq!(rig.staged(), 0, "{step:?}");
    }
}

#[test]
fn an_undo_of_added_info_recovers_to_one_whole_file_after_any_step() {
    let original = wav(&[]);
    for (n, step) in STEPS_TO_SYNC.into_iter().enumerate() {
        let rig = Rig::with_files(&format!("info_undo_{n}"), &[("a.wav", original.clone())]);
        file_it(&rig, "a.wav", "Singer", &["Pop"]);
        let batch = rig.stamp(&["a.wav"]);
        let stamped = fs::read(rig.source("a.wav")).unwrap();
        let (done, _) = rig.undo(batch, Fault::abort_after(step));
        assert!(done.is_err(), "{step:?}");
        rig.recover();
        let now = fs::read(rig.source("a.wav")).unwrap();
        assert!(now == original || now == stamped, "{step:?}");
    }
}

#[test]
fn putting_back_a_stamp_that_added_info_restores_the_bytes() {
    let original = wav(&[]);
    let rig = Rig::with_files("info_put_back", &[("a.wav", original.clone())]);
    file_it(&rig, "a.wav", "Singer", &["Pop"]);
    let batch = rig.stamp(&["a.wav"]);
    assert_eq!(rig.put_back(batch, Fault::NONE).unwrap().restored, 1);
    assert_eq!(fs::read(rig.source("a.wav")).unwrap(), original);
}

// The body of the first TCON frame of a file, header left out.
fn tcon_of(path: &std::path::Path) -> Vec<u8> {
    let bytes = fs::read(path).unwrap();
    let at = bytes
        .windows(4)
        .position(|w| w == b"TCON")
        .expect("a TCON frame");
    let size = u32::from_be_bytes(bytes[at + 4..at + 8].try_into().unwrap()) as usize;
    bytes[at + 10..at + 10 + size].to_vec()
}

// The frames of a tag holding what `file_it` files, but for one genre.
fn filed_frames() -> Vec<Vec<u8>> {
    [
        (b"TIT2", "Title"),
        (b"TPE1", "Singer"),
        (b"TALB", "Album"),
        (b"TPE2", "Band"),
        (b"TYER", "2020"),
        (b"TRCK", "1"),
        (b"TCON", "Rock"),
    ]
    .iter()
    .map(|(id, value)| text(3, id, &[value]))
    .collect()
}

// Stamps `genres` into `file` and checks the TCON body, the scan's read and the differ count,
// then undoes and compares the bytes.
fn genre_trip(tag: &str, name: &str, file: Vec<u8>, genres: &[&str], body: &[u8]) {
    let rig = Rig::with_files(tag, &[(name, file.clone())]);
    file_it(&rig, name, "Singer", genres);
    let batch = rig.stamp(&[name]);
    assert_eq!(tcon_of(&rig.source(name)), body, "{tag}");
    let read = read_tags_detailed(&rig.source(name)).0;
    let want: Vec<String> = genres.iter().map(|g| g.to_string()).collect();
    assert_eq!(read.genres, Some(want), "{tag}");
    let scope = tracks(&[rig.id(name)]);
    let count = differ_count(&rig.state.db.lock().unwrap(), &scope).unwrap();
    assert_eq!(count, 0, "{tag}");
    let again = rig.preview(scope);
    assert!(again.files.is_empty(), "{tag} {:?}", again.files);
    let (done, events) = rig.undo(batch, Fault::NONE);
    done.unwrap();
    assert_eq!(
        fs::read(rig.source(name)).unwrap(),
        file,
        "{tag} {events:?}"
    );
}

#[test]
fn several_genres_are_written_into_v23_and_undo_restores_the_bytes() {
    let one = || id3(3, &filed_frames());
    let list: &[u8] = b"\0Rock\0Pop";
    let both = ["Rock", "Pop"];
    genre_trip("g_mp3_tag", "a.mp3", mp3(3, &filed_frames()), &both, list);
    genre_trip("g_mp3_new", "a.mp3", mp3_silence(20), &both, list);
    genre_trip(
        "g_wav_tag",
        "a.wav",
        wav(&[chunk(b"id3 ", &one())]),
        &both,
        list,
    );
    genre_trip("g_wav_new", "a.wav", wav(&[]), &both, list);
    let old = wav(&[info(&[(b"IGNR", "Old")])]);
    genre_trip("g_wav_info", "a.wav", old, &both, list);
}

#[test]
fn several_genres_beyond_latin1_are_written_as_utf16_values() {
    let body = b"\x01\xFF\xFER\0o\0c\0k\0\0\0\xFF\xFE\xA9\x03";
    let file = mp3(3, &filed_frames());
    genre_trip("g_utf16", "a.mp3", file, &["Rock", "\u{3a9}"], body);

    let file = mp3(3, &filed_frames());
    let written = ["(17)", "\u{3a9}", "((RX)"].map(str::to_string);
    let body = text_body(UTF16, &written);
    genre_trip(
        "g_utf16_codes",
        "a.mp3",
        file,
        &["(17)", "\u{3a9}", "(RX)"],
        &body,
    );
}

#[test]
fn genres_shaped_like_codes_read_back_as_their_text() {
    for (n, value) in ["(17)", "(RX)", "(Live)", "((x)", "((x", "(", "200"]
        .into_iter()
        .enumerate()
    {
        let escaped = match value.ends_with(')') {
            true => format!("({value}"),
            false => value.to_string(),
        };
        let alone = format!("\0{escaped}");
        let last = format!("\0Pop\0{escaped}");
        let first = format!("\0{value}\0Pop");
        for (at, genres, body) in [
            ("alone", vec![value], alone),
            ("last", vec!["Pop", value], last),
            ("first", vec![value, "Pop"], first),
        ] {
            let tag = format!("g_code_{n}_{at}");
            genre_trip(&tag, "a.mp3", mp3_silence(20), &genres, body.as_bytes());
        }
    }
    // Text after the parentheses stays whole everywhere but in the last value.
    let body = b"\0(Live) at X\0Pop";
    genre_trip(
        "g_tail",
        "a.mp3",
        mp3_silence(20),
        &["(Live) at X", "Pop"],
        body,
    );
}

// A bare number up to three digits, "RX", "CR", and a last value with text after its
// parentheses have no spelling the scan reads back, so the file is left as it was.
#[test]
fn a_genre_the_scan_cannot_read_back_leaves_the_file_alone() {
    let cases: [&[&str]; 5] = [
        &["17"],
        &["RX", "Pop"],
        &["Pop", "CR"],
        &["(Live) at X"],
        &["Pop", "(Live) at X"],
    ];
    for (n, genres) in cases.into_iter().enumerate() {
        let file = mp3_silence(20);
        let rig = Rig::with_files(&format!("g_no_{n}"), &[("a.mp3", file.clone())]);
        file_it(&rig, "a.mp3", "Singer", genres);
        let preview = rig.preview(tracks(&[rig.id("a.mp3")]));
        let (done, events) = rig.run(&preview, StampMode::All);
        done.unwrap();
        let summary = summary(&events);
        assert!(
            group(&summary, StampOutcome::Written).is_empty(),
            "{genres:?}"
        );
        assert_eq!(fs::read(rig.source("a.mp3")).unwrap(), file, "{genres:?}");
    }
}
