/*
 * The corpus check: the owner's own files, in a local folder named by `PLISTO_WRITE_CORPUS`, run
 * through the scenarios a format phase registered. The folder holds `wav/ flac/ mp3/ m4a/` and
 * `refuse/` and is only read; the one exception is `.golden/`, written in bless mode. Outputs go
 * to `PLISTO_WRITE_CORPUS_OUT`, or to a temp folder that is kept, with its path printed, only when
 * a scenario fails. Without the variable the test prints a skip line and passes.
 */

// -- Module Declarations --
pub mod golden;
pub mod scenarios;

// -- Library Imports --
use std::env;
use std::fs;
use std::path::{Path, PathBuf};

// -- Local Imports --
use super::formats::format_id;
use crate::splice::Format;
use golden::Golden;
use scenarios::{run_file, Kind, Outcome, Registry, Row};

/// The formats with a corpus folder.
pub const FORMATS: [Format; 4] = [Format::Wav, Format::Flac, Format::Mp3, Format::M4a];

/// The folder of files that must be refused.
pub const REFUSE: &str = "refuse";

pub const SKIP_LINE: &str = "corpus skipped: PLISTO_WRITE_CORPUS is not set; no format is flipped";

/// The corpus folder the environment names.
pub fn root_from_env() -> Option<PathBuf> {
    env::var_os("PLISTO_WRITE_CORPUS")
        .filter(|v| !v.is_empty())
        .map(PathBuf::from)
}

/// A count a variable names, or None when unset or not a number.
pub fn count_from_env(name: &str) -> Option<usize> {
    env::var(name).ok()?.trim().parse().ok()
}

/// The audio files under `dir`, in path order, those of `format` when one is given.
pub fn audio_files(dir: &Path, format: Option<Format>) -> Vec<PathBuf> {
    let mut found = Vec::new();
    let mut pending = vec![dir.to_path_buf()];
    while let Some(next) = pending.pop() {
        let Ok(entries) = fs::read_dir(&next) else {
            continue;
        };
        for entry in entries.flatten() {
            let path = entry.path();
            match entry.file_type() {
                Ok(t) if t.is_dir() => pending.push(path),
                Ok(t) if t.is_file() => {
                    let own = Format::from_source(&path);
                    if own.is_some() && (format.is_none() || own == format) {
                        found.push(path);
                    }
                }
                _ => {}
            }
        }
    }
    found.sort();
    found
}

/// A corpus folder and the cap on files per folder.
pub struct Corpus {
    pub root: PathBuf,
    pub limit: Option<usize>,
}

impl Corpus {
    pub fn from_env() -> Option<Self> {
        Some(Corpus {
            root: root_from_env()?,
            limit: count_from_env("PLISTO_WRITE_CORPUS_LIMIT"),
        })
    }

    /// The files of one folder, capped by the limit.
    pub fn files(&self, folder: &str) -> Vec<PathBuf> {
        let mut files = audio_files(&self.root.join(folder), None);
        files.truncate(self.limit.unwrap_or(usize::MAX));
        files
    }

    /// The golden lists, written only when `PLISTO_WRITE_CORPUS_BLESS` is set.
    pub fn golden(&self) -> Golden {
        let bless = env::var_os("PLISTO_WRITE_CORPUS_BLESS").is_some_and(|v| v == "1");
        Golden::at(self.root.join(".golden"), bless)
    }
}

/// What a corpus run found: its rows, and how many files each folder held.
pub struct Report {
    pub rows: Vec<Row>,
    pub counts: Vec<(String, usize)>,
}

impl Report {
    pub fn failed(&self) -> usize {
        self.rows
            .iter()
            .filter(|r| matches!(r.outcome, Outcome::Failed(_)))
            .count()
    }

    pub fn print(&self) {
        for (folder, n) in &self.counts {
            println!("corpus {folder}: {n} files");
        }
        for r in &self.rows {
            println!(
                "corpus {} {} [{}] {} {}",
                r.folder,
                r.file,
                r.scenario,
                r.outcome.label(),
                r.outcome.detail()
            );
        }
        let passed = self
            .rows
            .iter()
            .filter(|r| r.outcome == Outcome::Passed)
            .count();
        let skipped = self
            .rows
            .iter()
            .filter(|r| matches!(r.outcome, Outcome::Skipped(_)))
            .count();
        println!(
            "corpus: {passed} passed, {skipped} skipped, {} failed",
            self.failed()
        );
    }
}

/// Runs the scenarios on every file of the corpus, writing outputs under `out`.
pub fn run(corpus: &Corpus, registry: &Registry, golden: &Golden, out: &Path) -> Report {
    let mut report = Report {
        rows: Vec::new(),
        counts: Vec::new(),
    };
    let folders = FORMATS
        .iter()
        .map(|&f| (format_id(f), Kind::Format))
        .chain([(REFUSE, Kind::Refuse)]);
    for (folder, kind) in folders {
        let files = corpus.files(folder);
        report.counts.push((folder.to_string(), files.len()));
        for path in files {
            report
                .rows
                .extend(run_file(registry, kind, folder, &path, out, golden, false));
        }
    }
    report
}

/// The folder a run writes outputs to. A named folder is the owner's and is never deleted; a temp
/// folder is deleted unless the run failed.
pub struct OutDir {
    pub path: PathBuf,
    temp: bool,
}

impl OutDir {
    pub fn create() -> std::io::Result<Self> {
        let (path, temp) = match env::var_os("PLISTO_WRITE_CORPUS_OUT").filter(|v| !v.is_empty()) {
            Some(named) => (PathBuf::from(named), false),
            None => (
                env::temp_dir().join(format!("plisto_corpus_out_{}", std::process::id())),
                true,
            ),
        };
        fs::create_dir_all(&path)?;
        Ok(OutDir { path, temp })
    }

    pub fn settle(self, failed: bool) {
        match (self.temp, failed) {
            (true, false) => {
                let _ = fs::remove_dir_all(&self.path);
            }
            (true, true) => println!("corpus outputs kept at {}", self.path.display()),
            (false, _) => {}
        }
    }
}

pub struct TempDir {
    pub path: PathBuf,
}

impl TempDir {
    pub fn new(tag: &str) -> Self {
        use std::sync::atomic::{AtomicU32, Ordering};
        static COUNTER: AtomicU32 = AtomicU32::new(0);
        let n = COUNTER.fetch_add(1, Ordering::Relaxed);
        let path = env::temp_dir().join(format!("plisto_wc_{tag}_{}_{n}", std::process::id()));
        let _ = fs::remove_dir_all(&path);
        fs::create_dir_all(&path).unwrap();
        TempDir { path }
    }
}

impl Drop for TempDir {
    fn drop(&mut self) {
        let _ = fs::remove_dir_all(&self.path);
    }
}

mod tests;
