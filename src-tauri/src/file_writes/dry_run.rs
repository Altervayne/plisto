/*
 * The dev-only dry run: copies files from a library folder into a scratch folder and runs the
 * scenarios on the copies only, so a writer meets real files without touching the library. It
 * never writes in place: it refuses a scratch folder that lies inside the library, the library
 * inside the scratch folder, a scratch folder inside the repository, and a non-empty scratch
 * folder that holds no marker of its own. Each source's size and mtime are read before and after,
 * and a difference fails the run. Compiled into tests only.
 */

// -- Library Imports --
use std::env;
use std::fs;
use std::path::{Component, Path, PathBuf};
use std::time::SystemTime;

use serde_json::json;

// -- Local Imports --
use super::corpus::scenarios::{run_file, Kind, Outcome, Registry};
use super::corpus::{audio_files, count_from_env, golden::Golden};
use super::formats::format_id;
use crate::splice::Format;

const MARKER: &str = ".plisto-dryrun";
const REPORT: &str = "dry-run-report.jsonl";

/// What the run is pointed at.
pub struct Plan {
    pub library: PathBuf,
    pub scratch: PathBuf,
    pub limit: Option<usize>,
    /// Takes every nth file, from the first.
    pub every: usize,
}

impl Plan {
    pub fn from_env() -> Option<Self> {
        let var = |name| {
            env::var_os(name)
                .filter(|v| !v.is_empty())
                .map(PathBuf::from)
        };
        Some(Plan {
            library: var("PLISTO_DRYRUN_LIBRARY")?,
            scratch: var("PLISTO_DRYRUN_SCRATCH")?,
            limit: count_from_env("PLISTO_DRYRUN_LIMIT"),
            every: count_from_env("PLISTO_DRYRUN_EVERY").unwrap_or(1).max(1),
        })
    }
}

/// What a run found.
#[derive(Debug, Default)]
pub struct Summary {
    pub files: usize,
    pub failed: usize,
    pub skipped: usize,
}

// The path with symlinks and `..` resolved as far as it exists, the rest kept as written.
fn resolve(path: &Path) -> PathBuf {
    let mut rest = Vec::new();
    let mut base = path.to_path_buf();
    loop {
        if let Ok(real) = base.canonicalize() {
            return rest.iter().rev().fold(real, |acc, part| acc.join(part));
        }
        match (base.file_name().map(|n| n.to_owned()), base.parent()) {
            (Some(name), Some(parent)) => {
                rest.push(name);
                base = parent.to_path_buf();
            }
            _ => return path.to_path_buf(),
        }
    }
}

fn has_parent_dir(path: &Path) -> bool {
    path.components().any(|c| c == Component::ParentDir)
}

/// Checks the two folders before anything is created or copied. Returns the resolved scratch path.
pub fn check_folders(library: &Path, scratch: &Path) -> Result<PathBuf, String> {
    if has_parent_dir(scratch) || has_parent_dir(library) {
        return Err("a folder path holds `..`".to_string());
    }
    let (library, scratch) = (resolve(library), resolve(scratch));
    if !library.is_dir() {
        return Err(format!(
            "the library folder {} does not exist",
            library.display()
        ));
    }
    if scratch.starts_with(&library) {
        return Err("the scratch folder lies inside the library".to_string());
    }
    if library.starts_with(&scratch) {
        return Err("the library lies inside the scratch folder".to_string());
    }
    let repo = resolve(&Path::new(env!("CARGO_MANIFEST_DIR")).join(".."));
    if scratch.starts_with(&repo) {
        return Err("the scratch folder lies inside the repository".to_string());
    }
    if let Ok(mut entries) = fs::read_dir(&scratch) {
        if entries.next().is_some() && !scratch.join(MARKER).is_file() {
            return Err(format!(
                "the scratch folder is not empty and has no {MARKER} marker"
            ));
        }
    }
    Ok(scratch)
}

type Stat = (u64, Option<SystemTime>);

fn stat(path: &Path) -> std::io::Result<Stat> {
    let meta = fs::metadata(path)?;
    Ok((meta.len(), meta.modified().ok()))
}

// A path the run may write: under the scratch folder, with no `..`.
fn assert_under(scratch: &Path, path: &Path) {
    assert!(
        !has_parent_dir(path) && path.starts_with(scratch),
        "{} is outside the scratch folder",
        path.display()
    );
}

/// Copies the chosen library files into `plan.scratch` and runs the dry-run scenarios on each copy.
/// A copy that passes is deleted; one that fails stays, and the report names its source.
pub fn run(plan: &Plan, registry: &Registry) -> Result<Summary, String> {
    let scratch = check_folders(&plan.library, &plan.scratch)?;
    let io = |e: std::io::Error| e.to_string();
    fs::create_dir_all(&scratch).map_err(io)?;
    fs::write(scratch.join(MARKER), b"scratch folder of the dry run\n").map_err(io)?;
    let out = scratch.join("out");
    fs::create_dir_all(&out).map_err(io)?;

    let chosen: Vec<PathBuf> = audio_files(&plan.library, None)
        .into_iter()
        .step_by(plan.every)
        .take(plan.limit.unwrap_or(usize::MAX))
        .collect();
    let mut summary = Summary::default();
    let mut lines = Vec::new();
    for (n, source) in chosen.iter().enumerate() {
        let format = Format::from_source(source).expect("audio_files lists known formats");
        let folder = format_id(format);
        let before = stat(source).map_err(io)?;
        let name = source.file_name().expect("a file has a name");
        let copy = scratch
            .join(folder)
            .join(format!("{n}-{}", name.to_string_lossy()));
        assert_under(&scratch, &copy);
        fs::create_dir_all(copy.parent().expect("a copy has a folder")).map_err(io)?;
        fs::copy(source, &copy).map_err(io)?;

        let rows = run_file(
            registry,
            Kind::Format,
            folder,
            &copy,
            &out,
            &Golden::none(),
            true,
        );
        let mut failed = rows.iter().any(|r| matches!(r.outcome, Outcome::Failed(_)));
        if stat(source).map_err(io)? != before {
            failed = true;
            lines.push(json!({
                "format": folder, "source": source, "scenario": "source untouched",
                "outcome": "FAIL", "detail": "the source's size or mtime changed",
            }));
        }
        for r in &rows {
            lines.push(json!({
                "format": folder, "source": source, "scenario": r.scenario,
                "outcome": r.outcome.label(), "detail": r.outcome.detail(),
            }));
        }
        summary.files += 1;
        summary.skipped += rows
            .iter()
            .filter(|r| matches!(r.outcome, Outcome::Skipped(_)))
            .count();
        match failed {
            true => summary.failed += 1,
            false => fs::remove_file(&copy).map_err(io)?,
        }
    }
    let report: String = lines.iter().map(|l| format!("{l}\n")).collect();
    fs::write(scratch.join(REPORT), report).map_err(io)?;
    Ok(summary)
}

mod tests;
