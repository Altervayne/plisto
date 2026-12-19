/*
 * Paced reads of file ranges, block by block: the one loop the executor copies through and the
 * walkers and verifier hash through. Every block goes through the pacer, so a long read stops at a
 * chunk boundary on a yield or cancel, and memory stays at one block whatever the range's size.
 */

// -- Library Imports --
use std::io::{self, Read, Seek, SeekFrom};
use std::ops::Range;

// -- Local Imports --
use super::emit::BLOCK_BYTES;
use super::pace::{Pace, Paused};

/// Reads `range` of `reader` into `buf` a block at a time, handing each block and the offset it
/// starts at to `each`, then counting it on `pace`. `buf` sets the block size and must not be empty.
pub fn read_blocks<R, E>(
    reader: &mut R,
    range: Range<u64>,
    buf: &mut [u8],
    pace: &mut Pace,
    mut each: impl FnMut(u64, &[u8]) -> Result<(), E>,
) -> Result<(), E>
where
    R: Read + Seek,
    E: From<io::Error> + From<Paused>,
{
    reader.seek(SeekFrom::Start(range.start))?;
    let mut at = range.start;
    while at < range.end {
        let n = (range.end - at).min(buf.len() as u64) as usize;
        let block = &mut buf[..n];
        reader.read_exact(block)?;
        each(at, block)?;
        at += n as u64;
        pace.advance(n as u64)?;
    }
    Ok(())
}

/// The blake3 of `range` of `reader`, read through `pace` with a buffer of at most one block.
pub fn hash_range<R, E>(
    reader: &mut R,
    range: Range<u64>,
    pace: &mut Pace,
) -> Result<blake3::Hash, E>
where
    R: Read + Seek,
    E: From<io::Error> + From<Paused>,
{
    let len = range.end.saturating_sub(range.start);
    let mut buf = vec![0u8; len.clamp(1, BLOCK_BYTES as u64) as usize];
    let mut hasher = blake3::Hasher::new();
    read_blocks(reader, range, &mut buf, pace, |_, block| -> Result<(), E> {
        hasher.update(block);
        Ok(())
    })?;
    Ok(hasher.finalize())
}

/// Whether every byte of `range` of `reader` is zero, read through `pace` a block at a time.
pub fn all_zero<R, E>(reader: &mut R, range: Range<u64>, pace: &mut Pace) -> Result<bool, E>
where
    R: Read + Seek,
    E: From<io::Error> + From<Paused>,
{
    let len = range.end.saturating_sub(range.start);
    let mut buf = vec![0u8; len.clamp(1, BLOCK_BYTES as u64) as usize];
    let mut zero = true;
    read_blocks(reader, range, &mut buf, pace, |_, block| -> Result<(), E> {
        zero &= block.iter().all(|&b| b == 0);
        Ok(())
    })?;
    Ok(zero)
}

/// Feeds the part of `block`, read from offset `at`, that falls inside the sorted `ranges`.
pub fn hash_within(hasher: &mut blake3::Hasher, ranges: &[Range<u64>], at: u64, block: &[u8]) {
    let end = at + block.len() as u64;
    for range in ranges {
        let (start, stop) = (range.start.max(at), range.end.min(end));
        if start < stop {
            hasher.update(&block[(start - at) as usize..(stop - at) as usize]);
        }
    }
}
