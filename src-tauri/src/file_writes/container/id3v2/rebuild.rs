/*
 * The ID3v2 tag rebuild: the pieces of a new tag region from a walked tag and a list of frame
 * changes. Untouched frames are copied from the source as stored; an edited text frame is
 * re-encoded, a frame put back is written from its stored bytes, and new frames follow the last
 * one. The padding absorbs a change in length when it can, so the tag keeps its size; otherwise the
 * tag grows and gets fresh padding. Frames of an id are removed only from the end of their run:
 * removing an earlier one would renumber the ones after it, so a unit compare could not tell them
 * apart, and is refused.
 */

// -- Library Imports --
use std::collections::{BTreeMap, BTreeSet};
use std::fmt;

// -- Local Imports --
use super::frame::{frame_bytes, header_len, pick_encoding, text_body};
use super::{key, synchsafe, Tag, FOOTER_FIELD, HEADER_FIELD, HEADER_LEN};
use crate::file_writes::container::{Derived, Edit, EditOp, Piece};

/// The padding a tag gets when it outgrows its old size. A tag with a footer gets none.
pub const GROW_PADDING: u64 = 1024;

/// What a change does to its frame.
#[derive(Debug, Clone, PartialEq, Eq)]
pub enum FrameEdit {
    /// Sets the values of a text frame other than TXXX. In 2.3 only TCON takes several.
    Text(Vec<String>),
    /// Writes a whole frame, header included, from stored bytes, as an undo puts one back.
    Raw(Vec<u8>),
    Remove,
}

/// A change to the frame `id` at `occurrence`. An occurrence past the frames of that id adds a new
/// frame, and must be the next one.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct Change {
    pub id: [u8; 4],
    pub occurrence: u32,
    pub edit: FrameEdit,
}

/// Why a tag was not rebuilt.
#[derive(Debug, Clone, PartialEq, Eq)]
pub enum RebuildError {
    /// The tag or an edited frame has a shape the rebuild does not write.
    Layout(String),
    /// A change does not fit the tag: an unknown frame, a value the frame cannot hold.
    Change(String),
}

impl fmt::Display for RebuildError {
    fn fmt(&self, f: &mut fmt::Formatter<'_>) -> fmt::Result {
        match self {
            RebuildError::Layout(d) => write!(f, "layout: {d}"),
            RebuildError::Change(d) => write!(f, "change: {d}"),
        }
    }
}

/// The new tag region, for the container's plan.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct Rebuilt {
    /// The tag in output order; copies are ranges of the source.
    pub pieces: Vec<Piece>,
    pub edits: Vec<Edit>,
    /// The header and footer, as ranges of the output.
    pub derived: Vec<Derived>,
    /// The output length of the tag; 0 when a file without a tag gets none.
    pub len: u64,
}

// A tag whose every frame the changes remove is dropped whole, so a reader falls back to the file's
// other tags instead of an empty one. Returns the removals, the extended header's included.
fn emptied(tag: &Tag, changes: &[Change]) -> Option<Vec<Edit>> {
    let removes = |frame: &super::Frame| {
        changes.iter().any(|c| {
            c.edit == FrameEdit::Remove
                && c.id == frame.id()
                && c.occurrence == frame.unit.key.occurrence
        })
    };
    let only_removes = changes.iter().all(|c| c.edit == FrameEdit::Remove);
    if tag.range.is_empty()
        || tag.frames.is_empty()
        || !only_removes
        || !tag.frames.iter().all(removes)
    {
        return None;
    }
    let units = tag
        .extended
        .iter()
        .map(|e| &e.unit)
        .chain(tag.frames.iter().map(|f| &f.unit));
    Some(
        units
            .map(|unit| Edit {
                key: unit.key.clone(),
                op: EditOp::Remove,
            })
            .collect(),
    )
}

/// Rebuilds `tag` with `changes` for an output where the tag starts at `out_at`. With no changes
/// the output is the source tag as it is.
pub fn rebuild(tag: &Tag, changes: &[Change], out_at: u64) -> Result<Rebuilt, RebuildError> {
    rebuild_sized(tag, changes, out_at, None)
}

/// `rebuild` with the body length the tag takes when its frames fit in it, as an undo gives a grown
/// tag its old size back.
pub fn rebuild_sized(
    tag: &Tag,
    changes: &[Change],
    out_at: u64,
    body_len: Option<u64>,
) -> Result<Rebuilt, RebuildError> {
    if tag.range.is_empty() && changes.is_empty() {
        return Ok(Rebuilt {
            pieces: Vec::new(),
            edits: Vec::new(),
            derived: Vec::new(),
            len: 0,
        });
    }
    if let Some(edits) = emptied(tag, changes) {
        return Ok(Rebuilt {
            pieces: Vec::new(),
            edits,
            derived: Vec::new(),
            len: 0,
        });
    }
    if !changes.is_empty() && tag.extended.as_ref().is_some_and(|e| e.tied) {
        return Err(layout("the extended header depends on the frames"));
    }
    let (edits, inserts) = sort_changes(tag, changes)?;

    let mut pieces = Vec::new();
    let mut out_edits = Vec::new();
    let mut inner = 0;
    let mut put = |pieces: &mut Vec<Piece>, piece: Piece| {
        inner += piece.output_len();
        push(pieces, piece);
    };
    if let Some(extended) = &tag.extended {
        put(&mut pieces, Piece::Copy(extended.unit.range.clone()));
    }
    for frame in &tag.frames {
        let Some(edit) = edits.get(&(frame.id(), frame.unit.key.occurrence)) else {
            put(&mut pieces, Piece::Copy(frame.unit.range.clone()));
            continue;
        };
        let bytes = match edit {
            FrameEdit::Remove => {
                out_edits.push(Edit {
                    key: frame.unit.key.clone(),
                    op: EditOp::Remove,
                });
                continue;
            }
            FrameEdit::Raw(raw) => raw.clone(),
            FrameEdit::Text(values) => {
                if frame.flags[1] != 0 {
                    let id = String::from_utf8_lossy(&frame.unit.key.id).into_owned();
                    return Err(layout(format!(
                        "{id} is compressed, encrypted, grouped or unsynchronised"
                    )));
                }
                let encoding = pick_encoding(tag.major, frame.encoding, values);
                encode(tag, frame.id(), frame.flags[0], encoding, values)?
            }
        };
        out_edits.push(Edit {
            key: frame.unit.key.clone(),
            op: EditOp::Replace(blake3::hash(&bytes)),
        });
        put(&mut pieces, Piece::Bytes(bytes));
    }
    for change in inserts {
        let bytes = match &change.edit {
            FrameEdit::Raw(raw) => raw.clone(),
            FrameEdit::Text(values) => {
                let encoding = pick_encoding(tag.major, None, values);
                encode(tag, change.id, 0, encoding, values)?
            }
            FrameEdit::Remove => unreachable!("sort_changes refuses removing a missing frame"),
        };
        out_edits.push(Edit {
            key: key(&change.id, change.occurrence),
            op: EditOp::Insert(blake3::hash(&bytes)),
        });
        put(&mut pieces, Piece::Bytes(bytes));
    }

    let room = body_len.filter(|&n| n >= inner).unwrap_or(tag.body_len());
    let padding = match inner <= room {
        true => room - inner,
        false if tag.has_footer() => 0,
        false => GROW_PADDING,
    };
    let old = tag.padding.end - tag.padding.start;
    if padding > 0 {
        let start = tag.padding.start;
        push(&mut pieces, Piece::Copy(start..start + padding.min(old)));
        if padding > old {
            push(&mut pieces, Piece::Bytes(vec![0; (padding - old) as usize]));
        }
    }

    let size = synchsafe(inner + padding).ok_or_else(|| layout("the tag is too large"))?;
    let mut header = vec![b'I', b'D', b'3', tag.major, tag.revision, tag.flags];
    header.extend_from_slice(&size);
    let body_end = out_at + HEADER_LEN + inner + padding;
    let mut derived = vec![Derived {
        field: HEADER_FIELD,
        range: out_at..out_at + HEADER_LEN,
    }];
    if tag.has_footer() {
        let mut footer = header.clone();
        footer[..3].copy_from_slice(b"3DI");
        pieces.push(Piece::Bytes(footer));
        derived.push(Derived {
            field: FOOTER_FIELD,
            range: body_end..body_end + HEADER_LEN,
        });
    }
    pieces.insert(0, Piece::Bytes(header));
    let len = pieces.iter().map(Piece::output_len).sum();
    Ok(Rebuilt {
        pieces,
        edits: out_edits,
        derived,
        len,
    })
}

// A frame id and occurrence, the key a change names a frame by.
type Slot = ([u8; 4], u32);

// Splits the changes into edits of existing frames and new frames in order, refusing any that
// does not fit the tag.
fn sort_changes<'a>(
    tag: &Tag,
    changes: &'a [Change],
) -> Result<(BTreeMap<Slot, &'a FrameEdit>, Vec<&'a Change>), RebuildError> {
    let mut count: BTreeMap<[u8; 4], u32> = BTreeMap::new();
    for frame in &tag.frames {
        *count.entry(frame.id()).or_default() += 1;
    }
    let mut next = count.clone();
    let mut edits = BTreeMap::new();
    let mut inserts = Vec::new();
    let mut removed: BTreeMap<[u8; 4], Vec<u32>> = BTreeMap::new();
    let mut added = BTreeSet::new();
    for change in changes {
        let id = change.id;
        let name = format!("{}#{}", String::from_utf8_lossy(&id), change.occurrence);
        if !super::is_frame_id(&id) {
            return Err(refuse(format!("{name} is not a frame id")));
        }
        check_edit(tag, change, &name)?;
        let have = count.get(&id).copied().unwrap_or(0);
        if change.occurrence < have {
            if change.edit == FrameEdit::Remove {
                removed.entry(id).or_default().push(change.occurrence);
            }
            if edits
                .insert((id, change.occurrence), &change.edit)
                .is_some()
            {
                return Err(refuse(format!("two changes name {name}")));
            }
            continue;
        }
        if change.edit == FrameEdit::Remove {
            return Err(refuse(format!("{name} is not in the tag")));
        }
        let slot = next.entry(id).or_insert(have);
        if change.occurrence != *slot {
            return Err(refuse(format!("{name} is not the next frame of its id")));
        }
        *slot += 1;
        added.insert(id);
        inserts.push(change);
    }
    for (id, occurrences) in &removed {
        let first_kept = count[id] - occurrences.len() as u32;
        if let Some(n) = occurrences.iter().find(|&&n| n < first_kept) {
            let name = format!("{}#{n}", String::from_utf8_lossy(id));
            return Err(refuse(format!(
                "removing {name} renumbers the frames after it"
            )));
        }
    }
    if let Some(id) = removed.keys().find(|id| added.contains(*id)) {
        let id = String::from_utf8_lossy(id).into_owned();
        return Err(refuse(format!("{id} is both removed and added")));
    }
    Ok((edits, inserts))
}

// Refuses a change whose value the frame cannot hold.
fn check_edit(tag: &Tag, change: &Change, name: &str) -> Result<(), RebuildError> {
    match &change.edit {
        FrameEdit::Remove => Ok(()),
        FrameEdit::Text(values) => {
            if change.id[0] != b'T' || &change.id == b"TXXX" {
                return Err(refuse(format!("{name} is not a plain text frame")));
            }
            if values.iter().any(|v| v.contains('\0')) {
                return Err(refuse(format!("a value of {name} holds a null")));
            }
            if tag.major == 3 && values.len() > 1 && &change.id != b"TCON" {
                return Err(refuse(format!("{name} holds one value in 2.3")));
            }
            Ok(())
        }
        FrameEdit::Raw(raw) => {
            let fits = raw.len() as u64 >= HEADER_LEN
                && raw[..4] == change.id
                && header_len(raw, tag.sizes) == Some(raw.len() as u64 - HEADER_LEN);
            match fits {
                true => Ok(()),
                false => Err(refuse(format!("the bytes for {name} are not that frame"))),
            }
        }
    }
}

fn encode(
    tag: &Tag,
    id: [u8; 4],
    status: u8,
    encoding: u8,
    values: &[String],
) -> Result<Vec<u8>, RebuildError> {
    frame_bytes(id, status, tag.sizes, &text_body(encoding, values))
        .ok_or_else(|| layout("a frame is too large"))
}

/// Appends `piece`, joining a copy onto a copy that ends where it starts. An empty piece is dropped.
pub fn push(pieces: &mut Vec<Piece>, piece: Piece) {
    if let (Some(Piece::Copy(last)), Piece::Copy(next)) = (pieces.last_mut(), &piece) {
        if last.end == next.start {
            last.end = next.end;
            return;
        }
    }
    if piece.output_len() > 0 {
        pieces.push(piece);
    }
}

fn layout(detail: impl Into<String>) -> RebuildError {
    RebuildError::Layout(detail.into())
}

fn refuse(detail: impl Into<String>) -> RebuildError {
    RebuildError::Change(detail.into())
}
