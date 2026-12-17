/*
 * The golden structure lists of the corpus: for each file, its layout as text lines, one per unit,
 * payload, slack and derived range with the unit hashes. Bless mode writes a list once; later runs
 * compare against it, so a walker that starts reading a file differently fails.
 */

// -- Library Imports --
use std::fs;
use std::path::PathBuf;

// -- Local Imports --
use super::scenarios::Outcome;
use crate::file_writes::container::Layout;

/// Where the lists live and whether a missing one is written.
pub struct Golden {
    dir: Option<PathBuf>,
    bless: bool,
}

impl Golden {
    /// No lists: every check passes on the layout alone.
    pub fn none() -> Self {
        Golden {
            dir: None,
            bless: false,
        }
    }

    /// Lists under `dir`; with `bless`, a missing list is written from the layout.
    pub fn at(dir: PathBuf, bless: bool) -> Self {
        Golden {
            dir: Some(dir),
            bless,
        }
    }

    /// Compares `layout` with the list of `file` in `folder`.
    pub fn check(&self, folder: &str, file: &str, layout: &Layout) -> Outcome {
        let Some(dir) = &self.dir else {
            return Outcome::Passed;
        };
        let path = dir.join(folder).join(format!("{file}.txt"));
        let now = lines(layout);
        match fs::read_to_string(&path) {
            Ok(text) => compare(&text, &now),
            Err(_) if self.bless => match write(&path, &now) {
                Ok(()) => Outcome::Passed,
                Err(e) => Outcome::Failed(format!("cannot write {}: {e}", path.display())),
            },
            Err(_) => {
                Outcome::Skipped("no golden list yet; run with PLISTO_WRITE_CORPUS_BLESS=1".into())
            }
        }
    }
}

fn write(path: &std::path::Path, now: &[String]) -> std::io::Result<()> {
    if let Some(parent) = path.parent() {
        fs::create_dir_all(parent)?;
    }
    fs::write(path, now.join("\n") + "\n")
}

fn compare(text: &str, now: &[String]) -> Outcome {
    let before: Vec<&str> = text.lines().collect();
    for (i, line) in now.iter().enumerate() {
        match before.get(i) {
            Some(old) if old == line => {}
            Some(old) => {
                return Outcome::Failed(format!("line {}: golden {old:?}, now {line:?}", i + 1))
            }
            None => {
                return Outcome::Failed(format!("line {}: not in the golden list: {line:?}", i + 1))
            }
        }
    }
    match before.get(now.len()) {
        Some(old) => Outcome::Failed(format!("line {}: golden {old:?} is gone", now.len() + 1)),
        None => Outcome::Passed,
    }
}

/// The layout as text lines. Ids are hex, so any byte survives.
pub fn lines(layout: &Layout) -> Vec<String> {
    let mut out = vec![format!("len {}", layout.len)];
    for unit in &layout.units {
        let id: String = unit.key.id.iter().map(|b| format!("{b:02x}")).collect();
        out.push(format!(
            "unit {}|{id}|{} {}..{} {}",
            unit.key.path,
            unit.key.occurrence,
            unit.range.start,
            unit.range.end,
            unit.blake3.to_hex()
        ));
    }
    for range in &layout.payload {
        out.push(format!("payload {}..{}", range.start, range.end));
    }
    for range in &layout.slack {
        out.push(format!("slack {}..{}", range.start, range.end));
    }
    for d in &layout.derived {
        out.push(format!(
            "derived {} {}..{}",
            d.field, d.range.start, d.range.end
        ));
    }
    out
}
