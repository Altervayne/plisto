/*
 * The ID3v2 side of the stamp: managed frames read from their stored bytes, and the frame changes
 * for a list of edits. TCON genre codes, "(17)", "17" or "(RX)", read as the names they stand
 * for, so a file already holding the library's genre as a code is left alone. A TCON list is
 * null-separated in 2.3 as in 2.4.
 */

// -- Library Imports --
use std::io::{Read, Seek};

use lofty::id3::v1::GENRES;

// -- Local Imports --
use super::{key_bytes, key_of, latin1, Entry, Next, Op, Rec, Store, TagKind};
use crate::file_writes::container::id3v2::frame::{frame_bytes, pick_encoding, text_body};
use crate::file_writes::container::id3v2::frame::{LATIN1, UTF16, UTF16BE, UTF8};
use crate::file_writes::container::id3v2::rebuild::{Change as FrameChange, FrameEdit};
use crate::file_writes::container::id3v2::{Tag, HEADER_LEN};
use crate::file_writes::stamp::{read_range, FileSkip};

/// The managed frames of an ID3v2 tag. A managed text frame stored compressed, encrypted or
/// unsynchronised cannot be read, so it refuses the file.
pub(in crate::file_writes::stamp) fn id3_store<R: Read + Seek>(
    reader: &mut R,
    tag: &Tag,
) -> Result<(Store, Vec<Rec>), FileSkip> {
    let kind = match tag.major {
        3 => TagKind::Id3v23,
        _ => TagKind::Id3v24,
    };
    let mut store = Store::empty(kind);
    let mut recs = Vec::new();
    for frame in &tag.frames {
        let id = frame.id();
        let id_str = latin1(&id);
        let txxx = &id == b"TXXX";
        if !txxx && key_of(kind, &id_str).is_none() {
            continue;
        }
        if frame.flags[1] != 0 {
            match txxx {
                true => continue,
                false => return Err(FileSkip::Layout(format!("{id_str} is stored encoded"))),
            }
        }
        let bytes = read_range(reader, frame.unit.range.start, frame.unit.range.end)?;
        let body = &bytes[HEADER_LEN as usize..];
        let Some((&encoding, text)) = body.split_first() else {
            continue;
        };
        let mut values = id3_text(encoding, text)
            .ok_or_else(|| FileSkip::Layout(format!("{id_str} has an unknown encoding")))?;
        let mut rec = Rec::new(&id, frame.unit.key.occurrence);
        rec.status = frame.flags[0];
        let key = match txxx {
            true => {
                let description = match values.is_empty() {
                    true => String::new(),
                    false => values.remove(0),
                };
                let Some(key) = key_of(kind, &format!("TXXX:{description}")) else {
                    continue;
                };
                rec.txxx = Some((encoding, description));
                key
            }
            false => key_of(kind, &id_str).expect("checked above"),
        };
        if key == "TCON" {
            values = tcon_genres(&values);
        }
        store.entries.push(Entry { key, values });
        recs.push(rec);
    }
    Ok((store, recs))
}

// The genres of a TCON list as the scan reads them: a parenthesis opens a code only in the last
// value, and is text in the others.
fn tcon_genres(values: &[String]) -> Vec<String> {
    let last = values.len().saturating_sub(1);
    values
        .iter()
        .enumerate()
        .flat_map(|(i, v)| match i < last && v.starts_with('(') {
            true => vec![v.clone()],
            false => genre_names(v),
        })
        .collect()
}

// The values a frame is written with. A last TCON value in parentheses gets one more, so that the
// scan reads it as text and not as a genre code.
fn frame_values(id: &[u8; 4], values: &[String]) -> Vec<String> {
    let mut values = values.to_vec();
    if let (b"TCON", Some(last)) = (id, values.last_mut()) {
        if last.starts_with('(') && last.find(')') == Some(last.len() - 1) {
            last.insert(0, '(');
        }
    }
    values
}

/// The genres a TCON value stands for. A value of codes, "(17)", "17" or "(17)(18)", reads as the
/// names they index, "(RX)" and "(CR)" as Remix and Cover; text after the codes is the genre
/// itself, and "((" opens a literal parenthesis. Anything else reads as stored.
pub(in crate::file_writes::stamp) fn genre_names(value: &str) -> Vec<String> {
    let name = |code: &str| match code {
        "RX" => Some("Remix".to_string()),
        "CR" => Some("Cover".to_string()),
        _ => GENRES
            .get(code.parse::<usize>().ok()?)
            .map(|g| g.to_string()),
    };
    let trimmed = value.trim();
    if !trimmed.is_empty() && trimmed.bytes().all(|b| b.is_ascii_digit()) {
        return vec![name(trimmed).unwrap_or_else(|| value.to_string())];
    }
    let mut names = Vec::new();
    let mut rest = trimmed;
    while let Some(after) = rest.strip_prefix('(').filter(|r| !r.starts_with('(')) {
        let Some((code, tail)) = after.split_once(')') else {
            break;
        };
        let Some(genre) = name(code) else {
            break;
        };
        names.push(genre);
        rest = tail;
    }
    let text = rest
        .strip_prefix('(')
        .filter(|r| r.starts_with('('))
        .unwrap_or(rest);
    match (names.is_empty(), text.is_empty()) {
        (true, _) => match trimmed.strip_prefix("((").filter(|l| l.contains(')')) {
            Some(literal) => vec![format!("({literal}")],
            None => vec![value.to_string()],
        },
        (false, true) => names,
        (false, false) => vec![text.to_string()],
    }
}

// The values of a text frame body after its encoding byte, split at the encoding's null, with the
// trailing terminators dropped. None for an encoding byte ID3v2 does not define.
fn id3_text(encoding: u8, text: &[u8]) -> Option<Vec<String>> {
    let mut values: Vec<String> = match encoding {
        LATIN1 => text.split(|&b| b == 0).map(latin1).collect(),
        UTF8 => text
            .split(|&b| b == 0)
            .map(|v| String::from_utf8_lossy(v).into_owned())
            .collect(),
        UTF16 | UTF16BE => {
            let units: Vec<u16> = text
                .as_chunks::<2>()
                .0
                .iter()
                .map(|&p| u16::from_be_bytes(p))
                .collect();
            units
                .split(|&u| u == 0)
                .map(|v| utf16(v, encoding == UTF16BE))
                .collect()
        }
        _ => return None,
    };
    while values.last().is_some_and(String::is_empty) {
        values.pop();
    }
    Some(values)
}

// One UTF-16 value whose units were read big-endian; a byte order mark at its start decides its
// own order.
fn utf16(units: &[u16], big_endian: bool) -> String {
    let (units, swap) = match units.first() {
        Some(0xFEFF) => (&units[1..], false),
        Some(0xFFFE) => (&units[1..], true),
        // Without a mark, UTF-16 with BOM is read as little-endian, as Windows writers store it.
        _ => (units, !big_endian),
    };
    let units: Vec<u16> = units
        .iter()
        .map(|&u| if swap { u.swap_bytes() } else { u })
        .collect();
    String::from_utf16_lossy(&units)
}

/// The frame changes for `ops` on a tag walked as `tag`, whose managed frames are `recs`. A TXXX
/// frame is written whole, keeping its description and, where it can, its encoding.
pub(in crate::file_writes::stamp) fn id3_edits(
    tag: &Tag,
    recs: &[Rec],
    ops: &[Op],
) -> Result<Vec<FrameChange>, String> {
    let mut next = Next::new(
        &tag.frames
            .iter()
            .map(|f| Rec::new(&f.id(), f.unit.key.occurrence))
            .collect::<Vec<_>>(),
    );
    let mut out = Vec::new();
    for op in ops {
        let change = match op {
            Op::Set(i, values) => {
                let rec = &recs[*i];
                let id: [u8; 4] = rec.id[..4].try_into().expect("a frame id");
                let edit = match &rec.txxx {
                    Some((encoding, description)) => {
                        let all: Vec<String> = std::iter::once(description.clone())
                            .chain(values.iter().cloned())
                            .collect();
                        let encoding = pick_encoding(tag.major, Some(*encoding), &all);
                        let body = text_body(encoding, &all);
                        FrameEdit::Raw(
                            frame_bytes(id, rec.status, tag.sizes, &body)
                                .ok_or("a frame is too large")?,
                        )
                    }
                    None => FrameEdit::Text(frame_values(&id, values)),
                };
                FrameChange {
                    id,
                    occurrence: rec.occurrence,
                    edit,
                }
            }
            Op::Add(key, values) => {
                let id: [u8; 4] = key_bytes(key)[..4].try_into().expect("a frame id");
                FrameChange {
                    id,
                    occurrence: next.take(&id),
                    edit: FrameEdit::Text(frame_values(&id, values)),
                }
            }
            Op::Remove(i) => FrameChange {
                id: recs[*i].id[..4].try_into().expect("a frame id"),
                occurrence: recs[*i].occurrence,
                edit: FrameEdit::Remove,
            },
        };
        out.push(change);
    }
    Ok(out)
}
