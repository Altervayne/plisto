/*
 * The WAV tag writer: a plan that edits the LIST/INFO subchunks and the frames of the ID3v2 tag in
 * the `id3 ` chunk, and copies every other chunk as stored. A list or tag the file lacks is added
 * as a new chunk at the end, so the audio does not move. The RIFF size, the rebuilt chunks' headers and their pad bytes are
 * recomputed, and a signed content credential, a C2PA chunk or a GEOB frame in the tag, is dropped.
 * INFO is a mirror: a value it cannot hold is left out of it and reported, so the ID3 tag carries
 * it alone.
 */

// -- Library Imports --
use std::fmt;
use std::io::{self, Read, Seek, SeekFrom};

use serde::{Deserialize, Serialize};

// -- Local Imports --
use super::info::{holds, rebuild_info, InfoChange, InfoEdit};
use super::{
    chunk_header, walk_riff, Body, Chunk, CHUNK_HEADER_FIELD, CHUNK_HEADER_LEN, CREDENTIAL,
    PAD_FIELD,
};
use super::{LIST_HEADER_LEN, SIZE_FIELD};
use crate::file_writes::container::id3v2::credential::removals;
use crate::file_writes::container::id3v2::rebuild::{push, rebuild_sized, Change, RebuildError};
use crate::file_writes::container::id3v2::Tag;
use crate::file_writes::container::pace::{Pace, Paused};
use crate::file_writes::container::{
    Derived, Edit, EditOp, Expect, Layout, Piece, Unit, WritePlan,
};
use crate::file_writes::verify::WalkError;

/// What an undo needs, beyond the units, to give a file its old bytes back.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
pub struct WavShape {
    /// Whether the file held a LIST/INFO chunk.
    pub info_list: bool,
    /// The body length of the ID3v2 tag, when the file held one.
    pub id3_len: Option<u64>,
}

/// The edits of one write: INFO subchunks and ID3v2 frames.
#[derive(Debug, Clone, Default, PartialEq, Eq)]
pub struct TagChanges {
    pub info: Vec<InfoChange>,
    pub id3: Vec<Change>,
    /// Set by an undo: an emptied list the write had created is dropped, and a tag the write grew
    /// takes its old length.
    pub restore: Option<WavShape>,
}

/// A planned tag write and the source walk it was planned against.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct TagPlan {
    pub layout: Layout,
    pub plan: WritePlan,
    /// The INFO changes left out because INFO cannot hold their value.
    pub left_alone: Vec<InfoChange>,
    /// The source's shape.
    pub shape: WavShape,
}

/// Why a tag write was not planned.
#[derive(Debug)]
pub enum TagsError {
    /// The file or a unit has a shape the writer does not write: RF64, an unreadable chunk or
    /// block, a tag the rebuild refuses.
    Layout(String),
    /// A change does not fit the file.
    Change(String),
    Paused(Paused),
    Io(io::Error),
}

impl fmt::Display for TagsError {
    fn fmt(&self, f: &mut fmt::Formatter<'_>) -> fmt::Result {
        match self {
            TagsError::Layout(d) => write!(f, "layout: {d}"),
            TagsError::Change(d) => write!(f, "change: {d}"),
            TagsError::Paused(Paused::Yielded) => f.write_str("yielded"),
            TagsError::Paused(Paused::Cancelled) => f.write_str("cancelled"),
            TagsError::Io(e) => e.fmt(f),
        }
    }
}

impl From<WalkError> for TagsError {
    fn from(e: WalkError) -> Self {
        match e {
            WalkError::Unparsed(detail) => TagsError::Layout(detail),
            WalkError::Paused(why) => TagsError::Paused(why),
            WalkError::Io(e) => TagsError::Io(e),
        }
    }
}

impl From<RebuildError> for TagsError {
    fn from(e: RebuildError) -> Self {
        match e {
            RebuildError::Layout(detail) => TagsError::Layout(detail),
            RebuildError::Change(detail) => TagsError::Change(detail),
        }
    }
}

impl From<io::Error> for TagsError {
    fn from(e: io::Error) -> Self {
        TagsError::Io(e)
    }
}

/// Walks the WAV file `reader` holds and plans `changes` against it. Nothing is written; a file
/// outside the walker's grammar is refused as `Layout` here, before any temp exists.
pub fn plan_tags<R: Read + Seek>(
    reader: &mut R,
    changes: &TagChanges,
    pace: &mut Pace,
) -> Result<TagPlan, TagsError> {
    let len = reader.seek(SeekFrom::End(0))?;
    let riff = walk_riff(reader, len, pace)?;
    let (info, left_alone): (Vec<_>, Vec<_>) = changes
        .info
        .iter()
        .cloned()
        .partition(|c| !matches!(&c.edit, InfoEdit::Text(value) if !holds(value)));

    let mut id3 = changes.id3.clone();
    if let Some(found) = riff.id3() {
        id3.extend(removals(reader, &found.tag)?);
    }

    let shape = WavShape {
        info_list: riff.info().is_some(),
        id3_len: riff.id3().map(|found| found.tag.body_len()),
    };
    let drop_emptied = changes.restore.is_some_and(|s| !s.info_list);
    let id3_len = changes.restore.and_then(|s| s.id3_len);

    let mut out = Out::new();
    for chunk in &riff.chunks {
        match &chunk.body {
            Body::Info(list) if !info.is_empty() => {
                let rebuilt = rebuild_info(Some(list), &info, out.at)?;
                if drop_emptied && rebuilt.len == LIST_HEADER_LEN {
                    out.edits.extend(rebuilt.edits);
                } else {
                    out.add(rebuilt.pieces, rebuilt.edits, rebuilt.derived, rebuilt.len);
                }
            }
            Body::Id3(found) if !id3.is_empty() => {
                out.id3_chunk(chunk.id, &found.tag, &id3, Some(chunk), id3_len)?;
            }
            Body::Unit(unit) if chunk.id == CREDENTIAL => out.remove(unit),
            _ => out.copy(chunk.range.start..chunk.end()),
        }
    }
    if riff.info().is_none() && !info.is_empty() {
        let rebuilt = rebuild_info(None, &info, out.at)?;
        out.add(rebuilt.pieces, rebuilt.edits, rebuilt.derived, rebuilt.len);
    }
    if riff.id3().is_none() && !changes.id3.is_empty() {
        out.id3_chunk(*b"id3 ", &Tag::fresh(len), &changes.id3, None, None)?;
    }

    Ok(TagPlan {
        layout: riff.layout(),
        plan: out.finish(Expect::Tags)?,
        left_alone,
        shape,
    })
}

/// A WAV plan as it is built, and the output offset its next piece lands at. It starts with the
/// RIFF header, whose size `finish` fills in.
pub(super) struct Out {
    pub pieces: Vec<Piece>,
    pub edits: Vec<Edit>,
    pub derived: Vec<Derived>,
    pub at: u64,
}

impl Out {
    pub fn new() -> Self {
        Out {
            pieces: vec![
                Piece::Copy(0..4),
                Piece::Bytes(Vec::new()),
                Piece::Copy(8..12),
            ],
            edits: Vec::new(),
            derived: vec![Derived {
                field: SIZE_FIELD,
                range: 4..8,
            }],
            at: LIST_HEADER_LEN,
        }
    }

    /// The plan, with the RIFF size of everything added.
    pub fn finish(mut self, expect: Expect) -> Result<WritePlan, TagsError> {
        let size = u32::try_from(self.at - 8)
            .map_err(|_| TagsError::Layout("the file is too large for riff".to_string()))?;
        self.pieces[1] = Piece::Bytes(size.to_le_bytes().to_vec());
        Ok(WritePlan {
            pieces: self.pieces,
            edits: self.edits,
            derived: self.derived,
            expect,
        })
    }

    pub fn copy(&mut self, range: std::ops::Range<u64>) {
        self.at += range.end - range.start;
        push(&mut self.pieces, Piece::Copy(range));
    }

    /// Leaves `unit` out of the output, as a removal. Its pad byte is a source derived field.
    pub fn remove(&mut self, unit: &Unit) {
        self.edits.push(Edit {
            key: unit.key.clone(),
            op: EditOp::Remove,
        });
    }

    pub fn add(&mut self, pieces: Vec<Piece>, edits: Vec<Edit>, derived: Vec<Derived>, len: u64) {
        for piece in pieces {
            push(&mut self.pieces, piece);
        }
        self.edits.extend(edits);
        self.derived.extend(derived);
        self.at += len;
    }

    // Writes the `id3 ` chunk with `tag` rebuilt: a new header, the tag, the zero bytes that
    // followed the source tag in its chunk, and a pad byte when the size is odd.
    pub fn id3_chunk(
        &mut self,
        id: [u8; 4],
        tag: &Tag,
        changes: &[Change],
        source: Option<&Chunk>,
        tag_len: Option<u64>,
    ) -> Result<(), TagsError> {
        let start = self.at;
        let rebuilt = rebuild_sized(tag, changes, start + CHUNK_HEADER_LEN, tag_len)?;
        // A tag dropped whole takes its chunk with it.
        if rebuilt.len == 0 && !tag.range.is_empty() {
            self.edits.extend(rebuilt.edits);
            return Ok(());
        }
        let rest = match source.map(|c| &c.body) {
            Some(Body::Id3(id3)) => Some(id3.rest.clone()).filter(|r| !r.is_empty()),
            _ => None,
        };
        let rest_len = rest.as_ref().map_or(0, |r| r.end - r.start);
        let body_len = rebuilt.len + rest_len;
        let header = chunk_header(&id, body_len)
            .ok_or_else(|| TagsError::Layout("the id3 chunk is too large".to_string()))?;
        self.derived.push(Derived {
            field: CHUNK_HEADER_FIELD,
            range: start..start + CHUNK_HEADER_LEN,
        });
        self.add(
            vec![Piece::Bytes(header.to_vec())],
            Vec::new(),
            Vec::new(),
            CHUNK_HEADER_LEN,
        );
        self.add(rebuilt.pieces, rebuilt.edits, rebuilt.derived, rebuilt.len);
        if let Some(rest) = rest {
            self.copy(rest);
        }
        if body_len % 2 == 1 {
            self.derived.push(Derived {
                field: PAD_FIELD,
                range: self.at..self.at + 1,
            });
            self.add(vec![Piece::Bytes(vec![0])], Vec::new(), Vec::new(), 1);
        }
        Ok(())
    }
}
