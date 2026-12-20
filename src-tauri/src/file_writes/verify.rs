/*
 * The check every write into a music file passes before its temp replaces the source. The plan is
 * checked against the source walk before any byte is written. Once the temp is written and synced,
 * it is walked fresh by the format's walker, with no state from the source walk, and compared unit
 * by unit; its payload is hashed against what the copies carried; the scan's own tag reader must
 * read every field the edit does not name as before; a trim must decode to the planned sample
 * count; and the source must still be the file the journal recorded. The format-specific halves
 * are the walker and its consistency pass; everything here is format-free.
 */

// -- Module Declarations --
pub mod classes;
mod decode;
mod payload;
mod plan;
pub mod read_back;
mod units;

// -- Library Imports --
use std::fmt;
use std::fs::File;
use std::io;
use std::path::Path;

// -- Local Imports --
use super::container::emit::Emitted;
use super::container::pace::{Pace, Paused};
use super::container::{Expect, Layout, UnitKey, WritePlan};
use crate::scan::file_stats_checked;

pub use classes::{Class, Classes};
pub use plan::check_plan;
pub use read_back::ReadBack;

/// A format's reader of one file into its layout.
pub trait Walk {
    /// Walks `file` from its start, hashing each unit through `pace`. Every derived field is checked
    /// against the structure it describes, and every size is capped at the file length: a shape
    /// outside the format's grammar, or a field that disagrees, is `Unparsed`, never a guess.
    fn walk(&self, file: &mut File, pace: &mut Pace) -> Result<Layout, WalkError>;
}

/// Why a walk gave no layout.
#[derive(Debug)]
pub enum WalkError {
    Unparsed(String),
    Paused(Paused),
    Io(io::Error),
}

impl From<io::Error> for WalkError {
    fn from(e: io::Error) -> Self {
        WalkError::Io(e)
    }
}

impl From<Paused> for WalkError {
    fn from(why: Paused) -> Self {
        WalkError::Paused(why)
    }
}

/// A difference that refuses the file, with what differs.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct Mismatch {
    pub class: Class,
    pub detail: String,
}

/// Why a temp may not replace its source.
#[derive(Debug)]
pub enum Refusal {
    /// The temp differs from the plan in a class that does not pass.
    Mismatch(Mismatch),
    /// The source's size or mtime moved since the journal recorded them, or the source is gone.
    Changed,
    /// The pacer stopped the check between chunks.
    Paused(Paused),
    Io(io::Error),
}

impl fmt::Display for Refusal {
    fn fmt(&self, f: &mut fmt::Formatter<'_>) -> fmt::Result {
        match self {
            Refusal::Mismatch(m) => write!(f, "{}: {}", m.class, m.detail),
            Refusal::Changed => f.write_str("the source changed"),
            Refusal::Paused(Paused::Yielded) => f.write_str("yielded"),
            Refusal::Paused(Paused::Cancelled) => f.write_str("cancelled"),
            Refusal::Io(e) => e.fmt(f),
        }
    }
}

impl From<io::Error> for Refusal {
    fn from(e: io::Error) -> Self {
        Refusal::Io(e)
    }
}

impl From<Paused> for Refusal {
    fn from(why: Paused) -> Self {
        Refusal::Paused(why)
    }
}

impl From<WalkError> for Refusal {
    fn from(e: WalkError) -> Self {
        match e {
            WalkError::Unparsed(detail) => mismatch(Class::Unparsed, detail),
            WalkError::Paused(why) => Refusal::Paused(why),
            WalkError::Io(e) => Refusal::Io(e),
        }
    }
}

/// The source of a write as walked and journaled before it.
pub struct Source<'a> {
    pub path: &'a Path,
    pub layout: &'a Layout,
    /// The size and mtime the journal recorded before the write.
    pub pre_size: i64,
    pub pre_mtime: i64,
}

/// A temp that may replace its source.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct Verified {
    pub file_blake3: blake3::Hash,
    pub size: u64,
    pub classes: Classes,
}

/// Checks the synced `temp` that `plan` was emitted into against its source, in order: the plan,
/// a fresh walk, the units, the payload, the scan's read-back, a trim's decode, then the source's
/// stats. The first failing check refuses the file.
pub fn verify(
    source: &Source,
    plan: &WritePlan,
    emitted: &Emitted,
    temp: &Path,
    expect: &ReadBack,
    walker: &dyn Walk,
    pace: &mut Pace,
) -> Result<Verified, Refusal> {
    check_plan(source.layout, plan)?;
    let mut file = File::open(temp)?;
    let size = file.metadata()?.len();
    if size != plan.output_len() || size != emitted.len {
        let want = plan.output_len();
        return Err(mismatch(
            Class::Loss,
            format!("temp is {size} bytes, plan writes {want}"),
        ));
    }
    let layout = walker.walk(&mut file, pace)?;
    units::within(&layout, size)?;
    let classes = Classes {
        edited: units::compare(&source.layout.units, &layout.units, &plan.edits)?,
        derived: units::derived(&plan.derived, &layout.derived)?,
        slack: units::slack(&source.layout.slack, &layout.slack),
    };
    let file_blake3 = payload::check(&mut file, &layout, emitted, pace)?;
    // A trim moves its chunks on purpose; its decode is the proof that they still play.
    if plan.expect == Expect::Tags {
        payload::chunks(source.path, source.layout, &mut file, &layout, pace)?;
    }
    drop(file);
    pace.check()?;
    read_back::check(temp, expect)?;
    if let Expect::Trim { samples, md5 } = plan.expect {
        decode::check(temp, samples, md5, pace)?;
    }
    restat(source)?;
    Ok(Verified {
        file_blake3,
        size,
        classes,
    })
}

// Refuses `changed` when the source no longer has the size and mtime the journal recorded.
fn restat(source: &Source) -> Result<(), Refusal> {
    match file_stats_checked(source.path) {
        Ok(stat) if stat == (source.pre_size, source.pre_mtime) => Ok(()),
        Ok(_) => Err(Refusal::Changed),
        Err(e) if e.kind() == io::ErrorKind::NotFound => Err(Refusal::Changed),
        Err(e) => Err(Refusal::Io(e)),
    }
}

fn mismatch(class: Class, detail: String) -> Refusal {
    Refusal::Mismatch(Mismatch { class, detail })
}

// A unit key as a log names it: path, id and occurrence.
fn key_name(key: &UnitKey) -> String {
    let id = String::from_utf8_lossy(&key.id);
    format!("{}/{id}#{}", key.path, key.occurrence)
}

#[cfg(test)]
pub(crate) mod tests;
