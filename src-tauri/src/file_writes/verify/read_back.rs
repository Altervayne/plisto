/*
 * The read-back through the scan: the temp is read by the scan's own tag reader and normalized as a
 * scan would store it. Every field the edit does not name must read as the source read before the
 * write; every named field must read as intended. It goes through lofty, so it adds to the unit
 * compare and never replaces it.
 */

// -- Library Imports --
use std::collections::BTreeSet;
use std::path::Path;

// -- Local Imports --
use super::{mismatch, Class, Refusal};
use crate::model::{RawTags, TrackRecord};
use crate::normalize::normalize_track;
use crate::scan::read_tags_detailed;

/// A value the scan reads from a file's tags or audio properties.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum Field {
    Title,
    Artist,
    Album,
    AlbumArtist,
    TrackNo,
    DiscNo,
    Year,
    /// The first genre and the full list.
    Genres,
    Duration,
    /// Whether there is embedded art, and the key of the cover picture.
    Cover,
    /// The four ReplayGain gains and peaks together.
    ReplayGain,
    Lyrics,
    Rating,
}

const FIELDS: [Field; 13] = [
    Field::Title,
    Field::Artist,
    Field::Album,
    Field::AlbumArtist,
    Field::TrackNo,
    Field::DiscNo,
    Field::Year,
    Field::Genres,
    Field::Duration,
    Field::Cover,
    Field::ReplayGain,
    Field::Lyrics,
    Field::Rating,
];

/// What the scan must read from the temp.
#[derive(Debug, Clone, PartialEq)]
pub struct ReadBack {
    /// The scan's read of the source, taken before the write.
    pub before: RawTags,
    /// The fields the write sets, read as `intended`.
    pub named: Vec<Field>,
    /// The values of the named fields; the rest is not read.
    pub intended: RawTags,
}

/// Reads the temp and compares every field.
pub(super) fn check(temp: &Path, expect: &ReadBack) -> Result<(), Refusal> {
    let (raw, failure) = read_tags_detailed(temp);
    if let Some(failure) = failure {
        let detail = format!("the tag reader cannot read the temp: {}", failure.detail);
        return Err(mismatch(Class::Unparsed, detail));
    }
    let after = record(&raw);
    let before = record(&expect.before);
    let intended = record(&expect.intended);
    for field in FIELDS {
        let reads = match expect.named.contains(&field) {
            true => named_same(field, &intended, &after),
            false => same(field, &before, &after),
        };
        if !reads {
            let detail = format!("the scan reads {field:?} differently");
            return Err(mismatch(Class::Loss, detail));
        }
    }
    Ok(())
}

// The tags as a scan stores them; the path and stats play no part in the compare.
fn record(raw: &RawTags) -> TrackRecord {
    normalize_track("", 0, 0, 0, raw)
}

// A named field compares as the stamp does: genres as a set, the rest as normalized.
fn named_same(field: Field, a: &TrackRecord, b: &TrackRecord) -> bool {
    match field {
        Field::Genres => genre_set(a) == genre_set(b),
        _ => same(field, a, b),
    }
}

fn same(field: Field, a: &TrackRecord, b: &TrackRecord) -> bool {
    match field {
        Field::Title => a.raw_title == b.raw_title,
        Field::Artist => a.raw_artist == b.raw_artist,
        Field::Album => a.raw_album == b.raw_album,
        Field::AlbumArtist => a.raw_album_artist == b.raw_album_artist,
        Field::TrackNo => a.raw_track_no == b.raw_track_no,
        Field::DiscNo => a.raw_disc_no == b.raw_disc_no,
        Field::Year => a.raw_year == b.raw_year,
        Field::Genres => a.raw_genre == b.raw_genre && a.raw_genres == b.raw_genres,
        Field::Duration => millis(a.duration_secs) == millis(b.duration_secs),
        Field::Cover => a.has_embedded_cover == b.has_embedded_cover && a.cover_art == b.cover_art,
        Field::ReplayGain => {
            a.rg_track_gain == b.rg_track_gain
                && a.rg_track_peak == b.rg_track_peak
                && a.rg_album_gain == b.rg_album_gain
                && a.rg_album_peak == b.rg_album_peak
        }
        Field::Lyrics => a.lyrics_tags == b.lyrics_tags,
        Field::Rating => a.raw_rating == b.raw_rating,
    }
}

// Durations compare in whole milliseconds.
fn millis(secs: Option<f64>) -> Option<i64> {
    secs.map(|s| (s * 1000.0).round() as i64)
}

fn genre_set(record: &TrackRecord) -> BTreeSet<String> {
    let values: Vec<String> = record
        .raw_genres
        .as_deref()
        .and_then(|json| serde_json::from_str(json).ok())
        .unwrap_or_default();
    values
        .iter()
        .map(|g| g.trim())
        .filter(|g| !g.is_empty())
        .map(str::to_string)
        .collect()
}
