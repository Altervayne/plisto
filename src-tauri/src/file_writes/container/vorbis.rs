/*
 * The Vorbis comment walker and rebuild. A comment is a vendor string, an entry count and the
 * entries, each stored as a little-endian length and its bytes. The vendor and every entry are
 * units, hashed as stored with their length; the count is a derived field. An entry is keyed by
 * its key exactly as stored, case included, and its index among the entries of that key. An entry
 * with no `=`, or whose key holds a byte a key cannot, is kept raw under one shared id. The rebuild
 * copies untouched units as stored and writes new entries after the last one. Entries of a key are
 * removed only from the end of their run, since removing an earlier one would renumber the ones
 * after it, and removing and adding one key in a single change is refused.
 */

// -- Library Imports --
use std::collections::{BTreeMap, BTreeSet};
use std::io::{Read, Seek, SeekFrom};
use std::ops::Range;

// -- Local Imports --
use super::hash::hash_range;
use super::id3v2::rebuild::{push, RebuildError, Rebuilt};
use super::pace::Pace;
use super::{Derived, Edit, EditOp, Layout, Piece, Unit, UnitKey};
use crate::file_writes::verify::WalkError;

/// The container path of the vendor string and the entries.
pub const PATH: &str = "vorbis";

/// The unit id of the vendor string, which no key can equal.
pub const VENDOR: &[u8] = b"=vendor";

/// The unit id of every entry kept raw.
pub const RAW: &[u8] = b"=raw";

/// The derived field of the entry count.
pub const COUNT_FIELD: &str = "vorbis count";

/// The vendor string a new comment gets.
pub const NEW_VENDOR: &[u8] = b"Plisto";

// How far into an entry its key is looked for; a longer key leaves the entry raw.
const KEY_SCAN: u64 = 256;

/// A walked comment. Every range lies inside the block that holds it.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct Comment {
    pub vendor: Unit,
    pub count: Range<u64>,
    pub entries: Vec<Unit>,
}

impl Comment {
    /// Adds the comment's units and its count to `layout`, in file order.
    pub fn add_to(&self, layout: &mut Layout) {
        layout.units.push(self.vendor.clone());
        layout.derived.push(Derived {
            field: COUNT_FIELD,
            range: self.count.clone(),
        });
        layout.units.extend(self.entries.iter().cloned());
    }
}

/// What a change does to its entry.
#[derive(Debug, Clone, PartialEq, Eq)]
pub enum CommentEdit {
    /// Sets the entry's value; the key stays as stored.
    Text(String),
    /// Writes a whole entry, length included, from stored bytes, as an undo puts one back.
    Raw(Vec<u8>),
    Remove,
}

/// A change to the entry of `key` at `occurrence`. `key` is as stored, or `RAW`. An occurrence past
/// the entries of that key adds a new one, and must be the next one.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct Change {
    pub key: Vec<u8>,
    pub occurrence: u32,
    pub edit: CommentEdit,
}

/// Walks the comment that fills `body` exactly.
pub fn walk_comment<R: Read + Seek>(
    reader: &mut R,
    body: Range<u64>,
    pace: &mut Pace,
) -> Result<Comment, WalkError> {
    let vendor_range = field(reader, body.start, body.end)?;
    let vendor = Unit {
        key: key(VENDOR, 0),
        range: vendor_range.clone(),
        blake3: hash_range::<_, WalkError>(reader, vendor_range.clone(), pace)?,
    };
    let count = vendor_range.end..vendor_range.end + 4;
    if count.end > body.end {
        return Err(unparsed("short comment count"));
    }
    let n = le32_at(reader, count.start)?;

    let mut seen: BTreeMap<Vec<u8>, u32> = BTreeMap::new();
    let mut entries = Vec::new();
    let mut at = count.end;
    for _ in 0..n {
        let range = field(reader, at, body.end)?;
        let mut head = vec![0u8; (range.end - range.start - 4).min(KEY_SCAN) as usize];
        read_at(reader, range.start + 4, &mut head)?;
        let id = entry_id(&head).to_vec();
        let occurrence = seen.entry(id.clone()).or_default();
        entries.push(Unit {
            key: key(&id, *occurrence),
            range: range.clone(),
            blake3: hash_range::<_, WalkError>(reader, range.clone(), pace)?,
        });
        *occurrence += 1;
        at = range.end;
    }
    if at != body.end {
        return Err(unparsed("bytes after the last comment"));
    }
    Ok(Comment {
        vendor,
        count,
        entries,
    })
}

/// The unit key of the entry `id` at `occurrence`.
pub fn key(id: &[u8], occurrence: u32) -> UnitKey {
    UnitKey {
        path: PATH.to_string(),
        id: id.to_vec(),
        occurrence,
    }
}

/// Whether `key` is a comment key: printable ASCII from 0x20 to 0x7D, not `=`, and not empty.
pub fn is_key(key: &[u8]) -> bool {
    !key.is_empty() && key.iter().all(|&b| (0x20..=0x7D).contains(&b) && b != b'=')
}

/// The id of an entry from its first bytes after the length: its key, or `RAW`.
pub fn entry_id(head: &[u8]) -> &[u8] {
    match head.iter().position(|&b| b == b'=') {
        Some(at) if is_key(&head[..at]) => &head[..at],
        _ => RAW,
    }
}

/// An entry of `key` and `value`, length included; None when it does not fit 32 bits.
pub fn entry_bytes(key: &[u8], value: &str) -> Option<Vec<u8>> {
    let len = u32::try_from(key.len() + 1 + value.len()).ok()?;
    let mut out = len.to_le_bytes().to_vec();
    out.extend_from_slice(key);
    out.push(b'=');
    out.extend_from_slice(value.as_bytes());
    Some(out)
}

/// Rebuilds `comment`, or a new one with the vendor `NEW_VENDOR` when there is none, with `changes`
/// for an output where the comment starts at `out_at`. With no changes the output is the source
/// comment as it is.
pub fn rebuild(
    comment: Option<&Comment>,
    changes: &[Change],
    out_at: u64,
) -> Result<Rebuilt, RebuildError> {
    let empty = Vec::new();
    let entries = comment.map_or(&empty, |c| &c.entries);
    let (edits, inserts) = sort_changes(entries, changes)?;

    let mut pieces = Vec::new();
    let mut out_edits = Vec::new();
    match comment {
        Some(c) => push(&mut pieces, Piece::Copy(c.vendor.range.clone())),
        None => {
            let mut vendor = (NEW_VENDOR.len() as u32).to_le_bytes().to_vec();
            vendor.extend_from_slice(NEW_VENDOR);
            out_edits.push(Edit {
                key: key(VENDOR, 0),
                op: EditOp::Insert(blake3::hash(&vendor)),
            });
            pieces.push(Piece::Bytes(vendor));
        }
    }
    let count_at = out_at + pieces.iter().map(Piece::output_len).sum::<u64>();
    pieces.push(Piece::Bytes(Vec::new()));
    let count_piece = pieces.len() - 1;

    let mut n = 0u32;
    for entry in entries {
        let Some(edit) = edits.get(&(entry.key.id.clone(), entry.key.occurrence)) else {
            n += 1;
            push(&mut pieces, Piece::Copy(entry.range.clone()));
            continue;
        };
        let bytes = match edit {
            CommentEdit::Remove => {
                out_edits.push(Edit {
                    key: entry.key.clone(),
                    op: EditOp::Remove,
                });
                continue;
            }
            CommentEdit::Raw(raw) => raw.clone(),
            CommentEdit::Text(value) => {
                entry_bytes(&entry.key.id, value).ok_or_else(|| layout("an entry is too large"))?
            }
        };
        n += 1;
        out_edits.push(Edit {
            key: entry.key.clone(),
            op: EditOp::Replace(blake3::hash(&bytes)),
        });
        pieces.push(Piece::Bytes(bytes));
    }
    for change in inserts {
        let bytes = match &change.edit {
            CommentEdit::Raw(raw) => raw.clone(),
            CommentEdit::Text(value) => {
                entry_bytes(&change.key, value).ok_or_else(|| layout("an entry is too large"))?
            }
            CommentEdit::Remove => unreachable!("sort_changes refuses removing a missing entry"),
        };
        n += 1;
        out_edits.push(Edit {
            key: key(&change.key, change.occurrence),
            op: EditOp::Insert(blake3::hash(&bytes)),
        });
        pieces.push(Piece::Bytes(bytes));
    }
    pieces[count_piece] = Piece::Bytes(n.to_le_bytes().to_vec());

    let len = pieces.iter().map(Piece::output_len).sum();
    Ok(Rebuilt {
        pieces,
        edits: out_edits,
        derived: vec![Derived {
            field: COUNT_FIELD,
            range: count_at..count_at + 4,
        }],
        len,
    })
}

// An entry key and occurrence, the key a change names an entry by.
type Slot = (Vec<u8>, u32);

// Splits the changes into edits of existing entries and new entries in order, refusing any that
// does not fit the comment.
fn sort_changes<'a>(
    entries: &[Unit],
    changes: &'a [Change],
) -> Result<(BTreeMap<Slot, &'a CommentEdit>, Vec<&'a Change>), RebuildError> {
    let mut count: BTreeMap<&[u8], u32> = BTreeMap::new();
    for entry in entries {
        *count.entry(&entry.key.id).or_default() += 1;
    }
    let mut next = count.clone();
    let mut edits = BTreeMap::new();
    let mut inserts = Vec::new();
    let mut removed: BTreeMap<&[u8], Vec<u32>> = BTreeMap::new();
    let mut added = BTreeSet::new();
    for change in changes {
        let id = change.key.as_slice();
        let name = format!("{}#{}", String::from_utf8_lossy(id), change.occurrence);
        check_edit(change, &name)?;
        let have = count.get(id).copied().unwrap_or(0);
        if change.occurrence < have {
            if change.edit == CommentEdit::Remove {
                removed.entry(id).or_default().push(change.occurrence);
            }
            if edits
                .insert((id.to_vec(), change.occurrence), &change.edit)
                .is_some()
            {
                return Err(refuse(format!("two changes name {name}")));
            }
            continue;
        }
        if change.edit == CommentEdit::Remove {
            return Err(refuse(format!("{name} is not in the comment")));
        }
        let slot = next.entry(id).or_insert(have);
        if change.occurrence != *slot {
            return Err(refuse(format!("{name} is not the next entry of its key")));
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
                "removing {name} renumbers the entries after it"
            )));
        }
    }
    if let Some(id) = removed.keys().find(|id| added.contains(*id)) {
        let id = String::from_utf8_lossy(id).into_owned();
        return Err(refuse(format!("{id} is both removed and added")));
    }
    Ok((edits, inserts))
}

// Refuses a change whose key or bytes the comment cannot hold.
fn check_edit(change: &Change, name: &str) -> Result<(), RebuildError> {
    if change.key != RAW && !is_key(&change.key) {
        return Err(refuse(format!("{name} is not a comment key")));
    }
    match &change.edit {
        CommentEdit::Remove => Ok(()),
        CommentEdit::Text(_) if change.key == RAW => {
            Err(refuse(format!("{name} has no key to set a value under")))
        }
        CommentEdit::Text(_) => Ok(()),
        CommentEdit::Raw(raw) => {
            let fits = raw.len() >= 4
                && u64::from(u32::from_le_bytes([raw[0], raw[1], raw[2], raw[3]]))
                    == raw.len() as u64 - 4
                && entry_id(&raw[4..raw.len().min(4 + KEY_SCAN as usize)]) == change.key;
            match fits {
                true => Ok(()),
                false => Err(refuse(format!("the bytes for {name} are not that entry"))),
            }
        }
    }
}

// The range of the length-prefixed field at `at`, length included, which must end by `end`.
fn field<R: Read + Seek>(reader: &mut R, at: u64, end: u64) -> Result<Range<u64>, WalkError> {
    if end.saturating_sub(at) < 4 {
        return Err(unparsed("short comment length"));
    }
    let len = u64::from(le32_at(reader, at)?);
    if len > end - at - 4 {
        return Err(unparsed("comment runs past its block"));
    }
    Ok(at..at + 4 + len)
}

fn le32_at<R: Read + Seek>(reader: &mut R, at: u64) -> std::io::Result<u32> {
    let mut bytes = [0u8; 4];
    read_at(reader, at, &mut bytes)?;
    Ok(u32::from_le_bytes(bytes))
}

fn read_at<R: Read + Seek>(reader: &mut R, at: u64, buf: &mut [u8]) -> std::io::Result<()> {
    reader.seek(SeekFrom::Start(at))?;
    reader.read_exact(buf)
}

fn unparsed(detail: impl Into<String>) -> WalkError {
    WalkError::Unparsed(detail.into())
}

fn layout(detail: impl Into<String>) -> RebuildError {
    RebuildError::Layout(detail.into())
}

fn refuse(detail: impl Into<String>) -> RebuildError {
    RebuildError::Change(detail.into())
}
