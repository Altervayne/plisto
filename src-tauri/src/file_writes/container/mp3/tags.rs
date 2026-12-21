/*
 * The MP3 tag writer: a plan that rebuilds the leading ID3v2 tag in its own version, edits the
 * ID3v1 mirror field by field, and copies everything else as stored: the gap before the first
 * frame, the Xing or LAME frame, the audio and the APE tag. A file without an ID3v2 tag gets a
 * version 2.3 one. The tag's padding absorbs a change in length when it can, so the audio keeps its
 * offset; otherwise the tag grows and the audio moves. A signed content credential (C2PA), stored as
 * a GEOB frame of its own MIME type, is dropped on every write and named as a removal. A file whose
 * only tag beside ID3v1 is APE is refused, since the scan would read the new ID3v2 tag in its place.
 */

// -- Library Imports --
use std::io::{Read, Seek, SeekFrom};

// -- Local Imports --
use super::id3v1::{rebuild_v1, V1Change};
use super::{walk_mp3, V1_LEN};
use crate::file_writes::container::id3v2::credential::removals;
use crate::file_writes::container::id3v2::rebuild::{push, rebuild, Change};
use crate::file_writes::container::id3v2::Tag;
use crate::file_writes::container::pace::Pace;
use crate::file_writes::container::riff::tags::TagsError;
use crate::file_writes::container::{Edit, EditOp, Expect, Layout, Piece, WritePlan};

/// The edits of one write: ID3v2 frames, and the ID3v1 fields that mirror them.
#[derive(Debug, Clone, Default, PartialEq, Eq)]
pub struct TagChanges {
    pub id3: Vec<Change>,
    /// Applied only to a file that has an ID3v1 tag; none is added.
    pub v1: Vec<V1Change>,
    /// A whole ID3v1 tag that replaces the file's own, as an undo puts one back. Takes the place of
    /// `v1`; ignored for a file without one.
    pub v1_raw: Option<[u8; 128]>,
}

/// A planned tag write and the source walk it was planned against.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct TagPlan {
    pub layout: Layout,
    pub plan: WritePlan,
    /// Whether the audio moves, because the padding could not absorb the change.
    pub moved: bool,
    /// The ID3v1 changes left out because ID3v1 cannot hold their value.
    pub left_alone: Vec<V1Change>,
}

/// Walks the MP3 file `reader` holds and plans `changes` against it. Nothing is written; a file
/// outside the walker's grammar is refused as `Layout` here, before any temp exists.
pub fn plan_tags<R: Read + Seek>(
    reader: &mut R,
    changes: &TagChanges,
    pace: &mut Pace,
) -> Result<TagPlan, TagsError> {
    let len = reader.seek(SeekFrom::End(0))?;
    let mp3 = walk_mp3(reader, len, pace)?;
    if mp3.tag.is_none() && mp3.ape.is_some() {
        return Err(TagsError::Layout("an ape tag and no id3v2 tag".to_string()));
    }
    let mut id3 = changes.id3.clone();
    if let Some(tag) = &mp3.tag {
        id3.extend(removals(reader, tag)?);
    }

    let mut pieces = Vec::new();
    let mut edits = Vec::new();
    let mut derived = Vec::new();
    let body = mp3.gap.start;
    let out_body = match id3.is_empty() {
        true => {
            push(&mut pieces, Piece::Copy(0..body));
            body
        }
        false => {
            let tag = mp3.tag.clone().unwrap_or_else(|| Tag::fresh(0));
            let rebuilt = rebuild(&tag, &id3, 0)?;
            for piece in rebuilt.pieces {
                push(&mut pieces, piece);
            }
            edits.extend(rebuilt.edits);
            derived.extend(rebuilt.derived);
            rebuilt.len
        }
    };
    let v1_start = mp3.v1.as_ref().map_or(len, |u| u.range.start);
    push(&mut pieces, Piece::Copy(body..v1_start));

    let mut left_alone = Vec::new();
    if let Some(v1) = &mp3.v1 {
        let mut stored = [0u8; V1_LEN as usize];
        reader.seek(SeekFrom::Start(v1.range.start))?;
        reader.read_exact(&mut stored)?;
        let (rebuilt, left) = match changes.v1_raw {
            Some(raw) => ((raw != stored).then_some(raw), Vec::new()),
            None => rebuild_v1(&stored, &changes.v1),
        };
        left_alone = left;
        match rebuilt {
            Some(bytes) => {
                edits.push(Edit {
                    key: v1.key.clone(),
                    op: EditOp::Replace(blake3::hash(&bytes)),
                });
                push(&mut pieces, Piece::Bytes(bytes.to_vec()));
            }
            None => push(&mut pieces, Piece::Copy(v1.range.clone())),
        }
    }

    Ok(TagPlan {
        layout: mp3.layout(),
        plan: WritePlan {
            pieces,
            edits,
            derived,
            expect: Expect::Tags,
        },
        moved: out_body != body,
        left_alone,
    })
}
