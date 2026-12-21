/*
 * The scenario runner of the corpus and the dry run. A scenario is a named check of one file; each
 * format phase registers the walker of its format and the scenarios it adds (a title edit, the
 * stamp set, an undo, trims) into a `Registry`. The ones here are format-free and run on any
 * registered walker: the walk against its golden list, the no-op write, the fuzz pass, and the
 * refusal of a file in `refuse/`. A file there is refused by its walk, or, when it walks, by a write
 * its format registered a refusal check for. A scenario with no walker to run on is skipped, never
 * passed.
 */

// -- Library Imports --
use std::fs::{self, File};
use std::io::Read;
use std::path::{Path, PathBuf};
use std::sync::atomic::AtomicBool;

// -- Local Imports --
use super::golden::Golden;
use crate::file_writes::container::emit::emit;
use crate::file_writes::container::pace::Pace;
use crate::file_writes::container::{Expect, Layout, Piece, WritePlan};
use crate::file_writes::fuzz::{fuzz_walker, MUTATIONS, SEED};
use crate::file_writes::verify::{Walk, WalkError};
use crate::splice::Format;

/// How far into a file the fuzz pass mutates, so a long file costs no more than a short one.
const FUZZ_WINDOW: u64 = 256 << 10;

/// What one scenario found.
#[derive(Debug, Clone, PartialEq, Eq)]
pub enum Outcome {
    Passed,
    Skipped(String),
    Failed(String),
}

impl Outcome {
    pub fn label(&self) -> &'static str {
        match self {
            Outcome::Passed => "pass",
            Outcome::Skipped(_) => "skip",
            Outcome::Failed(_) => "FAIL",
        }
    }

    pub fn detail(&self) -> &str {
        match self {
            Outcome::Passed => "",
            Outcome::Skipped(d) | Outcome::Failed(d) => d,
        }
    }
}

/// Which files a scenario runs on.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum Kind {
    /// The files of a format folder.
    Format,
    /// The files of `refuse/`.
    Refuse,
}

/// A named check of one file.
#[derive(Clone, Copy)]
pub struct Scenario {
    pub name: &'static str,
    pub kind: Kind,
    /// Whether the dry run runs it on a library copy.
    pub dry_run: bool,
    pub run: fn(&Ctx) -> Outcome,
}

/// A check of a file that walks: why a write of its format refuses it, or None when none does.
pub type Refuses = fn(&Path) -> Option<String>;

/// What a scenario is given about its file. It may write only under `out`.
pub struct Ctx<'a> {
    pub path: &'a Path,
    pub folder: &'a str,
    pub walker: Option<&'a dyn Walk>,
    /// The refusal check of the file's format, when it registered one.
    pub refuses: Option<Refuses>,
    pub out: &'a Path,
    pub golden: &'a Golden,
}

impl Ctx<'_> {
    /// The file's name, which names its golden list and its outputs.
    pub fn name(&self) -> String {
        self.path
            .file_name()
            .map(|n| n.to_string_lossy().into_owned())
            .unwrap_or_default()
    }

    /// A path under `out` for an output of this file; `suffix` is one file-name part.
    pub fn out_path(&self, suffix: &str) -> PathBuf {
        self.out.join(format!("{}.{suffix}", self.name()))
    }
}

/// The walkers and scenarios a run holds.
pub struct Registry {
    walkers: Vec<(Format, Box<dyn Walk>)>,
    refusals: Vec<(Format, Refuses)>,
    scenarios: Vec<Scenario>,
}

impl Registry {
    /// The format-free scenarios and no walker: each format phase adds its own.
    pub fn new() -> Self {
        Registry {
            walkers: Vec::new(),
            refusals: Vec::new(),
            scenarios: vec![
                scenario("walk", Kind::Format, true, walk),
                scenario("no-op write", Kind::Format, true, no_op),
                scenario("fuzz", Kind::Format, false, fuzz),
                scenario("refused", Kind::Refuse, false, refused),
            ],
        }
    }

    pub fn with_walker(mut self, format: Format, walker: Box<dyn Walk>) -> Self {
        self.walkers.push((format, walker));
        self
    }

    pub fn with_refusal(mut self, format: Format, refuses: Refuses) -> Self {
        self.refusals.push((format, refuses));
        self
    }

    pub fn with_scenario(mut self, scenario: Scenario) -> Self {
        self.scenarios.push(scenario);
        self
    }

    pub fn walker(&self, format: Format) -> Option<&dyn Walk> {
        self.walkers
            .iter()
            .find(|(f, _)| *f == format)
            .map(|(_, w)| w.as_ref())
    }
}

fn scenario(name: &'static str, kind: Kind, dry_run: bool, run: fn(&Ctx) -> Outcome) -> Scenario {
    Scenario {
        name,
        kind,
        dry_run,
        run,
    }
}

/// One scenario's result on one file.
pub struct Row {
    pub folder: String,
    pub file: String,
    pub scenario: &'static str,
    pub outcome: Outcome,
}

/// Runs every scenario of `kind` on the file at `path`. The walker is picked by the file's
/// extension. With `dry`, only the scenarios the dry run allows run.
pub fn run_file(
    registry: &Registry,
    kind: Kind,
    folder: &str,
    path: &Path,
    out: &Path,
    golden: &Golden,
    dry: bool,
) -> Vec<Row> {
    let format = Format::from_source(path);
    let walker = format.and_then(|f| registry.walker(f));
    let refuses = registry
        .refusals
        .iter()
        .find(|(f, _)| Some(*f) == format)
        .map(|&(_, refuses)| refuses);
    let ctx = Ctx {
        path,
        folder,
        walker,
        refuses,
        out,
        golden,
    };
    registry
        .scenarios
        .iter()
        .filter(|s| s.kind == kind && (!dry || s.dry_run))
        .map(|s| Row {
            folder: folder.to_string(),
            file: ctx.name(),
            scenario: s.name,
            outcome: (s.run)(&ctx),
        })
        .collect()
}

// Runs `work` under a pacer that never yields or cancels.
fn paced<T>(work: impl FnOnce(&mut Pace) -> T) -> T {
    let flag = AtomicBool::new(false);
    let never = || false;
    let mut pace = Pace::new(&flag, &never);
    work(&mut pace)
}

fn walk_file(walker: &dyn Walk, path: &Path) -> Result<Layout, WalkError> {
    let mut file = File::open(path)?;
    paced(|pace| walker.walk(&mut file, pace))
}

fn no_walker() -> Outcome {
    Outcome::Skipped("no walker registered for this format".to_string())
}

// The layout parses, every range lies in the file, and it matches the golden list.
fn walk(ctx: &Ctx) -> Outcome {
    let Some(walker) = ctx.walker else {
        return no_walker();
    };
    match walk_file(walker, ctx.path) {
        Ok(layout) => match outside(&layout) {
            Some(range) => Outcome::Failed(format!("range {range:?} lies outside the file")),
            None => ctx.golden.check(ctx.folder, &ctx.name(), &layout),
        },
        Err(e) => Outcome::Failed(format!("does not walk: {e:?}")),
    }
}

fn outside(layout: &Layout) -> Option<std::ops::Range<u64>> {
    let ranges = layout
        .units
        .iter()
        .map(|u| &u.range)
        .chain(&layout.payload)
        .chain(&layout.slack)
        .chain(layout.derived.iter().map(|d| &d.range));
    ranges
        .into_iter()
        .find(|r| r.start > r.end || r.end > layout.len)
        .cloned()
}

// An empty plan, every byte copied, gives a byte-identical file.
fn no_op(ctx: &Ctx) -> Outcome {
    let Some(walker) = ctx.walker else {
        return no_walker();
    };
    let layout = match walk_file(walker, ctx.path) {
        Ok(layout) => layout,
        Err(e) => return Outcome::Failed(format!("does not walk: {e:?}")),
    };
    let plan = WritePlan {
        pieces: vec![Piece::Copy(0..layout.len)],
        edits: Vec::new(),
        derived: Vec::new(),
        expect: Expect::Tags,
    };
    let temp = ctx.out_path("noop");
    let _ = fs::remove_file(&temp);
    if let Err(e) = paced(|pace| emit(ctx.path, &layout, &plan, &temp, pace)) {
        return Outcome::Failed(format!("emit: {e}"));
    }
    let same = match (hash_file(ctx.path), hash_file(&temp)) {
        (Ok(a), Ok(b)) => a == b,
        (Err(e), _) | (_, Err(e)) => return Outcome::Failed(e.to_string()),
    };
    let _ = fs::remove_file(&temp);
    match same {
        true => Outcome::Passed,
        false => Outcome::Failed("the copy is not byte-identical".to_string()),
    }
}

fn hash_file(path: &Path) -> std::io::Result<blake3::Hash> {
    let mut hasher = blake3::Hasher::new();
    std::io::copy(&mut File::open(path)?, &mut hasher)?;
    Ok(hasher.finalize())
}

// The walker answers a mutated head of the file with a layout or `Unparsed`, never a panic.
fn fuzz(ctx: &Ctx) -> Outcome {
    let Some(walker) = ctx.walker else {
        return no_walker();
    };
    let mut head = Vec::new();
    let read = File::open(ctx.path).and_then(|f| f.take(FUZZ_WINDOW).read_to_end(&mut head));
    if let Err(e) = read {
        return Outcome::Failed(e.to_string());
    }
    let scratch = ctx.out_path("fuzz");
    let result = fuzz_walker(walker, &head, SEED, MUTATIONS, &scratch);
    let _ = fs::remove_file(&scratch);
    match result {
        Ok(_) => Outcome::Passed,
        Err(e) => Outcome::Failed(e),
    }
}

// A file in `refuse/` must not walk, or must be refused by a write of its format.
fn refused(ctx: &Ctx) -> Outcome {
    let Some(walker) = ctx.walker else {
        return no_walker();
    };
    match walk_file(walker, ctx.path) {
        Err(WalkError::Unparsed(_)) => Outcome::Passed,
        Ok(_) => match ctx.refuses.and_then(|refuses| refuses(ctx.path)) {
            Some(_) => Outcome::Passed,
            None => Outcome::Failed("walked, but the file must be refused".to_string()),
        },
        Err(other) => Outcome::Failed(format!("walk failed with {other:?}")),
    }
}
