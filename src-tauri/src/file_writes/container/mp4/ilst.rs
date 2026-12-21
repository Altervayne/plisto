/*
 * The iTunes item list rebuild: the pieces of a new `ilst` body from the walked items and a list of
 * item changes. Untouched items, iTunSMPB, freeform `----` atoms and atoms of unknown types
 * included, are copied as stored. An edited item keeps every child other than the `data` boxes it
 * sets, and each `data` box it writes keeps the type and locale of the one it replaces, so a UTF-16
 * text stays UTF-16 and an integer keeps its width. New items follow the last one. Items of an id
 * are removed only from the end of their run, since removing an earlier one would renumber the ones
 * after it.
 */

// -- Library Imports --
use std::collections::BTreeMap;
use std::io::{Read, Seek};

// -- Local Imports --
use super::{key, read_at, Form, Node, ILST_PATH};
use crate::file_writes::container::riff::tags::TagsError;
use crate::file_writes::container::{Edit, EditOp, Piece, UnitKey};

/// The type of a `data` box holding UTF-8 text.
const UTF8: u32 = 1;
const UTF16: u32 = 2;
/// The type of a `data` box holding implicit binary data, as `trkn` and `disk` do.
const IMPLICIT: u32 = 0;
const SIGNED: u32 = 21;
const UNSIGNED: u32 = 22;

/// What a change does to its item.
#[derive(Debug, Clone, PartialEq, Eq)]
pub enum ItemEdit {
    /// Sets the text values, one `data` box each.
    Text(Vec<String>),
    /// Sets an integer. An existing item keeps its stored width; a new one gets `width` bytes.
    Integer {
        value: i64,
        width: u8,
    },
    /// Sets the number and total of a `trkn` or `disk` item, keeping its other bytes.
    Pair {
        number: u16,
        total: u16,
    },
    /// Writes a whole item, header included, from stored bytes, as an undo puts one back.
    Raw(Vec<u8>),
    Remove,
}

/// A change to the item `id` at `occurrence`. An occurrence past the items of that id adds a new
/// item, and must be the next one. Freeform items are not changed here.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct ItemChange {
    pub id: [u8; 4],
    pub occurrence: u32,
    pub edit: ItemEdit,
}

/// A new `ilst` body.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct Items {
    pub pieces: Vec<Piece>,
    pub edits: Vec<Edit>,
    pub len: u64,
}

impl Items {
    fn push(&mut self, piece: Piece) {
        self.len += piece.output_len();
        self.pieces.push(piece);
    }
}

/// Rebuilds the body of an `ilst` holding `items` (none for a new one) with `changes`.
pub fn rebuild<R: Read + Seek>(
    reader: &mut R,
    items: &[Node],
    changes: &[ItemChange],
) -> Result<Items, TagsError> {
    let mut count: BTreeMap<[u8; 4], u32> = BTreeMap::new();
    for id in items.iter().filter_map(short_id) {
        *count.entry(id).or_default() += 1;
    }
    let mut named: BTreeMap<([u8; 4], u32), &ItemEdit> = BTreeMap::new();
    let mut inserts: Vec<&ItemChange> = Vec::new();
    for change in changes {
        if &change.id == b"----" {
            return Err(change_error(
                "a freeform atom is named by its mean and name",
            ));
        }
        if named
            .insert((change.id, change.occurrence), &change.edit)
            .is_some()
        {
            return Err(change_error("two changes to one atom"));
        }
        let have = count.get(&change.id).copied().unwrap_or(0);
        if change.occurrence >= have {
            inserts.push(change);
        }
    }
    check_runs(&named, &count)?;
    inserts.sort_by_key(|c| c.occurrence);

    let mut out = Items {
        pieces: Vec::new(),
        edits: Vec::new(),
        len: 0,
    };
    for item in items {
        let (Some(unit), Some(id)) = (item.unit(), short_id(item)) else {
            out.push(Piece::Copy(item.range.clone()));
            continue;
        };
        match named.get(&(id, unit.key.occurrence)) {
            None => out.push(Piece::Copy(item.range.clone())),
            Some(ItemEdit::Remove) => out.edits.push(Edit {
                key: unit.key.clone(),
                op: EditOp::Remove,
            }),
            Some(edit) => {
                let bytes = match edit {
                    ItemEdit::Raw(raw) => raw.clone(),
                    _ => edited(reader, item, edit)?,
                };
                let hash = blake3::hash(&bytes);
                if hash == unit.blake3 {
                    out.push(Piece::Copy(item.range.clone()));
                    continue;
                }
                out.edits.push(Edit {
                    key: unit.key.clone(),
                    op: EditOp::Replace(hash),
                });
                out.push(Piece::Bytes(bytes));
            }
        }
    }
    for change in inserts {
        let bytes = fresh(&change.id, &change.edit)?;
        out.edits.push(Edit {
            key: item_key(&change.id, change.occurrence),
            op: EditOp::Insert(blake3::hash(&bytes)),
        });
        out.push(Piece::Bytes(bytes));
    }
    Ok(out)
}

/// The unit key of the item `id` at `occurrence`.
pub fn item_key(id: &[u8; 4], occurrence: u32) -> UnitKey {
    let mut key = key(ILST_PATH, id);
    key.occurrence = occurrence;
    key
}

// The fourcc id of an item keyed by one; None for a freeform item keyed by its mean and name.
fn short_id(item: &Node) -> Option<[u8; 4]> {
    item.unit()
        .and_then(|u| u.key.id.as_slice().try_into().ok())
}

// Inserts must be the next occurrences of their id, removals the last ones, and one id is not both
// removed and added in one change.
fn check_runs(
    named: &BTreeMap<([u8; 4], u32), &ItemEdit>,
    count: &BTreeMap<[u8; 4], u32>,
) -> Result<(), TagsError> {
    let mut by_id: BTreeMap<[u8; 4], Vec<(u32, &ItemEdit)>> = BTreeMap::new();
    for (&(id, occurrence), &edit) in named {
        by_id.entry(id).or_default().push((occurrence, edit));
    }
    for (id, changes) in by_id {
        let have = count.get(&id).copied().unwrap_or(0);
        let removed = changes
            .iter()
            .filter(|(_, e)| matches!(e, ItemEdit::Remove))
            .count() as u32;
        let added: Vec<u32> = changes
            .iter()
            .map(|(n, _)| *n)
            .filter(|&n| n >= have)
            .collect();
        if removed > 0 && !added.is_empty() {
            return Err(change_error("an atom removed and added in one change"));
        }
        if added.iter().copied().ne(have..have + added.len() as u32) {
            return Err(change_error("a new atom must follow the last of its id"));
        }
        let removes_early = changes
            .iter()
            .any(|(n, e)| matches!(e, ItemEdit::Remove) && *n < have.saturating_sub(removed));
        if removes_early {
            return Err(change_error("an atom removed before the last of its id"));
        }
        if changes
            .iter()
            .any(|(n, e)| matches!(e, ItemEdit::Remove) && *n >= have)
        {
            return Err(change_error("a removal of an atom the tag does not hold"));
        }
    }
    Ok(())
}

// The item rewritten with `edit`: its children kept in order, with the run of `data` boxes replaced
// at the place of the first one.
fn edited<R: Read + Seek>(
    reader: &mut R,
    item: &Node,
    edit: &ItemEdit,
) -> Result<Vec<u8>, TagsError> {
    if item.form != Form::Short {
        return Err(TagsError::Layout(
            "an edited atom with a 64-bit size".to_string(),
        ));
    }
    let mut bytes = vec![0u8; item.len() as usize];
    read_at(reader, item.range.start, &mut bytes)?;
    let children = children(&bytes[8..])?;
    let first = children
        .iter()
        .find(|c| &c[4..8] == b"data")
        .ok_or_else(|| change_error("an atom with no data box"))?;
    if first.len() < 16 {
        return Err(TagsError::Layout("a data box too short".to_string()));
    }
    let head: [u8; 8] = first[8..16].try_into().expect("eight bytes");
    let datas = data_boxes(&head, &first[16..], edit)?;

    let mut body = Vec::new();
    let mut placed = false;
    for child in &children {
        match &child[4..8] == b"data" {
            true if !placed => {
                placed = true;
                datas.iter().for_each(|d| body.extend_from_slice(d));
            }
            true => {}
            false => body.extend_from_slice(child),
        }
    }
    atom(&item.fourcc, &body)
}

// A new item `id` holding `edit`.
fn fresh(id: &[u8; 4], edit: &ItemEdit) -> Result<Vec<u8>, TagsError> {
    let (kind, old): (u32, Vec<u8>) = match edit {
        ItemEdit::Raw(raw) => return Ok(raw.clone()),
        ItemEdit::Text(_) => (UTF8, Vec::new()),
        ItemEdit::Integer { width, .. } => (SIGNED, vec![0; usize::from(*width)]),
        ItemEdit::Pair { .. } => {
            let n = if id == b"trkn" { 8 } else { 6 };
            (IMPLICIT, vec![0; n])
        }
        ItemEdit::Remove => return Err(change_error("a removal of an atom the tag does not hold")),
    };
    let mut head = [0u8; 8];
    head[..4].copy_from_slice(&kind.to_be_bytes());
    let datas = data_boxes(&head, &old, edit)?;
    atom(id, &datas.concat())
}

// The `data` boxes that hold `edit`, each with the type and locale `head`; `old` is the value it
// replaces, whose width and spare bytes a number keeps.
fn data_boxes(head: &[u8; 8], old: &[u8], edit: &ItemEdit) -> Result<Vec<Vec<u8>>, TagsError> {
    let kind = u32::from_be_bytes(head[..4].try_into().unwrap());
    let values: Vec<Vec<u8>> = match edit {
        ItemEdit::Text(values) => {
            let encode = |v: &String| match kind {
                UTF8 => Ok(v.as_bytes().to_vec()),
                UTF16 => Ok(v.encode_utf16().flat_map(u16::to_be_bytes).collect()),
                _ => Err(change_error("not a text atom")),
            };
            values.iter().map(encode).collect::<Result<_, _>>()?
        }
        ItemEdit::Integer { value, .. } => vec![integer(kind, old.len(), *value)?],
        ItemEdit::Pair { number, total } => {
            if kind != IMPLICIT || old.len() < 6 {
                return Err(change_error("not a number pair atom"));
            }
            let mut value = old.to_vec();
            value[2..4].copy_from_slice(&number.to_be_bytes());
            value[4..6].copy_from_slice(&total.to_be_bytes());
            vec![value]
        }
        ItemEdit::Raw(_) | ItemEdit::Remove => Vec::new(),
    };
    if values.is_empty() {
        return Err(change_error("no value to write"));
    }
    values
        .iter()
        .map(|v| atom(b"data", &[&head[..], v].concat()))
        .collect()
}

// `value` as a big-endian integer of the stored `width`, signed or unsigned as `kind` says.
fn integer(kind: u32, width: usize, value: i64) -> Result<Vec<u8>, TagsError> {
    let bits = (width * 8) as u32;
    let fits = match (kind, width) {
        (_, 0 | 3 | 5..=7) | (_, 9..) => return Err(change_error("an integer of an odd width")),
        (SIGNED, 8) => true,
        (SIGNED, _) => {
            let half = 1i64 << (bits - 1);
            (-half..half).contains(&value)
        }
        (UNSIGNED, 8) => value >= 0,
        (UNSIGNED, _) => (0..1i64 << bits).contains(&value),
        _ => return Err(change_error("not an integer atom")),
    };
    if !fits {
        return Err(change_error("a value wider than its atom"));
    }
    Ok(value.to_be_bytes()[8 - width..].to_vec())
}

// The child boxes that tile an item's body, each as its bytes.
fn children(body: &[u8]) -> Result<Vec<&[u8]>, TagsError> {
    let mut out = Vec::new();
    let mut at = 0;
    while at < body.len() {
        let rest = &body[at..];
        if rest.len() < 8 {
            return Err(TagsError::Layout("stray bytes in an atom".to_string()));
        }
        let size = u32::from_be_bytes(rest[..4].try_into().unwrap()) as usize;
        if size < 8 || size > rest.len() {
            return Err(TagsError::Layout("a box size in an atom".to_string()));
        }
        out.push(&rest[..size]);
        at += size;
    }
    Ok(out)
}

/// A box of type `fourcc` around `body`, with a 32-bit size.
pub fn atom(fourcc: &[u8; 4], body: &[u8]) -> Result<Vec<u8>, TagsError> {
    let size = u32::try_from(body.len() + 8)
        .map_err(|_| TagsError::Layout("a box too large".to_string()))?;
    let mut out = size.to_be_bytes().to_vec();
    out.extend_from_slice(fourcc);
    out.extend_from_slice(body);
    Ok(out)
}

fn change_error(detail: &str) -> TagsError {
    TagsError::Change(detail.to_string())
}
