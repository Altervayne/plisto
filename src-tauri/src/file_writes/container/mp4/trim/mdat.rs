/*
 * The media data of a trim: the kept samples of each kept chunk, copied in chunk order into the one
 * `mdat`, where the chunks then sit back to back. Bytes the source held between chunks belong to no
 * sample and are not kept.
 */

// -- Library Imports --
use std::ops::Range;

// -- Local Imports --
use super::super::tags::header as box_header;
use super::super::{Form, Node};
use crate::file_writes::container::riff::trim::TrimError;

/// The kept media: the source ranges copied, in order, and where each kept chunk starts in the new
/// `mdat` body.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct Media {
    pub copies: Vec<Range<u64>>,
    pub offsets: Vec<u64>,
    /// The new body length.
    pub len: u64,
}

/// The media that keeps `chunks`, the source bytes of each kept chunk.
pub fn media(chunks: &[Range<u64>]) -> Media {
    let mut copies: Vec<Range<u64>> = Vec::new();
    let mut offsets = Vec::with_capacity(chunks.len());
    let mut len = 0;
    for chunk in chunks {
        offsets.push(len);
        len += chunk.end - chunk.start;
        match copies.last_mut() {
            Some(last) if last.end == chunk.start => last.end = chunk.end,
            _ => copies.push(chunk.clone()),
        }
    }
    Media {
        copies,
        offsets,
        len,
    }
}

/// The header of the `mdat` box `node` around a body of `body` bytes, or None when the stored one
/// still holds: a box that runs to the end of the file, or one whose length does not change.
pub fn header(node: &Node, body: u64) -> Result<Option<Vec<u8>>, TrimError> {
    let len = node.header + body;
    if node.form == Form::ToEnd || len == node.len() {
        return Ok(None);
    }
    Ok(Some(box_header(node, len)?))
}
