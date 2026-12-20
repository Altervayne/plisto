/*
 * The payload check: one paced pass over the whole temp hashes the file and, within it, the payload
 * ranges the fresh walk found. The payload hash must equal the hash of the source payload bytes the
 * copies carried, which is the whole source payload on a tag write and the kept ranges on a trim.
 * On a tag write, each chunk offset must also point at the bytes it pointed at in the source: the
 * media can be intact while a wrong offset fixup makes it play as noise.
 */

// -- Library Imports --
use std::fs::File;
use std::io::{Read, Seek, SeekFrom};
use std::path::Path;

// -- Local Imports --
use super::{mismatch, Class, Refusal};
use crate::file_writes::container::emit::{Emitted, BLOCK_BYTES};
use crate::file_writes::container::hash::{hash_within, read_blocks};
use crate::file_writes::container::pace::Pace;
use crate::file_writes::container::Layout;

/// How many bytes from each chunk offset are compared, cut at the end of the payload range.
const CHUNK_PROBE: u64 = 64;

/// Checks the temp's payload and returns the whole file's blake3.
pub(super) fn check(
    file: &mut File,
    layout: &Layout,
    emitted: &Emitted,
    pace: &mut Pace,
) -> Result<blake3::Hash, Refusal> {
    let mut buf = vec![0u8; (layout.len.clamp(1, BLOCK_BYTES as u64)) as usize];
    let mut whole = blake3::Hasher::new();
    let mut payload = blake3::Hasher::new();
    read_blocks(
        file,
        0..layout.len,
        &mut buf,
        pace,
        |at, block| -> Result<(), Refusal> {
            whole.update(block);
            hash_within(&mut payload, &layout.payload, at, block);
            Ok(())
        },
    )?;
    if payload.finalize() != emitted.payload_blake3 {
        let detail = "the payload is not the source's".to_string();
        return Err(mismatch(Class::PayloadChange, detail));
    }
    Ok(whole.finalize())
}

/// Checks that the i-th chunk offset of the temp holds the bytes the i-th of the source held.
pub(super) fn chunks(
    source: &Path,
    before: &Layout,
    temp: &mut File,
    after: &Layout,
    pace: &mut Pace,
) -> Result<(), Refusal> {
    let (n, m) = (before.chunk_offsets.len(), after.chunk_offsets.len());
    if n != m {
        let detail = format!("{m} chunk offsets, the source has {n}");
        return Err(mismatch(Class::PayloadChange, detail));
    }
    if n == 0 {
        return Ok(());
    }
    let mut source = File::open(source)?;
    let pairs = before.chunk_offsets.iter().zip(&after.chunk_offsets);
    for (i, (&was, &now)) in pairs.enumerate() {
        if probe(&mut source, before, was)? != probe(temp, after, now)? {
            let detail = format!("chunk {i} at {now} does not hold the bytes it held at {was}");
            return Err(mismatch(Class::PayloadChange, detail));
        }
        pace.advance(2 * CHUNK_PROBE)?;
    }
    Ok(())
}

// The bytes at the chunk offset `at`, up to the probe length or the end of its payload range.
fn probe(file: &mut File, layout: &Layout, at: u64) -> Result<Vec<u8>, Refusal> {
    let Some(range) = layout.payload.iter().find(|r| r.contains(&at)) else {
        let detail = format!("chunk offset {at} lies outside the payload");
        return Err(mismatch(Class::PayloadChange, detail));
    };
    let mut bytes = vec![0u8; (range.end.min(at + CHUNK_PROBE) - at) as usize];
    file.seek(SeekFrom::Start(at))?;
    file.read_exact(&mut bytes)?;
    Ok(bytes)
}
