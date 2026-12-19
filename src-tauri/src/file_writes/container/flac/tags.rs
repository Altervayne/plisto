/*
 * The FLAC tag writer: a plan that rebuilds the VORBIS_COMMENT block and resizes one all-zero
 * PADDING block, and copies every other block as stored, so STREAMINFO and its MD5 stay as they
 * are. A file without a comment gets one after STREAMINFO. The padding absorbs a change in length
 * when it can, so the frames keep their offset; otherwise the frames move by the growth and the
 * padding block gets fresh room. Block headers are rewritten only where the length or the
 * last-block flag changes. A trim builds its metadata through the same plan, with new bodies for
 * the blocks it rewrites whole.
 */

// -- Library Imports --
use std::io::{Read, Seek, SeekFrom};
use std::ops::Range;

// -- Local Imports --
use super::{block_header, walk_flac, Block, Body, FlacFile, BLOCK_HEADER_FIELD, BLOCK_HEADER_LEN};
use super::{PADDING, STREAMINFO, VORBIS_COMMENT};
use crate::file_writes::container::id3v2::rebuild::{push, Rebuilt, GROW_PADDING};
use crate::file_writes::container::pace::Pace;
use crate::file_writes::container::riff::tags::TagsError;
use crate::file_writes::container::vorbis::{rebuild, Change};
use crate::file_writes::container::{Derived, Edit, EditOp, Expect, Layout, Piece, WritePlan};

/// A planned tag write and the source walk it was planned against.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct TagPlan {
    pub layout: Layout,
    pub plan: WritePlan,
    /// Whether the frames move, because the padding could not absorb the change.
    pub moved: bool,
}

/// Walks the FLAC file `reader` holds and plans the comment `changes` against it. Nothing is
/// written; a file outside the walker's grammar is refused as `Layout` here, before any temp
/// exists.
pub fn plan_tags<R: Read + Seek>(
    reader: &mut R,
    changes: &[Change],
    pace: &mut Pace,
) -> Result<TagPlan, TagsError> {
    let len = reader.seek(SeekFrom::End(0))?;
    let flac = walk_flac(reader, len, pace)?;
    let (mut out, moved) = metadata(&flac, changes, &[])?;
    out.copy(flac.frames());
    Ok(TagPlan {
        layout: flac.layout(),
        plan: out.finish(Expect::Tags),
        moved,
    })
}

/// Plans the marker and the metadata blocks of a write, up to the frames: the comment `changes`,
/// and `bodies`, new bodies for blocks kept whole, by their index in the source. Returns the plan
/// so far and whether the frames move.
pub(super) fn metadata(
    flac: &FlacFile,
    changes: &[Change],
    bodies: &[(usize, Vec<u8>)],
) -> Result<(Out, bool), TagsError> {
    let slots = slots(flac, !changes.is_empty(), bodies);

    // The comment's length does not depend on where it lands, so a first rebuild sizes it.
    let comment_len = match changes.is_empty() {
        true => 0,
        false => rebuild(flac.comment(), changes, 0)?.len,
    };
    let frames = flac.frames();
    let fixed: u64 = flac.marker
        + 4
        + slots
            .iter()
            .map(|slot| match slot {
                Slot::Keep(block, None) => block.range.end - block.range.start,
                Slot::Keep(_, Some(body)) => BLOCK_HEADER_LEN + body.len() as u64,
                Slot::Comment => BLOCK_HEADER_LEN + comment_len,
                Slot::Pad(_) => 0,
            })
            .sum::<u64>();
    let room = frames.start as i128 - fixed as i128;
    let padding = match room {
        0 => None,
        r if r >= BLOCK_HEADER_LEN as i128 => Some(r as u64 - BLOCK_HEADER_LEN),
        _ => Some(GROW_PADDING),
    };
    let moved = room < 0 || (1..BLOCK_HEADER_LEN as i128).contains(&room);

    let present: Vec<&Slot> = slots
        .iter()
        .filter(|s| !matches!(s, Slot::Pad(_)) || padding.is_some())
        .collect();
    let mut out = Out::new();
    out.copy(0..flac.marker + 4);
    for (i, slot) in present.iter().enumerate() {
        let last = i + 1 == present.len();
        match slot {
            Slot::Keep(block, None) if block.last == last => out.copy(block.range.clone()),
            Slot::Keep(block, None) => {
                let body = block.body_range();
                out.header(block.kind, last, body.end - body.start)?;
                out.copy(body);
            }
            Slot::Keep(block, Some(body)) => out.replace(block, last, body)?,
            Slot::Comment => {
                out.header(VORBIS_COMMENT, last, comment_len)?;
                let rebuilt = rebuild(flac.comment(), changes, out.at)?;
                out.add(rebuilt);
            }
            Slot::Pad(source) => {
                let body = padding.unwrap_or(0);
                out.header(PADDING, last, body)?;
                out.zeros(source.map(Block::body_range), body);
            }
        }
    }
    Ok((out, moved))
}

// A block of the output, in output order: one kept as stored or with a new body, the comment, or
// the padding block that absorbs the change, with the source padding it reuses.
enum Slot<'a> {
    Keep(&'a Block, Option<&'a [u8]>),
    Comment,
    Pad(Option<&'a Block>),
}

// The output blocks: the source blocks in order, the comment rebuilt in place or added after
// STREAMINFO when `editing`, and the first all-zero PADDING block, or a new one at the end, as
// the padding that absorbs the change. Any other PADDING block is kept as stored.
fn slots<'a>(flac: &'a FlacFile, editing: bool, bodies: &'a [(usize, Vec<u8>)]) -> Vec<Slot<'a>> {
    let mut slots = Vec::with_capacity(flac.blocks.len() + 2);
    let mut padded = false;
    for (i, block) in flac.blocks.iter().enumerate() {
        let body = bodies
            .iter()
            .find(|(at, _)| *at == i)
            .map(|(_, body)| body.as_slice());
        slots.push(match &block.body {
            Body::Comment(_) if editing => Slot::Comment,
            Body::Slack if !padded => {
                padded = true;
                Slot::Pad(Some(block))
            }
            _ => Slot::Keep(block, body),
        });
        if block.kind == STREAMINFO && editing && flac.comment().is_none() {
            slots.push(Slot::Comment);
        }
    }
    if !padded {
        slots.push(Slot::Pad(None));
    }
    slots
}

/// A FLAC plan as it is built, and the output offset its next piece lands at.
pub(super) struct Out {
    pieces: Vec<Piece>,
    edits: Vec<Edit>,
    derived: Vec<Derived>,
    at: u64,
}

impl Out {
    pub(super) fn new() -> Self {
        Out {
            pieces: Vec::new(),
            edits: Vec::new(),
            derived: Vec::new(),
            at: 0,
        }
    }

    /// Adds the plan `tail` after this one.
    pub(super) fn append(&mut self, tail: Out) {
        let at = self.at;
        for piece in tail.pieces {
            self.at += piece.output_len();
            push(&mut self.pieces, piece);
        }
        self.edits.extend(tail.edits);
        self.derived
            .extend(tail.derived.into_iter().map(|d| Derived {
                field: d.field,
                range: d.range.start + at..d.range.end + at,
            }));
    }

    pub(super) fn copy(&mut self, range: Range<u64>) {
        self.at += range.end - range.start;
        push(&mut self.pieces, Piece::Copy(range));
    }

    /// Writes new payload bytes, joined to the new payload bytes just before them.
    pub(super) fn payload(&mut self, bytes: &[u8]) {
        self.at += bytes.len() as u64;
        match self.pieces.last_mut() {
            Some(Piece::Payload(last)) => last.extend_from_slice(bytes),
            _ => self.pieces.push(Piece::Payload(bytes.to_vec())),
        }
    }

    pub(super) fn finish(self, expect: Expect) -> WritePlan {
        WritePlan {
            pieces: self.pieces,
            edits: self.edits,
            derived: self.derived,
            expect,
        }
    }

    fn bytes(&mut self, bytes: Vec<u8>) {
        self.at += bytes.len() as u64;
        push(&mut self.pieces, Piece::Bytes(bytes));
    }

    fn header(&mut self, kind: u8, last: bool, len: u64) -> Result<(), TagsError> {
        let header = block_header(kind, last, len)
            .ok_or_else(|| TagsError::Layout("a block is too large".to_string()))?;
        self.derived.push(Derived {
            field: BLOCK_HEADER_FIELD,
            range: self.at..self.at + BLOCK_HEADER_LEN,
        });
        self.bytes(header.to_vec());
        Ok(())
    }

    fn add(&mut self, rebuilt: Rebuilt) {
        for piece in rebuilt.pieces {
            self.at += piece.output_len();
            push(&mut self.pieces, piece);
        }
        self.edits.extend(rebuilt.edits);
        self.derived.extend(rebuilt.derived);
    }

    // Writes `block` with the new `body`, as an edit when it differs from the stored one. The
    // header is copied when neither the length nor the last-block flag changes.
    fn replace(&mut self, block: &Block, last: bool, body: &[u8]) -> Result<(), TagsError> {
        let Body::Unit(unit) = &block.body else {
            let detail = "a new body for a block not kept whole".to_string();
            return Err(TagsError::Layout(detail));
        };
        let len = body.len() as u64;
        match block.last == last && len == unit.range.end - unit.range.start {
            true => self.copy(block.range.start..unit.range.start),
            false => self.header(block.kind, last, len)?,
        }
        let hash = blake3::hash(body);
        if hash == unit.blake3 {
            self.copy(unit.range.clone());
            return Ok(());
        }
        self.edits.push(Edit {
            key: unit.key.clone(),
            op: EditOp::Replace(hash),
        });
        self.bytes(body.to_vec());
        Ok(())
    }

    // Writes `len` zero bytes of padding, copied from the source padding as far as it reaches.
    fn zeros(&mut self, source: Option<Range<u64>>, len: u64) {
        let old = source.as_ref().map_or(0, |r| r.end - r.start);
        if let Some(source) = source {
            self.copy(source.start..source.start + len.min(old));
        }
        if len > old {
            self.bytes(vec![0; (len - old) as usize]);
        }
    }
}
