/*
 * The streaming executor: the one code path that writes a temp beside a music file. It writes a
 * plan's pieces in order, copying source ranges through a single block buffer, so memory stays at
 * one block whatever the file's size. While it copies it hashes the source payload bytes that land
 * in the output, and any new payload bytes a trim writes, which the verifier compares against the
 * temp's payload. Every block goes through the pacer, so a yield or cancel stops the write at a
 * chunk boundary. A stopped write leaves its partial temp behind: the journal row names it, and
 * settling the row deletes it.
 */

// -- Library Imports --
use std::fmt;
use std::fs::{File, OpenOptions};
use std::io::{self, Read, Seek, Write};
use std::ops::Range;
use std::path::Path;

// -- Local Imports --
use super::hash::{hash_within, read_blocks};
use super::pace::{Pace, Paused};
use super::{Layout, Piece, PlanError, WritePlan};

/// The bytes moved per read and write. Smaller than a pacer chunk, so a slow volume still reaches
/// a check in time.
pub const BLOCK_BYTES: usize = 1 << 20;

/// A temp written in full.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct Emitted {
    pub len: u64,
    /// The hash of the source payload bytes the copies carried and the new payload bytes, in output
    /// order.
    pub payload_blake3: blake3::Hash,
}

/// Why a temp was not written in full.
#[derive(Debug)]
pub enum EmitError {
    /// The plan does not fit its source; no temp was created.
    Plan(PlanError),
    /// The pacer stopped the write between chunks.
    Paused(Paused),
    Io(io::Error),
}

impl fmt::Display for EmitError {
    fn fmt(&self, f: &mut fmt::Formatter<'_>) -> fmt::Result {
        match self {
            EmitError::Plan(e) => write!(f, "bad plan: {e}"),
            EmitError::Paused(Paused::Yielded) => f.write_str("yielded"),
            EmitError::Paused(Paused::Cancelled) => f.write_str("cancelled"),
            EmitError::Io(e) => e.fmt(f),
        }
    }
}

impl From<io::Error> for EmitError {
    fn from(e: io::Error) -> Self {
        EmitError::Io(e)
    }
}

impl From<Paused> for EmitError {
    fn from(why: Paused) -> Self {
        EmitError::Paused(why)
    }
}

/// Writes `plan` from `source` into a new file at `temp`, which must not exist. The plan's copies
/// and the pacer are checked before the temp is created. The temp is not synced here.
pub fn emit(
    source: &Path,
    layout: &Layout,
    plan: &WritePlan,
    temp: &Path,
    pace: &mut Pace,
) -> Result<Emitted, EmitError> {
    let mut reader = File::open(source)?;
    let len = reader.metadata()?.len();
    plan.check_copies(len).map_err(EmitError::Plan)?;
    pace.check()?;
    let mut out = OpenOptions::new().write(true).create_new(true).open(temp)?;
    let emitted = stream(&mut reader, &layout.payload, plan, &mut out, pace)?;
    out.flush()?;
    pace.finish();
    Ok(emitted)
}

/// Streams the pieces of a plan whose copies were checked against `reader` into `out`.
pub(super) fn stream<R: Read + Seek, W: Write>(
    reader: &mut R,
    payload: &[Range<u64>],
    plan: &WritePlan,
    out: &mut W,
    pace: &mut Pace,
) -> Result<Emitted, EmitError> {
    let mut buf = vec![0u8; BLOCK_BYTES];
    let mut hasher = blake3::Hasher::new();
    let mut len = 0u64;
    for piece in &plan.pieces {
        match piece {
            Piece::Copy(range) => {
                read_blocks(reader, range.clone(), &mut buf, pace, |at, block| {
                    hash_within(&mut hasher, payload, at, block);
                    out.write_all(block).map_err(EmitError::Io)
                })?;
            }
            Piece::Payload(bytes) => {
                hasher.update(bytes);
                out.write_all(bytes)?;
                pace.advance(bytes.len() as u64)?;
            }
            Piece::Bytes(bytes) => {
                for block in bytes.chunks(BLOCK_BYTES) {
                    out.write_all(block)?;
                    pace.advance(block.len() as u64)?;
                }
            }
        }
        len += piece.output_len();
    }
    Ok(Emitted {
        len,
        payload_blake3: hasher.finalize(),
    })
}
