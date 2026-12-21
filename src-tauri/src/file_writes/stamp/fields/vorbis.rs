/*
 * The Vorbis comment side of the stamp: managed entries read from their stored bytes, one value
 * each, and the comment changes for a list of edits.
 */

// -- Library Imports --
use std::io::{Read, Seek};

// -- Local Imports --
use super::{key_of, latin1, Entry, Next, Op, Rec, Store, TagKind};
use crate::file_writes::container::vorbis::{Change as CommentChange, Comment, CommentEdit, RAW};
use crate::file_writes::stamp::{read_range, FileSkip};

/// The managed entries of a Vorbis comment. An entry whose value is not UTF-8 reads with its
/// invalid bytes replaced, so it compares as different and is rewritten only if its field changes.
pub(in crate::file_writes::stamp) fn vorbis_store<R: Read + Seek>(
    reader: &mut R,
    comment: &Comment,
) -> Result<(Store, Vec<Rec>), FileSkip> {
    let mut store = Store::empty(TagKind::Vorbis);
    let mut recs = Vec::new();
    for unit in &comment.entries {
        if unit.key.id == RAW {
            continue;
        }
        let Some(key) = key_of(TagKind::Vorbis, &latin1(&unit.key.id)) else {
            continue;
        };
        let bytes = read_range(reader, unit.range.start, unit.range.end)?;
        let value = bytes.get(4 + unit.key.id.len() + 1..).unwrap_or_default();
        store.entries.push(Entry {
            key,
            values: vec![String::from_utf8_lossy(value).into_owned()],
        });
        recs.push(Rec::new(&unit.key.id, unit.key.occurrence));
    }
    Ok((store, recs))
}

/// The comment changes for `ops`. A new entry takes the spelling the comment already uses for its
/// key, else the table's.
pub(in crate::file_writes::stamp) fn vorbis_edits(
    store: &Store,
    recs: &[Rec],
    ops: &[Op],
) -> Vec<CommentChange> {
    let mut next = Next::new(recs);
    let mut out = Vec::new();
    for op in ops {
        match op {
            Op::Set(i, values) => out.push(CommentChange {
                key: recs[*i].id.clone(),
                occurrence: recs[*i].occurrence,
                edit: CommentEdit::Text(values.first().cloned().unwrap_or_default()),
            }),
            Op::Add(key, values) => {
                let spelling = store
                    .entries
                    .iter()
                    .position(|e| e.key == *key)
                    .map_or_else(|| key.as_bytes().to_vec(), |i| recs[i].id.clone());
                for value in values {
                    out.push(CommentChange {
                        key: spelling.clone(),
                        occurrence: next.take(&spelling),
                        edit: CommentEdit::Text(value.clone()),
                    });
                }
            }
            Op::Remove(i) => out.push(CommentChange {
                key: recs[*i].id.clone(),
                occurrence: recs[*i].occurrence,
                edit: CommentEdit::Remove,
            }),
        }
    }
    out
}
