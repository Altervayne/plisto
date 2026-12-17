/*
 * The payload check: one paced pass over the whole temp hashes the file and, within it, the payload
 * ranges the fresh walk found. The payload hash must equal the hash of the source payload bytes the
 * copies carried, which is the whole source payload on a tag write and the kept ranges on a trim.
 */

// -- Library Imports --
use std::fs::File;

// -- Local Imports --
use super::{mismatch, Class, Refusal};
use crate::file_writes::container::emit::{Emitted, BLOCK_BYTES};
use crate::file_writes::container::hash::{hash_within, read_blocks};
use crate::file_writes::container::pace::Pace;
use crate::file_writes::container::Layout;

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
