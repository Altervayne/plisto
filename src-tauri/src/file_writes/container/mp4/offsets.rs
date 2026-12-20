/*
 * The chunk offset fixups of an MP4 plan. A plan is built with each `stco` and `co64` table as a
 * placeholder of its stored length, since its entries depend on where the media lands and its
 * length does not. Once every other piece is placed, each entry is mapped through the copy that
 * carries the byte it points at, so a box that grew, shrank or went away before an `mdat` moves its
 * chunks by exactly that much. A table whose entries do not move is copied as stored.
 */

// -- Library Imports --
use std::ops::Range;

// -- Local Imports --
use crate::file_writes::container::riff::tags::TagsError;
use crate::file_writes::container::Piece;

/// A stored chunk offset table.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct Table {
    /// The whole box in the source.
    pub range: Range<u64>,
    /// The box header, version, flags and entry count, as stored.
    pub head: Vec<u8>,
    pub entries: Vec<u64>,
    /// Whether the entries are 64-bit (`co64`).
    pub wide: bool,
}

/// One stretch of an MP4 plan, in output order, before the tables are filled in.
#[derive(Debug, Clone, PartialEq, Eq)]
pub enum Slot {
    Piece(Piece),
    Table(Table),
}

impl Slot {
    fn output_len(&self) -> u64 {
        match self {
            Slot::Piece(piece) => piece.output_len(),
            Slot::Table(table) => table.range.end - table.range.start,
        }
    }
}

/// The pieces with every table filled in, and the output ranges of the tables rewritten.
pub fn fill(slots: Vec<Slot>) -> Result<(Vec<Piece>, Vec<Range<u64>>), TagsError> {
    let mut copies: Vec<(Range<u64>, u64)> = Vec::new();
    let mut at = 0;
    for slot in &slots {
        if let Slot::Piece(Piece::Copy(range)) = slot {
            copies.push((range.clone(), at));
        }
        at += slot.output_len();
    }

    let mut pieces = Vec::with_capacity(slots.len());
    let mut rewritten = Vec::new();
    let mut at = 0;
    for slot in slots {
        let len = slot.output_len();
        match slot {
            Slot::Piece(piece) => pieces.push(piece),
            Slot::Table(table) => {
                let moved = table
                    .entries
                    .iter()
                    .map(|&x| map(&copies, x))
                    .collect::<Result<Vec<_>, _>>()?;
                match moved == table.entries {
                    true => pieces.push(Piece::Copy(table.range)),
                    false => {
                        pieces.push(Piece::Bytes(encode(&table, &moved)?));
                        rewritten.push(at..at + len);
                    }
                }
            }
        }
        at += len;
    }
    Ok((pieces, rewritten))
}

// Where the source byte `x` lands in the output: through the copy that carries it. The copies run
// forward through the source, so they are sorted by start.
fn map(copies: &[(Range<u64>, u64)], x: u64) -> Result<u64, TagsError> {
    let i = copies.partition_point(|(range, _)| range.end <= x);
    match copies.get(i) {
        Some((range, out)) if range.contains(&x) => Ok(out + (x - range.start)),
        _ => Err(TagsError::Layout(
            "a chunk offset points at bytes the write does not keep".to_string(),
        )),
    }
}

fn encode(table: &Table, entries: &[u64]) -> Result<Vec<u8>, TagsError> {
    let mut out = table.head.clone();
    for &x in entries {
        match table.wide {
            true => out.extend_from_slice(&x.to_be_bytes()),
            false => {
                let short = u32::try_from(x).map_err(|_| {
                    TagsError::Layout("a chunk offset past the reach of stco".to_string())
                })?;
                out.extend_from_slice(&short.to_be_bytes());
            }
        }
    }
    Ok(out)
}
