/*
 * The managed fields and where each tag stores them: the keys of ID3v2 frames, Vorbis comments,
 * iTunes items, RIFF INFO subchunks and the ID3v1 fields, how their stored bytes read as values,
 * and the edits that put the library's values into them. A field goes into every key of it the tag
 * holds, so no alias is left disagreeing; a tag holding none gets the field's default key, and the
 * ID3v1 mirror gets none. Only the first value of a text field is replaced, since the scan
 * reads only the first. Track and disc keep their "/total" and their zero padding. Genres compare
 * as a set; a Vorbis comment holds one genre per entry, the other tags a list in one entry.
 *
 * A store's entries run parallel to the container's own records (`Rec`), so an edit of entry `i`
 * names record `i`'s unit by its stored id and occurrence. Existing units are edited in place, and
 * a key is only ever added or trimmed at the end of its run, never removed and added in one write.
 */

// -- Module Declarations --
mod id3;
mod ilst;
mod mirrors;
mod values;
mod vorbis;

// -- Library Imports --
use std::collections::BTreeMap;

// -- Local Imports --
use super::{managed_genres, FileValues, StampValues};
use crate::dto::StampField;
use crate::model::RawTags;
#[cfg(test)]
pub(super) use id3::genre_names;
pub(super) use id3::{id3_edits, id3_store};
pub(super) use ilst::{ilst_edits, ilst_store};
pub(super) use mirrors::{info_fill, info_store, v1_edits, v1_store};
#[cfg(test)]
pub(super) use values::renumber;
pub(super) use values::shown;
use values::{new_value, reads_equal};
pub(super) use vorbis::{vorbis_edits, vorbis_store};
use StampField::{Album, AlbumArtist, Artist, Disc, Genres, Title, Track, Year};

/// The kind of tag a store reads, which sets its keys and how it holds several values.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub(super) enum TagKind {
    Id3v23,
    Id3v24,
    Vorbis,
    Ilst,
    Info,
    V1,
}

type Keys = &'static [(&'static str, StampField)];

// A field's first key is its default, the one written when the tag holds none of its keys.
const ID3: Keys = &[
    ("TIT2", Title),
    ("TPE1", Artist),
    ("TALB", Album),
    ("TPE2", AlbumArtist),
    ("TXXX:ALBUMARTIST", AlbumArtist),
    ("TXXX:ALBUM ARTIST", AlbumArtist),
    ("TDRC", Year),
    ("TYER", Year),
    ("TRCK", Track),
    ("TPOS", Disc),
    ("TCON", Genres),
];
const VORBIS: Keys = &[
    ("TITLE", Title),
    ("ARTIST", Artist),
    ("ALBUM", Album),
    ("ALBUMARTIST", AlbumArtist),
    ("ALBUM ARTIST", AlbumArtist),
    ("DATE", Year),
    ("YEAR", Year),
    ("TRACKNUMBER", Track),
    ("DISCNUMBER", Disc),
    ("GENRE", Genres),
];
// The numeric `gnre` is a genre key the stamp only removes, in favour of a text genre.
const ILST: Keys = &[
    ("\u{a9}nam", Title),
    ("\u{a9}ART", Artist),
    ("\u{a9}alb", Album),
    ("aART", AlbumArtist),
    ("\u{a9}day", Year),
    ("trkn", Track),
    ("disk", Disc),
    ("\u{a9}gen", Genres),
    ("gnre", Genres),
];
const INFO: Keys = &[
    ("INAM", Title),
    ("IART", Artist),
    ("IPRD", Album),
    ("ICRD", Year),
    ("IPRT", Track),
    ("ITRK", Track),
    ("IGNR", Genres),
];
const V1: Keys = &[
    ("title", Title),
    ("artist", Artist),
    ("album", Album),
    ("year", Year),
    ("track", Track),
    ("genre", Genres),
];

const FIELDS: [StampField; 8] = [Title, Artist, Album, AlbumArtist, Year, Track, Disc, Genres];

fn keys(kind: TagKind) -> Keys {
    match kind {
        TagKind::Id3v23 | TagKind::Id3v24 => ID3,
        TagKind::Vorbis => VORBIS,
        TagKind::Ilst => ILST,
        TagKind::Info => INFO,
        TagKind::V1 => V1,
    }
}

/// The table key a stored key is, matched the way the tag matches its keys.
fn key_of(kind: TagKind, stored: &str) -> Option<&'static str> {
    let same = |k: &str| match kind {
        TagKind::Vorbis => k.eq_ignore_ascii_case(stored),
        TagKind::Id3v23 | TagKind::Id3v24 if k.starts_with("TXXX:") => {
            k.eq_ignore_ascii_case(stored)
        }
        _ => k == stored,
    };
    keys(kind).iter().find(|&&(k, _)| same(k)).map(|&(k, _)| k)
}

fn field_of(kind: TagKind, key: &str) -> Option<StampField> {
    keys(kind)
        .iter()
        .find(|&&(k, _)| k == key)
        .map(|&(_, field)| field)
}

/// The key a tag of `kind` gets a field under when it holds none; None for ID3v1 and for a field
/// the tag has no key for. ID3v2.3 has no TDRC, so its year is TYER. An INFO track is ITRK, the
/// id taggers read as a track number; IPRT also names a part.
fn default_key(kind: TagKind, field: StampField) -> Option<&'static str> {
    match (kind, field) {
        (TagKind::V1, _) => None,
        (TagKind::Info, Track) => Some("ITRK"),
        (TagKind::Id3v23, Year) => Some("TYER"),
        _ => keys(kind)
            .iter()
            .find(|&&(_, f)| f == field)
            .map(|&(k, _)| k),
    }
}

/// One managed entry as stored: its table key and its values in order.
#[derive(Debug, Clone, PartialEq, Eq)]
pub(super) struct Entry {
    pub key: &'static str,
    pub values: Vec<String>,
}

/// A tag's managed entries, in file order.
#[derive(Debug, Clone, PartialEq, Eq)]
pub(super) struct Store {
    pub kind: TagKind,
    pub entries: Vec<Entry>,
}

/// The unit an entry is stored in: its id as stored and its occurrence among units of that id.
/// An ID3v2 TXXX frame also keeps its encoding and description, and every frame its status flags.
#[derive(Debug, Clone, PartialEq, Eq)]
pub(super) struct Rec {
    pub id: Vec<u8>,
    pub occurrence: u32,
    pub status: u8,
    pub txxx: Option<(u8, String)>,
}

impl Rec {
    fn new(id: &[u8], occurrence: u32) -> Self {
        Rec {
            id: id.to_vec(),
            occurrence,
            status: 0,
            txxx: None,
        }
    }
}

/// An edit of a store: entry `i` set to new values, a table key added with values, or entry `i`
/// removed.
#[derive(Debug, Clone, PartialEq, Eq)]
pub(super) enum Op {
    Set(usize, Vec<String>),
    Add(&'static str, Vec<String>),
    Remove(usize),
}

impl Store {
    pub fn empty(kind: TagKind) -> Self {
        Store {
            kind,
            entries: Vec::new(),
        }
    }

    // A Vorbis comment holds one value per entry, so a field's values are those of every entry of
    // its key.
    fn one_value_per_entry(&self) -> bool {
        self.kind == TagKind::Vorbis
    }

    /// The table keys of `field` the tag holds, in table order.
    fn held(&self, field: StampField) -> Vec<&'static str> {
        keys(self.kind)
            .iter()
            .filter(|&&(k, f)| f == field && self.entries.iter().any(|e| e.key == k))
            .map(|&(k, _)| k)
            .collect()
    }

    fn entries_of(&self, key: &str) -> Vec<usize> {
        (0..self.entries.len())
            .filter(|&i| self.entries[i].key == key)
            .collect()
    }

    /// The values the scan reads for `field`: those of the first key of it the tag holds.
    fn values_of(&self, field: StampField) -> Vec<String> {
        let Some(key) = self.held(field).into_iter().next() else {
            return Vec::new();
        };
        let at = self.entries_of(key);
        match self.one_value_per_entry() {
            true => at
                .iter()
                .filter_map(|&i| self.entries[i].values.first().cloned())
                .collect(),
            false => self.entries[at[0]].values.clone(),
        }
    }

    /// The tag's values as the scan normalizes them.
    pub fn scan_values(&self) -> FileValues {
        let first = |field| self.values_of(field).into_iter().next();
        FileValues::from_raw(&RawTags {
            title: first(Title),
            artist: first(Artist),
            album: first(Album),
            album_artist: first(AlbumArtist),
            year: first(Year),
            track_no: first(Track),
            disc_no: first(Disc),
            genres: Some(self.values_of(Genres)),
            ..RawTags::default()
        })
    }
}

// ---- Edits ----

/// The edits that put `fields` into the store's tag. With `adds` off, as for ID3v1, only keys
/// the tag holds are edited.
pub(super) fn ops(
    store: &Store,
    fields: &[StampField],
    values: &StampValues,
    adds: bool,
) -> Vec<Op> {
    let mut out = Vec::new();
    for &field in fields {
        if field == Genres {
            genre_ops(store, values, adds, &mut out);
            continue;
        }
        let held = store.held(field);
        for &key in &held {
            let i = store.entries_of(key)[0];
            let stored = &store.entries[i].values;
            if reads_equal(field, stored.first(), values) {
                continue;
            }
            let mut set = stored.clone();
            let first = new_value(field, stored.first(), values);
            match set.first_mut() {
                Some(value) => *value = first,
                None => set.push(first),
            }
            out.push(Op::Set(i, set));
        }
        if held.is_empty() && adds {
            if let Some(key) = default_key(store.kind, field) {
                out.push(Op::Add(key, vec![new_value(field, None, values)]));
            }
        }
    }
    out
}

fn genre_ops(store: &Store, values: &StampValues, adds: bool, out: &mut Vec<Op>) {
    let managed = managed_genres(&values.genres);
    match store.kind {
        // ID3v1 has no list to mirror into beyond a fixed index, which it keeps.
        TagKind::V1 => {}
        // INFO holds one text, so several genres are joined the way Explorer lists them.
        TagKind::Info if !managed.is_empty() => {
            let genre = managed.join("; ");
            match store.entries_of("IGNR").first() {
                Some(&i) if store.entries[i].values.first().map(|v| v.trim()) == Some(&genre) => {}
                Some(&i) => out.push(Op::Set(i, vec![genre])),
                None if adds => out.push(Op::Add("IGNR", vec![genre])),
                None => {}
            }
        }
        TagKind::Info => {}
        TagKind::Vorbis => {
            let at = store.entries_of("GENRE");
            for (n, genre) in managed.iter().enumerate() {
                match at.get(n) {
                    Some(&i)
                        if store.entries[i].values.first().map(|v| v.trim()) == Some(genre) => {}
                    Some(&i) => out.push(Op::Set(i, vec![genre.clone()])),
                    None => out.push(Op::Add("GENRE", vec![genre.clone()])),
                }
            }
            out.extend(at.iter().skip(managed.len()).map(|&i| Op::Remove(i)));
        }
        TagKind::Ilst => {
            let text = store.entries_of("\u{a9}gen");
            match text.first() {
                Some(&i) => out.push(Op::Set(i, managed.clone())),
                None if adds => out.push(Op::Add("\u{a9}gen", managed.clone())),
                None => {}
            }
            out.extend(text.iter().skip(1).map(|&i| Op::Remove(i)));
            out.extend(store.entries_of("gnre").into_iter().map(Op::Remove));
        }
        TagKind::Id3v23 | TagKind::Id3v24 => match store.entries_of("TCON").first() {
            Some(&i) => out.push(Op::Set(i, managed)),
            None if adds => out.push(Op::Add("TCON", managed)),
            None => {}
        },
    }
}

/// The frames a new ID3v2.3 tag gets from a mirror for every field the stamp leaves as it is, so
/// the scan reads the same values from the new tag as from the mirror it reads now.
pub(super) fn seed(mirror: &Store, changed: &[StampField]) -> Vec<Op> {
    FIELDS
        .iter()
        .filter(|field| !changed.contains(field))
        .filter_map(|&field| {
            let values: Vec<String> = mirror
                .values_of(field)
                .into_iter()
                .filter(|v| !v.trim().is_empty())
                .collect();
            let key = default_key(TagKind::Id3v23, field)?;
            (!values.is_empty()).then_some(Op::Add(key, values))
        })
        .collect()
}

// Counts the units added per id, so each new one takes the next occurrence.
struct Next(BTreeMap<Vec<u8>, u32>);

impl Next {
    fn new(recs: &[Rec]) -> Self {
        let mut count = BTreeMap::new();
        for rec in recs {
            let n: &mut u32 = count.entry(rec.id.clone()).or_default();
            *n = (*n).max(rec.occurrence + 1);
        }
        Next(count)
    }

    fn take(&mut self, id: &[u8]) -> u32 {
        let n = self.0.entry(id.to_vec()).or_default();
        *n += 1;
        *n - 1
    }
}

// A key of Latin-1 characters as the bytes a fourcc or frame id stores.
fn key_bytes(key: &str) -> Vec<u8> {
    key.chars().map(|c| u32::from(c) as u8).collect()
}

fn latin1(bytes: &[u8]) -> String {
    bytes.iter().map(|&b| char::from(b)).collect()
}
