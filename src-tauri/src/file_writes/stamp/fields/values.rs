/*
 * How a stored value reads against the library's, and the value written in its place. Numbers are
 * read the way the scan reads them, so "03" is 3 and a full date holds its year; a number written
 * keeps the stored zero padding and whatever follows it, such as "/12".
 */

// -- Local Imports --
use super::Store;
use crate::dto::{StampChange, StampField};
use crate::file_writes::stamp::{managed_genres, FileValues, StampValues};
use crate::model::RawTags;
use crate::normalize::clean_text;
use StampField::{Album, Artist, Disc, Genres, Title, Track, Year};

fn leading_year(stored: Option<&String>) -> Option<i64> {
    FileValues::from_raw(&RawTags {
        year: stored.cloned(),
        ..RawTags::default()
    })
    .year
}

fn leading_number(stored: Option<&String>) -> Option<i64> {
    FileValues::from_raw(&RawTags {
        track_no: stored.cloned(),
        ..RawTags::default()
    })
    .track
}

/// `n` in the shape of `stored`: its zero padding and whatever follows the number, "/12" included.
pub(in crate::file_writes::stamp) fn renumber(stored: Option<&String>, n: i64) -> String {
    let stored = stored.map_or("", |s| s.trim());
    let digits = stored.chars().take_while(char::is_ascii_digit).count();
    if digits == 0 {
        return n.to_string();
    }
    let width = match stored.starts_with('0') && digits > 1 {
        true => digits,
        false => 0,
    };
    format!("{n:0width$}{}", &stored[digits..])
}

// Whether `stored` already reads as the library's value of `field`.
pub(super) fn reads_equal(
    field: StampField,
    stored: Option<&String>,
    values: &StampValues,
) -> bool {
    match field {
        Year => leading_year(stored) == values.year,
        Track => leading_number(stored) == values.track,
        Disc => leading_number(stored) == values.disc,
        _ => clean_text(&stored.cloned()) == clean_text(text_of(field, values)),
    }
}

fn text_of(field: StampField, values: &StampValues) -> &Option<String> {
    match field {
        Title => &values.title,
        Artist => &values.artist,
        Album => &values.album,
        _ => &values.album_artist,
    }
}

// The value written for a field whose stored value is `stored`.
pub(in crate::file_writes::stamp) fn new_value(
    field: StampField,
    stored: Option<&String>,
    values: &StampValues,
) -> String {
    match field {
        Year => values.year.unwrap_or_default().to_string(),
        Track => renumber(stored, values.track.unwrap_or_default()),
        Disc => renumber(stored, values.disc.unwrap_or_default()),
        _ => clean_text(text_of(field, values)).unwrap_or_default(),
    }
}

// The value a change shows as its new one.
fn shown_value(field: StampField, values: &StampValues) -> String {
    match field {
        Year => values.year.unwrap_or_default().to_string(),
        Track => values.track.unwrap_or_default().to_string(),
        Disc => values.disc.unwrap_or_default().to_string(),
        Genres => managed_genres(&values.genres).join(", "),
        _ => clean_text(text_of(field, values)).unwrap_or_default(),
    }
}

/// The changes `fields` make, each with the value the scan reads now.
pub(in crate::file_writes::stamp) fn shown(
    store: &Store,
    fields: &[StampField],
    values: &StampValues,
) -> Vec<StampChange> {
    fields
        .iter()
        .map(|&field| {
            let now = store.values_of(field);
            let from = match field {
                Genres => Some(now.join(", ")),
                _ => now.first().map(|v| v.trim().to_string()),
            };
            StampChange {
                field,
                from: from.filter(|v| !v.is_empty()),
                to: shown_value(field, values),
            }
        })
        .collect()
}
