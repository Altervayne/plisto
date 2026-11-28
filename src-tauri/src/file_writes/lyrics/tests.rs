use super::*;
use crate::db::file_writes::{journal_rows, kept_backups, last_batch, undo_row};
use crate::file_writes::backups::kept_places;
use crate::file_writes::fault::Fault;
use crate::file_writes::trim::tests::{Fixture, NOW};
use crate::lyrics::parse_bytes;
use crate::lyrics::serialize::serialize;
use std::path::PathBuf;

pub(crate) const LRC: &str = "song.lrc";
pub(crate) const PRIOR: &[u8] = b"[ti:Song]\r\n[00:01.00]First line\r\n[00:02.50]Second line\r\n";
pub(crate) const SAVED: &[u8] = b"[ti:Song]\r\n[00:01.00]First line, fixed\r\n";

/// The trim fixture's scanned track, with `prior` as its lyrics file when given.
pub(crate) struct Lyrics {
    pub f: Fixture,
}

impl Lyrics {
    pub fn new(tag: &str, prior: Option<&[u8]>) -> Self {
        let f = Fixture::new(tag);
        if let Some(bytes) = prior {
            fs::write(f.root.join(LRC), bytes).unwrap();
        }
        Lyrics { f }
    }

    pub fn path(&self) -> PathBuf {
        self.f.root.join(LRC)
    }

    /// The lyrics file as it is on disk now.
    pub fn side(&self) -> LyricsFile {
        let prior = fs::read(self.path()).ok();
        let (size, mtime) = file_stats_checked(&self.path()).unwrap_or((0, 0));
        LyricsFile {
            file: TrimFile {
                source: self.path(),
                rel_path: LRC.to_string(),
                size,
                mtime,
                duration_ms: None,
                ..self.f.file()
            },
            prior,
        }
    }

    pub fn save(&self, side: &LyricsFile, bytes: &[u8], fault: Fault) -> Result<Saved, Halt> {
        let mut run = WriteRun::new(&self.f.conn, fault, NOW);
        save_lyrics(&mut run, side, bytes)
    }

    pub fn undo(&self, undo_id: i64, fault: Fault) -> Result<(), Halt> {
        let undo = undo_row(&self.f.conn, undo_id).unwrap().unwrap();
        let mut run = WriteRun::new(&self.f.conn, fault, NOW + 1);
        undo_lyrics(&mut run, &self.side().file, &undo)
    }
}

#[test]
fn a_save_over_a_lyrics_file_keeps_its_bytes_in_the_row_and_sweeps_the_backup() {
    let l = Lyrics::new("lrc_replace", Some(PRIOR));
    let saved = l.save(&l.side(), SAVED, Fault::NONE).unwrap();

    assert_eq!(fs::read(l.path()).unwrap(), SAVED);
    assert_eq!(
        fs::read(l.f.source()).unwrap(),
        l.f.original,
        "audio untouched"
    );
    assert_eq!(l.f.staged(), Vec::<String>::new());
    assert_eq!(l.f.rows(), 0);
    let undo = undo_row(&l.f.conn, saved.undo_id).unwrap().unwrap();
    assert_eq!(undo.kind, "lyrics");
    assert_eq!(undo.rel_path, LRC);
    assert_eq!(undo.backup_name, None);
    assert_eq!(undo.sweep, Vec::new(), "swept");
    assert_eq!(
        prior_bytes(undo.prior_json.as_deref().unwrap()).unwrap(),
        PRIOR
    );
    assert!(holds_written(
        &l.path(),
        undo.written_json.as_deref().unwrap()
    ));
    let (size, mtime) = file_stats_checked(&l.path()).unwrap();
    assert_eq!((undo.post_size, undo.post_mtime), (size, mtime));
}

#[test]
fn a_save_with_no_lyrics_file_creates_one() {
    let l = Lyrics::new("lrc_create", None);
    let saved = l.save(&l.side(), SAVED, Fault::NONE).unwrap();

    assert_eq!(fs::read(l.path()).unwrap(), SAVED);
    assert_eq!(l.f.staged(), Vec::<String>::new());
    let undo = undo_row(&l.f.conn, saved.undo_id).unwrap().unwrap();
    assert_eq!(undo.prior_json, None, "no prior file");
    assert!(undo.written_json.is_some());
}

#[test]
fn a_create_never_replaces_a_file_that_appeared_meanwhile() {
    let l = Lyrics::new("lrc_appeared", None);
    let side = l.side();
    fs::write(l.path(), b"theirs").unwrap();

    let done = l.save(&side, SAVED, Fault::NONE);

    assert_eq!(done, Err(Halt::Failed(TrimFailure::Changed)));
    assert_eq!(fs::read(l.path()).unwrap(), b"theirs");
    assert_eq!(l.f.staged(), Vec::<String>::new());
    assert_eq!(l.f.rows(), 0);
}

#[test]
fn a_lossless_save_of_an_untouched_doc_writes_identical_bytes() {
    let files: [&[u8]; 5] = [
        PRIOR,
        include_bytes!("../../lyrics/fixtures/crlf.lrc"),
        include_bytes!("../../lyrics/fixtures/multi_stamp.lrc"),
        include_bytes!("../../lyrics/fixtures/enhanced_words.lrc"),
        include_bytes!("../../lyrics/fixtures/utf8_bom.lrc"),
    ];
    for bytes in files {
        let l = Lyrics::new("lrc_lossless", Some(bytes));
        let out = serialize(&parse_bytes(bytes, None).unwrap());
        assert!(!out.reencoded);
        l.save(&l.side(), &out.bytes, Fault::NONE).unwrap();
        assert_eq!(fs::read(l.path()).unwrap(), bytes);
    }
}

#[test]
fn an_undo_writes_the_prior_bytes_back() {
    let l = Lyrics::new("lrc_undo", Some(PRIOR));
    let saved = l.save(&l.side(), SAVED, Fault::NONE).unwrap();

    l.undo(saved.undo_id, Fault::NONE).unwrap();

    assert_eq!(fs::read(l.path()).unwrap(), PRIOR);
    assert_eq!(l.f.staged(), Vec::<String>::new());
    assert_eq!(l.f.rows(), 0);
    assert_eq!(
        undo_row(&l.f.conn, saved.undo_id).unwrap(),
        None,
        "undone and swept"
    );
}

#[test]
fn an_undo_of_a_create_removes_the_file() {
    let l = Lyrics::new("lrc_undo_create", None);
    let saved = l.save(&l.side(), SAVED, Fault::NONE).unwrap();

    l.undo(saved.undo_id, Fault::NONE).unwrap();

    assert!(!l.path().exists());
    assert_eq!(l.f.staged(), Vec::<String>::new());
    assert_eq!(fs::read(l.f.source()).unwrap(), l.f.original);
}

#[test]
fn only_the_newest_save_of_a_file_keeps_its_undo() {
    let l = Lyrics::new("lrc_retire", Some(PRIOR));
    l.save(&l.side(), SAVED, Fault::NONE).unwrap();
    let second = l.save(&l.side(), b"[00:03.00]Third", Fault::NONE).unwrap();

    let rows: i64 =
        l.f.conn
            .query_row("SELECT COUNT(*) FROM file_write_undo", [], |r| r.get(0))
            .unwrap();
    assert_eq!(rows, 1);
    let kept = undo_row(&l.f.conn, second.undo_id).unwrap().unwrap();
    assert_eq!(
        prior_bytes(kept.prior_json.as_deref().unwrap()).unwrap(),
        SAVED
    );
}

#[test]
fn a_lyrics_save_is_neither_a_kept_backup_nor_the_last_write() {
    let l = Lyrics::new("lrc_lists", Some(PRIOR));
    // Stopped before the sweep, so its row still lists the backup beside the file.
    let done = l.save(&l.side(), SAVED, Fault::abort_after(Step::Finished));
    assert_eq!(done, Err(Halt::Aborted(Step::Finished)));
    assert_eq!(l.f.staged().len(), 1);

    assert!(kept_backups(&l.f.conn).unwrap().is_empty());
    assert!(kept_places(&l.f.conn).unwrap().is_empty());
    assert_eq!(last_batch(&l.f.conn).unwrap(), None);
    assert!(journal_rows(&l.f.conn, l.f.root_id).unwrap().is_empty());
}

#[test]
fn holds_written_compares_the_bytes() {
    let l = Lyrics::new("lrc_holds", None);
    fs::write(l.path(), SAVED).unwrap();
    let json = serde_json::to_string(&written(SAVED, "0123456789abcdef")).unwrap();

    assert!(holds_written(&l.path(), &json));
    fs::write(l.path(), b"[ti:Song]\r\n[00:01.00]First line, fixeD\r\n").unwrap();
    assert!(!holds_written(&l.path(), &json), "same size, other bytes");
    fs::remove_file(l.path()).unwrap();
    assert!(!holds_written(&l.path(), &json));
}

#[test]
fn a_file_rewritten_before_the_swap_is_put_back_and_the_save_refused() {
    let l = Lyrics::new("lrc_rewritten", Some(PRIOR));
    let side = l.side();
    fs::write(l.path(), b"[00:01.00]Rewritten elsewhere, longer\r\n").unwrap();

    let done = l.save(&side, SAVED, Fault::NONE);

    assert_eq!(done, Err(Halt::Failed(TrimFailure::Changed)));
    assert_eq!(
        fs::read(l.path()).unwrap(),
        b"[00:01.00]Rewritten elsewhere, longer\r\n"
    );
    assert_eq!(l.f.staged(), Vec::<String>::new());
    assert_eq!(l.f.rows(), 0);
}
