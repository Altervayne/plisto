/*
 * The LIST/INFO rebuild: the pieces of a new INFO list from a walked one and a list of subchunk
 * changes. Untouched subchunks are copied as stored, pad byte included; an edited one is written
 * as an ASCII string with its null and a pad byte when its size is odd; new ones follow the last.
 * INFO is a mirror of the main tag, so a value it cannot hold in printable ASCII is not written
 * there (see `holds`). Removing a subchunk other than the last of its id would renumber the ones
 * after it, so it is refused, as is removing and adding one id in a single change.
 */

// -- Library Imports --
use std::collections::{BTreeMap, BTreeSet};

// -- Local Imports --
use super::{chunk_header, key, Info, CHUNK_HEADER_LEN, INFO_PATH, LIST_HEADER_FIELD, PAD_FIELD};
use crate::file_writes::container::id3v2::rebuild::{push, RebuildError};
use crate::file_writes::container::{Derived, Edit, EditOp, Piece};

/// What a change does to its subchunk.
#[derive(Debug, Clone, PartialEq, Eq)]
pub enum InfoEdit {
    /// Sets the subchunk's string.
    Text(String),
    /// Writes a whole subchunk, header included and pad byte excluded, from stored bytes.
    Raw(Vec<u8>),
    Remove,
}

/// A change to the subchunk `id` at `occurrence`. An occurrence past the subchunks of that id adds
/// a new one, and must be the next one.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct InfoChange {
    pub id: [u8; 4],
    pub occurrence: u32,
    pub edit: InfoEdit,
}

/// The new LIST/INFO chunk, for the container's plan.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct RebuiltInfo {
    pub pieces: Vec<Piece>,
    pub edits: Vec<Edit>,
    /// The list header and the pad bytes written new, as ranges of the output.
    pub derived: Vec<Derived>,
    pub len: u64,
}

/// Whether INFO can hold `value`: printable ASCII, with no null.
pub fn holds(value: &str) -> bool {
    value.bytes().all(|b| (0x20..=0x7E).contains(&b))
}

/// Rebuilds `info`, or a new list when there is none, with `changes` for an output where the list
/// starts at `out_at`. Every text change must be one INFO holds.
pub fn rebuild_info(
    info: Option<&Info>,
    changes: &[InfoChange],
    out_at: u64,
) -> Result<RebuiltInfo, RebuildError> {
    let empty = Info {
        subchunks: Vec::new(),
    };
    let info = info.unwrap_or(&empty);
    let (edits, inserts) = sort_changes(info, changes)?;

    let mut pieces = vec![Piece::Bytes(Vec::new())];
    let mut out_edits = Vec::new();
    let mut derived = Vec::new();
    let mut out = out_at + super::LIST_HEADER_LEN;
    for sub in &info.subchunks {
        let id = sub_id(&sub.unit.key.id);
        let Some(edit) = edits.get(&(id, sub.unit.key.occurrence)) else {
            let end = sub.unit.range.end + u64::from(sub.padded);
            out += end - sub.unit.range.start;
            push(&mut pieces, Piece::Copy(sub.unit.range.start..end));
            continue;
        };
        let bytes = match edit {
            InfoEdit::Remove => {
                out_edits.push(Edit {
                    key: sub.unit.key.clone(),
                    op: EditOp::Remove,
                });
                continue;
            }
            InfoEdit::Raw(raw) => raw.clone(),
            InfoEdit::Text(value) => text_subchunk(id, value)?,
        };
        out_edits.push(Edit {
            key: sub.unit.key.clone(),
            op: EditOp::Replace(blake3::hash(&bytes)),
        });
        put_padded(&mut pieces, &mut derived, &mut out, bytes);
    }
    for change in inserts {
        let bytes = match &change.edit {
            InfoEdit::Raw(raw) => raw.clone(),
            InfoEdit::Text(value) => text_subchunk(change.id, value)?,
            InfoEdit::Remove => unreachable!("sort_changes refuses removing a missing subchunk"),
        };
        out_edits.push(Edit {
            key: key(INFO_PATH, &change.id, change.occurrence),
            op: EditOp::Insert(blake3::hash(&bytes)),
        });
        put_padded(&mut pieces, &mut derived, &mut out, bytes);
    }

    let len = out - out_at;
    let mut header = chunk_header(b"LIST", len - CHUNK_HEADER_LEN)
        .ok_or_else(|| layout("the info list is too large"))?
        .to_vec();
    header.extend_from_slice(b"INFO");
    pieces[0] = Piece::Bytes(header);
    derived.insert(
        0,
        Derived {
            field: LIST_HEADER_FIELD,
            range: out_at..out_at + super::LIST_HEADER_LEN,
        },
    );
    Ok(RebuiltInfo {
        pieces,
        edits: out_edits,
        derived,
        len,
    })
}

// A subchunk id and occurrence, the key a change names a subchunk by.
type Slot = ([u8; 4], u32);

fn sub_id(id: &[u8]) -> [u8; 4] {
    [id[0], id[1], id[2], id[3]]
}

// Splits the changes into edits of existing subchunks and new subchunks in order, refusing any
// that does not fit the list.
fn sort_changes<'a>(
    info: &Info,
    changes: &'a [InfoChange],
) -> Result<(BTreeMap<Slot, &'a InfoEdit>, Vec<&'a InfoChange>), RebuildError> {
    let mut count: BTreeMap<[u8; 4], u32> = BTreeMap::new();
    for sub in &info.subchunks {
        *count.entry(sub_id(&sub.unit.key.id)).or_default() += 1;
    }
    let mut next = count.clone();
    let mut edits = BTreeMap::new();
    let mut inserts = Vec::new();
    let (mut removed, mut added) = (BTreeSet::new(), BTreeSet::new());
    for change in changes {
        let id = change.id;
        let name = format!("{}#{}", String::from_utf8_lossy(&id), change.occurrence);
        if !id
            .iter()
            .all(|b| b.is_ascii_uppercase() || b.is_ascii_digit())
        {
            return Err(refuse(format!("{name} is not an info id")));
        }
        check_edit(change, &name)?;
        let have = count.get(&id).copied().unwrap_or(0);
        if change.occurrence < have {
            if change.edit == InfoEdit::Remove {
                if change.occurrence + 1 != have {
                    return Err(refuse(format!(
                        "removing {name} renumbers the subchunks after it"
                    )));
                }
                removed.insert(id);
            }
            if edits
                .insert((id, change.occurrence), &change.edit)
                .is_some()
            {
                return Err(refuse(format!("two changes name {name}")));
            }
            continue;
        }
        if change.edit == InfoEdit::Remove {
            return Err(refuse(format!("{name} is not in the list")));
        }
        let slot = next.entry(id).or_insert(have);
        if change.occurrence != *slot {
            return Err(refuse(format!("{name} is not the next subchunk of its id")));
        }
        *slot += 1;
        added.insert(id);
        inserts.push(change);
    }
    if let Some(id) = removed.intersection(&added).next() {
        let id = String::from_utf8_lossy(id).into_owned();
        return Err(refuse(format!("{id} is both removed and added")));
    }
    Ok((edits, inserts))
}

fn check_edit(change: &InfoChange, name: &str) -> Result<(), RebuildError> {
    match &change.edit {
        InfoEdit::Remove => Ok(()),
        InfoEdit::Text(value) if holds(value) => Ok(()),
        InfoEdit::Text(_) => Err(refuse(format!("{name} cannot hold the value in ascii"))),
        InfoEdit::Raw(raw) => {
            let fits = raw.len() as u64 >= CHUNK_HEADER_LEN
                && raw[..4] == change.id
                && u64::from(u32::from_le_bytes([raw[4], raw[5], raw[6], raw[7]]))
                    == raw.len() as u64 - CHUNK_HEADER_LEN;
            match fits {
                true => Ok(()),
                false => Err(refuse(format!(
                    "the bytes for {name} are not that subchunk"
                ))),
            }
        }
    }
}

// A subchunk holding `value` and its null, without the pad byte.
fn text_subchunk(id: [u8; 4], value: &str) -> Result<Vec<u8>, RebuildError> {
    let header =
        chunk_header(&id, value.len() as u64 + 1).ok_or_else(|| layout("a value is too large"))?;
    let mut out = header.to_vec();
    out.extend_from_slice(value.as_bytes());
    out.push(0);
    Ok(out)
}

// Writes a new subchunk at output offset `out`, then its pad byte when its size is odd.
fn put_padded(pieces: &mut Vec<Piece>, derived: &mut Vec<Derived>, out: &mut u64, bytes: Vec<u8>) {
    *out += bytes.len() as u64;
    let padded = bytes.len() % 2 == 1;
    pieces.push(Piece::Bytes(bytes));
    if padded {
        derived.push(Derived {
            field: PAD_FIELD,
            range: *out..*out + 1,
        });
        pieces.push(Piece::Bytes(vec![0]));
        *out += 1;
    }
}

fn layout(detail: impl Into<String>) -> RebuildError {
    RebuildError::Layout(detail.into())
}

fn refuse(detail: impl Into<String>) -> RebuildError {
    RebuildError::Change(detail.into())
}
