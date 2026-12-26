/*
 * The mirrors of a stamp: the RIFF INFO subchunks of a WAV, which get every field the library has a
 * value for, and the fixed ID3v1 tag of an MP3, edited only where it already holds a field.
 */

// -- Library Imports --
use std::io::{Read, Seek};

use lofty::id3::v1::GENRES;

// -- Local Imports --
use super::{field_of, key_of, latin1, ops, Entry, Op, Rec, Store, TagKind};
use crate::dto::StampField::{Album, Artist, Genres, Title, Track, Year};
use crate::file_writes::container::mp3::id3v1::{V1Change, V1Field};
use crate::file_writes::container::riff::info::{InfoChange, InfoEdit};
use crate::file_writes::container::riff::{Info, CHUNK_HEADER_LEN};
use crate::file_writes::stamp::{managed_genres, read_range, FileSkip, StampValues};
use crate::normalize::clean_text;

/// The managed subchunks of a LIST/INFO chunk, each read as its string up to the null.
pub(in crate::file_writes::stamp) fn info_store<R: Read + Seek>(
    reader: &mut R,
    info: &Info,
) -> Result<(Store, Vec<Rec>), FileSkip> {
    let mut store = Store::empty(TagKind::Info);
    let mut recs = Vec::new();
    for sub in &info.subchunks {
        let Some(key) = key_of(TagKind::Info, &latin1(&sub.unit.key.id)) else {
            continue;
        };
        let bytes = read_range(reader, sub.unit.range.start, sub.unit.range.end)?;
        let body = bytes.get(CHUNK_HEADER_LEN as usize..).unwrap_or_default();
        let text = body.split(|&b| b == 0).next().unwrap_or_default();
        store.entries.push(Entry {
            key,
            values: vec![latin1(text)],
        });
        recs.push(Rec::new(&sub.unit.key.id, sub.unit.key.occurrence));
    }
    Ok((store, recs))
}

/// The INFO changes that bring every field the library has a value for into the list, adding the
/// subchunks it lacks.
pub(in crate::file_writes::stamp) fn info_fill(
    store: &Store,
    recs: &[Rec],
    values: &StampValues,
) -> Vec<InfoChange> {
    let text = |value| clean_text(value).is_some();
    let known: Vec<_> = [
        (Title, text(&values.title)),
        (Artist, text(&values.artist)),
        (Album, text(&values.album)),
        (Year, values.year.is_some()),
        (Track, values.track.is_some()),
        (Genres, !managed_genres(&values.genres).is_empty()),
    ]
    .into_iter()
    .filter_map(|(field, known)| known.then_some(field))
    .collect();
    let change = |id: &[u8], occurrence, values: Vec<String>| InfoChange {
        id: id.try_into().expect("a chunk id"),
        occurrence,
        edit: InfoEdit::Text(values.into_iter().next().unwrap_or_default()),
    };
    ops(store, &known, values, true)
        .into_iter()
        .filter_map(|op| match op {
            Op::Set(i, values) => Some(change(&recs[i].id, recs[i].occurrence, values)),
            // A key is added only when the list holds none, so it is the first of its id.
            Op::Add(key, values) => Some(change(key.as_bytes(), 0, values)),
            Op::Remove(_) => None,
        })
        .collect()
}

/// The fields of a 128-byte ID3v1 tag. The track is read only from an ID3v1.1 tag, and the genre
/// as the name its index stands for.
pub(in crate::file_writes::stamp) fn v1_store(tag: &[u8]) -> Store {
    let text = |span: std::ops::Range<usize>| {
        let bytes = tag.get(span).unwrap_or_default();
        let end = bytes.iter().position(|&b| b == 0).unwrap_or(bytes.len());
        latin1(&bytes[..end]).trim().to_string()
    };
    let track = match (tag.get(125), tag.get(126)) {
        (Some(&0), Some(&n)) if n > 0 => n.to_string(),
        _ => String::new(),
    };
    let genre = tag
        .get(127)
        .and_then(|&g| GENRES.get(usize::from(g)))
        .map_or_else(String::new, |g| g.to_string());
    let fields = [
        ("title", text(3..33)),
        ("artist", text(33..63)),
        ("album", text(63..93)),
        ("year", text(93..97)),
        ("track", track),
        ("genre", genre),
    ];
    Store {
        kind: TagKind::V1,
        entries: fields
            .into_iter()
            .filter(|(_, value)| !value.is_empty())
            .map(|(key, value)| Entry {
                key,
                values: vec![value],
            })
            .collect(),
    }
}

/// The ID3v1 changes for a mirror's `ops`.
pub(in crate::file_writes::stamp) fn v1_edits(store: &Store, ops: &[Op]) -> Vec<V1Change> {
    ops.iter()
        .filter_map(|op| {
            let Op::Set(i, values) = op else {
                return None;
            };
            let field = match field_of(TagKind::V1, store.entries[*i].key)? {
                Title => V1Field::Title,
                Artist => V1Field::Artist,
                Album => V1Field::Album,
                Year => V1Field::Year,
                Track => V1Field::Track,
                _ => return None,
            };
            Some(V1Change {
                field,
                value: values.first().cloned().unwrap_or_default(),
            })
        })
        .collect()
}
