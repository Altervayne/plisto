/*
 * The iTunes item side of the stamp: managed items read from their `data` boxes, and the item
 * changes for a list of edits.
 */

// -- Library Imports --
use std::io::{Read, Seek};

use lofty::id3::v1::GENRES;

// -- Local Imports --
use super::{key_bytes, key_of, latin1, Entry, Next, Op, Rec, Store, TagKind};
use crate::file_writes::container::mp4::ilst::{ItemChange, ItemEdit};
use crate::file_writes::container::mp4::Node;
use crate::file_writes::stamp::{read_range, FileSkip};

const DATA_UTF8: u32 = 1;
const DATA_UTF16: u32 = 2;
const DATA_IMPLICIT: u32 = 0;

/// The managed items of an `ilst`. `trkn` and `disk` read as "number/total" (the number alone when
/// the total is 0), and a numeric `gnre` as the name it indexes.
pub(in crate::file_writes::stamp) fn ilst_store<R: Read + Seek>(
    reader: &mut R,
    ilst: &Node,
) -> Result<(Store, Vec<Rec>), FileSkip> {
    let mut store = Store::empty(TagKind::Ilst);
    let mut recs = Vec::new();
    for item in ilst.children() {
        let Some(unit) = item.unit() else {
            continue;
        };
        if unit.key.id.len() != 4 {
            continue;
        }
        let Some(key) = key_of(TagKind::Ilst, &latin1(&unit.key.id)) else {
            continue;
        };
        let bytes = read_range(reader, item.range.start, item.range.end)?;
        let values = boxes(bytes.get(item.header as usize..).unwrap_or_default())
            .into_iter()
            .filter(|b| b.len() >= 16 && &b[4..8] == b"data")
            .filter_map(|b| {
                item_value(key, u32::from_be_bytes(b[8..12].try_into().ok()?), &b[16..])
            })
            .collect();
        store.entries.push(Entry { key, values });
        recs.push(Rec::new(&unit.key.id, unit.key.occurrence));
    }
    Ok((store, recs))
}

// The child boxes that tile `body`, as far as they read.
fn boxes(body: &[u8]) -> Vec<&[u8]> {
    let mut out = Vec::new();
    let mut at = 0;
    while body.len() - at >= 8 {
        let size = u32::from_be_bytes(body[at..at + 4].try_into().unwrap()) as usize;
        if size < 8 || size > body.len() - at {
            break;
        }
        out.push(&body[at..at + size]);
        at += size;
    }
    out
}

fn item_value(key: &str, kind: u32, value: &[u8]) -> Option<String> {
    let be16 = |at: usize| {
        value
            .get(at..at + 2)
            .map(|b| u16::from_be_bytes([b[0], b[1]]))
    };
    match (key, kind) {
        ("trkn" | "disk", DATA_IMPLICIT) => {
            let (number, total) = (be16(2)?, be16(4)?);
            Some(match total {
                0 => number.to_string(),
                _ => format!("{number}/{total}"),
            })
        }
        ("gnre", _) => GENRES
            .get(usize::from(be16(0)?).checked_sub(1)?)
            .map(|g| g.to_string()),
        (_, DATA_UTF8) => Some(String::from_utf8_lossy(value).into_owned()),
        (_, DATA_UTF16) => {
            let units: Vec<u16> = value
                .as_chunks::<2>()
                .0
                .iter()
                .map(|&p| u16::from_be_bytes(p))
                .collect();
            Some(String::from_utf16_lossy(&units))
        }
        _ => None,
    }
}

/// The item changes for `ops`. `trkn` and `disk` are written as a number and total pair.
pub(in crate::file_writes::stamp) fn ilst_edits(
    recs: &[Rec],
    ops: &[Op],
) -> Result<Vec<ItemChange>, String> {
    let mut next = Next::new(recs);
    let edit = |id: &[u8], values: &[String]| -> Result<ItemEdit, String> {
        match id {
            b"trkn" | b"disk" => pair(values.first().map_or("", String::as_str)),
            _ => Ok(ItemEdit::Text(values.to_vec())),
        }
    };
    let mut out = Vec::new();
    for op in ops {
        let change = match op {
            Op::Set(i, values) => ItemChange {
                id: recs[*i].id[..4].try_into().expect("a fourcc"),
                occurrence: recs[*i].occurrence,
                edit: edit(&recs[*i].id, values)?,
            },
            Op::Add(key, values) => {
                let id = key_bytes(key);
                ItemChange {
                    id: id[..4].try_into().expect("a fourcc"),
                    occurrence: next.take(&id),
                    edit: edit(&id, values)?,
                }
            }
            Op::Remove(i) => ItemChange {
                id: recs[*i].id[..4].try_into().expect("a fourcc"),
                occurrence: recs[*i].occurrence,
                edit: ItemEdit::Remove,
            },
        };
        out.push(change);
    }
    Ok(out)
}

// "4/12" as a pair; MP4 stores each as a 16-bit number.
fn pair(value: &str) -> Result<ItemEdit, String> {
    let (number, total) = value.split_once('/').unwrap_or((value, "0"));
    let part = |s: &str| {
        s.trim()
            .parse::<u16>()
            .map_err(|_| format!("{value} does not fit a 16-bit number pair"))
    };
    Ok(ItemEdit::Pair {
        number: part(number)?,
        total: part(total).unwrap_or(0),
    })
}
