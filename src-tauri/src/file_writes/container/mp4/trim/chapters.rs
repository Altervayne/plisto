/*
 * Nero chapters: the `chpl` box under `moov/udta`, a list of chapter starts in units of 100 ns
 * from the start of the presented audio, each with a title. A trim moves every start back by its
 * head cut, written in place, so the box keeps its length. The chapter the head cut falls in now
 * starts at 0; a chapter left wholly in the removed part, at either end, refuses the trim.
 */

// -- Library Imports --
use std::io::{Read, Seek};

// -- Local Imports --
use super::super::{read_at, Node};
use super::stbl::layout;
use crate::file_writes::container::riff::trim::TrimError;

/// The units of a chapter start per second.
const UNITS: u64 = 10_000_000;

/// The longest `chpl` box read: 255 chapters with the longest titles fit well inside.
const MAX_BOX: u64 = 1 << 17;

/// A `chpl` box, read whole.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct Chapters {
    /// Where the box starts in the source.
    pub at: u64,
    bytes: Vec<u8>,
    /// Where each chapter's start lies in `bytes`.
    starts: Vec<usize>,
}

/// Reads the `chpl` box `chpl`: version and flags, 4 more bytes from version 1, a chapter count,
/// then each chapter's start and its length-prefixed title, which must fill the box exactly.
pub fn read<R: Read + Seek>(reader: &mut R, chpl: &Node) -> Result<Chapters, TrimError> {
    if chpl.len() > MAX_BOX {
        return Err(layout("Nero chapters too large"));
    }
    let mut bytes = vec![0u8; chpl.len() as usize];
    read_at(reader, chpl.range.start, &mut bytes)?;
    let short = || layout("short Nero chapters");
    let mut at = chpl.header as usize;
    at += match bytes.get(at) {
        Some(0) => 4,
        Some(1) => 8,
        Some(_) => return Err(layout("a chpl version the writer does not read")),
        None => return Err(short()),
    };
    let count = *bytes.get(at).ok_or_else(short)?;
    at += 1;
    let mut starts = Vec::with_capacity(count as usize);
    for _ in 0..count {
        let title = *bytes.get(at + 8).ok_or_else(short)? as usize;
        starts.push(at);
        at += 9 + title;
    }
    match at.cmp(&bytes.len()) {
        std::cmp::Ordering::Equal => Ok(Chapters {
            at: chpl.range.start,
            bytes,
            starts,
        }),
        std::cmp::Ordering::Less => Err(layout("bytes after the Nero chapters")),
        std::cmp::Ordering::Greater => Err(short()),
    }
}

impl Chapters {
    /// The box with every start moved back by a head cut of `shift` samples at `rate`, for audio
    /// that keeps `kept` samples, and how many chapters moved.
    pub fn moved(&self, shift: u64, kept: u64, rate: u32) -> Result<(Vec<u8>, u32), TrimError> {
        let units = |samples: u64| {
            let rate = u128::from(rate);
            ((u128::from(samples) * u128::from(UNITS) + rate / 2) / rate) as u64
        };
        let (head, end) = (units(shift), units(shift) + units(kept));
        let start_of =
            |at: usize| u64::from_be_bytes(self.bytes[at..at + 8].try_into().expect("eight bytes"));
        let starts: Vec<u64> = self.starts.iter().map(|&at| start_of(at)).collect();
        // Only one chapter may start before the head cut, the one it falls in, and none when
        // another starts right at the cut: any other is wholly removed. So is one after the end.
        let before: Vec<u64> = starts.iter().copied().filter(|&s| s < head).collect();
        let lost = match before.as_slice() {
            [only] if starts.contains(&head) => Some(*only),
            [_, _, ..] => before.iter().copied().min(),
            _ => None,
        };
        if let Some(start) = lost.or_else(|| starts.iter().copied().find(|&s| s > end)) {
            let ms = start / (UNITS / 1000);
            return Err(TrimError::PointInCut(format!("a chapter at {ms} ms")));
        }
        let mut out = self.bytes.clone();
        let mut moved = 0;
        for (&at, &start) in self.starts.iter().zip(&starts) {
            let new = start.saturating_sub(head);
            moved += u32::from(new != start);
            out[at..at + 8].copy_from_slice(&new.to_be_bytes());
        }
        Ok((out, moved))
    }
}
