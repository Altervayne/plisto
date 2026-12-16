/*
 * The pacer a long file write or verify reads and writes through. It is told every block it moves
 * and, once per chunk (4 MiB or 250 ms, whichever comes first), checks whether a user command asked
 * the write to yield the lock or the user cancelled it, and reports throttled progress. The work
 * stops only at a chunk boundary, so a stop never lands in the middle of a block. The clock is
 * injectable, so the chunk rule is testable without real time.
 */

// -- Library Imports --
use std::sync::atomic::{AtomicBool, Ordering};
use std::time::Instant;

// -- Local Imports --
use crate::scan::progress::ProgressThrottle;

/// The bytes moved between two checks.
pub const CHUNK_BYTES: u64 = 4 << 20;

/// The time between two checks, in milliseconds, for a volume too slow to move a chunk in it.
pub const CHUNK_MS: u64 = 250;

/// Why paced work stopped at a chunk boundary.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum Paused {
    /// A user command waits for the lock; the file restarts from scratch once it is taken again.
    Yielded,
    Cancelled,
}

struct Progress<'a> {
    throttle: ProgressThrottle,
    report: Box<dyn FnMut(u64) + 'a>,
}

/// Paces one file's work. `done` counts every byte it was told of, across the write and the verify.
pub struct Pace<'a> {
    yield_flag: &'a AtomicBool,
    cancelled: &'a dyn Fn() -> bool,
    clock: Box<dyn Fn() -> u64 + 'a>,
    progress: Option<Progress<'a>>,
    since_check: u64,
    last_check_ms: u64,
    done: u64,
}

impl<'a> Pace<'a> {
    /// A pacer on the lock's yield flag and the run's cancel check, timed by a monotonic clock.
    pub fn new(yield_flag: &'a AtomicBool, cancelled: &'a dyn Fn() -> bool) -> Self {
        let start = Instant::now();
        let clock = move || start.elapsed().as_millis() as u64;
        Pace {
            yield_flag,
            cancelled,
            clock: Box::new(clock),
            progress: None,
            since_check: 0,
            last_check_ms: 0,
            done: 0,
        }
    }

    /// Replaces the clock with one returning milliseconds from any fixed origin.
    pub fn with_clock(mut self, clock: impl Fn() -> u64 + 'a) -> Self {
        self.last_check_ms = clock();
        self.clock = Box::new(clock);
        self
    }

    /// Reports the bytes done at most once per `interval_ms`, at chunk boundaries, and once more
    /// from `finish`.
    pub fn with_progress(mut self, interval_ms: u64, report: impl FnMut(u64) + 'a) -> Self {
        self.progress = Some(Progress {
            throttle: ProgressThrottle::new(interval_ms),
            report: Box::new(report),
        });
        self
    }

    /// The bytes counted so far.
    pub fn done(&self) -> u64 {
        self.done
    }

    /// Checks the cancel and yield flags now. Cancel wins when both are up.
    pub fn check(&self) -> Result<(), Paused> {
        if (self.cancelled)() {
            return Err(Paused::Cancelled);
        }
        if self.yield_flag.load(Ordering::SeqCst) {
            return Err(Paused::Yielded);
        }
        Ok(())
    }

    /// Counts `bytes` just moved, and checks the flags when they close a chunk.
    pub fn advance(&mut self, bytes: u64) -> Result<(), Paused> {
        self.done += bytes;
        self.since_check += bytes;
        let now = (self.clock)();
        if self.since_check < CHUNK_BYTES && now.saturating_sub(self.last_check_ms) < CHUNK_MS {
            return Ok(());
        }
        self.since_check = 0;
        self.last_check_ms = now;
        if let Some(progress) = &mut self.progress {
            if progress.throttle.should_emit(now, false) {
                (progress.report)(self.done);
            }
        }
        self.check()
    }

    /// Sends the last progress report.
    pub fn finish(&mut self) {
        let now = (self.clock)();
        if let Some(progress) = &mut self.progress {
            if progress.throttle.should_emit(now, true) {
                (progress.report)(self.done);
            }
        }
    }
}
