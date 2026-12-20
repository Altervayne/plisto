/*
 * The format-free model of a write into a music file. A walker reads a file into a `Layout`: its
 * units, audio payload, slack and derived fields, each a byte range of the source. A writer answers
 * with a `WritePlan`: the output as pieces copied from the source or given as new bytes, plus the
 * edits it claims, so the change can be checked against the source before and after the temp is
 * written. Every range is half-open, in bytes from the start of its file.
 */

// -- Module Declarations --
pub mod emit;
pub mod flac;
pub mod hash;
pub mod id3v2;
pub mod mp3;
pub mod mp4;
pub mod pace;
pub mod riff;
pub mod vorbis;

// -- Library Imports --
use std::fmt;
use std::ops::Range;

/// Names one unit across two walks of a file: its container path, its own id as stored, and its
/// index among the units sharing that path and id.
#[derive(Debug, Clone, PartialEq, Eq, Hash, PartialOrd, Ord)]
pub struct UnitKey {
    /// Where the unit sits, such as "id3v2", "flac/meta" or "riff/LIST:INFO".
    pub path: String,
    /// The id exactly as the file stores it: frame id, Vorbis key, atom fourcc or chunk id.
    pub id: Vec<u8>,
    pub occurrence: u32,
}

/// A tag frame, comment entry, block, atom or chunk, with the hash of its bytes.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct Unit {
    pub key: UnitKey,
    pub range: Range<u64>,
    pub blake3: blake3::Hash,
}

/// A field computed from the rest of the file, such as a container size, a block length or a
/// chunk offset table entry.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct Derived {
    pub field: &'static str,
    pub range: Range<u64>,
}

/// What a walker reads from one file. Units are in file order; payload and slack ranges are sorted
/// and do not overlap.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct Layout {
    pub len: u64,
    pub units: Vec<Unit>,
    /// The audio bytes, which a tag write never changes.
    pub payload: Vec<Range<u64>>,
    /// Padding that may change length but must stay valid padding.
    pub slack: Vec<Range<u64>>,
    pub derived: Vec<Derived>,
    /// Where the audio's chunks start, as the file's chunk offset tables give them, in table
    /// order. Empty for a format without such tables.
    pub chunk_offsets: Vec<u64>,
}

/// One stretch of the output, in output order.
#[derive(Debug, Clone, PartialEq, Eq)]
pub enum Piece {
    /// Source bytes copied verbatim.
    Copy(Range<u64>),
    /// New bytes: an edited unit, a recomputed field or new padding.
    Bytes(Vec<u8>),
    /// New bytes inside the audio payload, such as a trim's rewritten frame headers. The payload
    /// check counts them with the copied audio, so only a trim may write them.
    Payload(Vec<u8>),
}

impl Piece {
    /// The bytes this piece adds to the output.
    pub fn output_len(&self) -> u64 {
        match self {
            Piece::Copy(range) => range.end.saturating_sub(range.start),
            Piece::Bytes(bytes) | Piece::Payload(bytes) => bytes.len() as u64,
        }
    }
}

/// What an edit does to its unit, with the hash the written unit must have.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum EditOp {
    Replace(blake3::Hash),
    Insert(blake3::Hash),
    Remove,
}

/// A unit the plan changes on purpose.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct Edit {
    pub key: UnitKey,
    pub op: EditOp,
}

/// What the written file must prove beyond its units.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum Expect {
    /// A tag write: the payload is unchanged.
    Tags,
    /// A trim: the decoded sample count, and the decoded audio's MD5 when the format stores one.
    Trim { samples: u64, md5: Option<[u8; 16]> },
}

/// A writer's answer before any byte is written.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct WritePlan {
    pub pieces: Vec<Piece>,
    pub edits: Vec<Edit>,
    /// The derived fields the writer set, as ranges of the output.
    pub derived: Vec<Derived>,
    pub expect: Expect,
}

/// Why a plan cannot be streamed from its source. `piece` is the index in `pieces`.
#[derive(Debug, Clone, PartialEq, Eq)]
pub enum PlanError {
    /// A copy ends before it starts.
    Reversed { piece: usize },
    /// A copy reaches past the end of the source.
    PastEnd { piece: usize, len: u64 },
    /// A copy starts before the previous copy ends, so source bytes would repeat or move back.
    OutOfOrder { piece: usize },
}

impl fmt::Display for PlanError {
    fn fmt(&self, f: &mut fmt::Formatter<'_>) -> fmt::Result {
        match self {
            PlanError::Reversed { piece } => write!(f, "copy {piece} ends before it starts"),
            PlanError::PastEnd { piece, len } => {
                write!(f, "copy {piece} reaches past the source end at {len}")
            }
            PlanError::OutOfOrder { piece } => {
                write!(f, "copy {piece} overlaps or precedes the last")
            }
        }
    }
}

impl WritePlan {
    /// The output length.
    pub fn output_len(&self) -> u64 {
        self.pieces.iter().map(Piece::output_len).sum()
    }

    /// Checks that every copy lies inside a source of `source_len` bytes and that the copies run
    /// forward through it without overlap.
    pub fn check_copies(&self, source_len: u64) -> Result<(), PlanError> {
        let mut last_end = 0;
        for (piece, range) in self.copies() {
            if range.end < range.start {
                return Err(PlanError::Reversed { piece });
            }
            if range.end > source_len {
                return Err(PlanError::PastEnd {
                    piece,
                    len: source_len,
                });
            }
            if range.start < last_end {
                return Err(PlanError::OutOfOrder { piece });
            }
            last_end = range.end;
        }
        Ok(())
    }

    /// The copy pieces with their index in `pieces`.
    pub fn copies(&self) -> impl Iterator<Item = (usize, &Range<u64>)> {
        self.pieces
            .iter()
            .enumerate()
            .filter_map(|(i, piece)| match piece {
                Piece::Copy(range) => Some((i, range)),
                Piece::Bytes(_) | Piece::Payload(_) => None,
            })
    }
}

#[cfg(test)]
mod tests;
