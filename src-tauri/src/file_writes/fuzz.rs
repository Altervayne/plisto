/*
 * The seeded mutator the walkers are fuzzed with. A fixed seed and a fixed count make a run
 * deterministic, so a failing mutation reproduces. A walker must answer every mutated file with a
 * layout that stays inside the file or with `Unparsed`, and never panic.
 */

// -- Library Imports --
use std::fs::{self, File};
use std::panic::{catch_unwind, AssertUnwindSafe};
use std::path::Path;
use std::sync::atomic::AtomicBool;

// -- Local Imports --
use super::container::pace::Pace;
use super::container::Layout;
use super::verify::{Walk, WalkError};

/// Mutations tried per file.
pub const MUTATIONS: usize = 200;

/// The seed a file's mutations start from.
pub const SEED: u64 = 0x5EED_2010;

/// A xorshift generator: the same seed gives the same sequence on every run.
pub struct Rng(u64);

impl Rng {
    pub fn new(seed: u64) -> Self {
        Rng(seed.wrapping_mul(0x9E37_79B9_7F4A_7C15) | 1)
    }

    pub fn next(&mut self) -> u64 {
        let mut x = self.0;
        x ^= x << 13;
        x ^= x >> 7;
        x ^= x << 17;
        self.0 = x;
        x
    }

    /// A value in `0..n`; 0 when `n` is 0.
    pub fn below(&mut self, n: usize) -> usize {
        match n {
            0 => 0,
            n => (self.next() % n as u64) as usize,
        }
    }
}

/// One mutated copy of `bytes`: a truncation, header bytes, a size field, a stray byte or a zeroed run.
pub fn mutate(bytes: &[u8], rng: &mut Rng) -> Vec<u8> {
    let mut out = bytes.to_vec();
    let len = out.len();
    if len == 0 {
        return out;
    }
    match rng.below(5) {
        0 => out.truncate(rng.below(len)),
        1 => {
            for _ in 0..=rng.below(4) {
                let at = rng.below(len.min(64));
                out[at] = rng.next() as u8;
            }
        }
        2 if len >= 4 => {
            let at = rng.below(len - 3);
            let value = match rng.below(4) {
                0 => 0,
                1 => u32::MAX,
                2 => len as u32 + 1,
                _ => rng.next() as u32,
            };
            let field = match rng.below(2) {
                0 => value.to_le_bytes(),
                _ => value.to_be_bytes(),
            };
            out[at..at + 4].copy_from_slice(&field);
        }
        3 => {
            let at = rng.below(len);
            out[at] = rng.next() as u8;
        }
        _ => {
            let at = rng.below(len);
            let end = (at + 1 + rng.below(16)).min(len);
            out[at..end].fill(0);
        }
    }
    out
}

/// What a fuzz pass saw.
#[derive(Debug, Default, PartialEq, Eq)]
pub struct Stats {
    pub parsed: usize,
    pub refused: usize,
}

/// Walks `count` mutations of `bytes`, written one at a time to `scratch`. Fails on a panic, on an
/// error other than `Unparsed`, and on a layout that reaches outside its file.
pub fn fuzz_walker(
    walker: &dyn Walk,
    bytes: &[u8],
    seed: u64,
    count: usize,
    scratch: &Path,
) -> Result<Stats, String> {
    let mut rng = Rng::new(seed);
    let mut stats = Stats::default();
    for n in 0..count {
        let mutant = mutate(bytes, &mut rng);
        fs::write(scratch, &mutant).map_err(|e| e.to_string())?;
        let walked = catch_unwind(AssertUnwindSafe(|| walk_once(walker, scratch)));
        let fail = |what: String| {
            format!(
                "mutation {n} of seed {seed:#x} ({} bytes): {what}",
                mutant.len()
            )
        };
        match walked {
            Err(_) => return Err(fail("the walker panicked".to_string())),
            Ok(Ok(layout)) => {
                layout_inside(&layout, mutant.len() as u64).map_err(fail)?;
                stats.parsed += 1;
            }
            Ok(Err(WalkError::Unparsed(_))) => stats.refused += 1,
            Ok(Err(other)) => return Err(fail(format!("walk failed with {other:?}"))),
        }
    }
    Ok(stats)
}

fn walk_once(walker: &dyn Walk, path: &Path) -> Result<Layout, WalkError> {
    let flag = AtomicBool::new(false);
    let never = || false;
    let mut pace = Pace::new(&flag, &never);
    let mut file = File::open(path)?;
    walker.walk(&mut file, &mut pace)
}

// Every range of the layout lies inside a file of `len` bytes.
fn layout_inside(layout: &Layout, len: u64) -> Result<(), String> {
    if layout.len != len {
        return Err(format!(
            "layout length {} for a {len} byte file",
            layout.len
        ));
    }
    let ranges = layout
        .units
        .iter()
        .map(|u| &u.range)
        .chain(&layout.payload)
        .chain(&layout.slack)
        .chain(layout.derived.iter().map(|d| &d.range));
    for range in ranges {
        if range.start > range.end || range.end > len {
            return Err(format!("range {range:?} lies outside the file"));
        }
    }
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::file_writes::corpus::TempDir;
    use crate::file_writes::verify::tests::{source_bytes, ToyRiff};

    #[test]
    fn a_seed_gives_the_same_mutations() {
        let source = source_bytes();
        let run = |seed| {
            let mut rng = Rng::new(seed);
            (0..20)
                .map(|_| mutate(&source, &mut rng))
                .collect::<Vec<_>>()
        };
        assert_eq!(run(SEED), run(SEED));
        assert_ne!(run(SEED), run(SEED + 1));
    }

    #[test]
    fn mutating_an_empty_or_tiny_input_never_panics() {
        let mut rng = Rng::new(SEED);
        for len in 0..6 {
            for _ in 0..50 {
                mutate(&vec![7u8; len], &mut rng);
            }
        }
    }

    #[test]
    fn the_toy_walker_survives_the_fixed_budget() {
        let dir = TempDir::new("fuzz_toy");
        let stats = fuzz_walker(
            &ToyRiff,
            &source_bytes(),
            SEED,
            MUTATIONS,
            &dir.path.join("mutant"),
        )
        .unwrap();
        assert_eq!(stats.parsed + stats.refused, MUTATIONS);
        assert!(stats.refused > 0, "{stats:?}");
        assert!(stats.parsed > 0, "{stats:?}");
    }

    struct Panics;

    impl Walk for Panics {
        fn walk(&self, _: &mut File, _: &mut Pace) -> Result<Layout, WalkError> {
            panic!("boom");
        }
    }

    struct Wanders;

    impl Walk for Wanders {
        fn walk(&self, file: &mut File, _: &mut Pace) -> Result<Layout, WalkError> {
            let len = file.metadata()?.len();
            Ok(Layout {
                len,
                units: Vec::new(),
                payload: vec![0..len + 1],
                slack: Vec::new(),
                derived: Vec::new(),
                chunk_offsets: Vec::new(),
            })
        }
    }

    #[test]
    fn a_panic_and_a_range_past_the_file_are_failures() {
        let dir = TempDir::new("fuzz_bad");
        let scratch = dir.path.join("mutant");
        let bytes = source_bytes();
        let panicked = fuzz_walker(&Panics, &bytes, SEED, 3, &scratch).unwrap_err();
        assert!(panicked.contains("panicked"), "{panicked}");
        let wandered = fuzz_walker(&Wanders, &bytes, SEED, 3, &scratch).unwrap_err();
        assert!(wandered.contains("outside the file"), "{wandered}");
    }
}
