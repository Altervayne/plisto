/*
 * The ID3v1 mirror: the fixed 128-byte tag at the end of an MP3, edited field by field to follow the
 * ID3v2 tag. A field is Latin-1 padded with zeros to its width. A value it cannot hold, one that would
 * be cut short or has a character outside Latin-1, leaves the field as it is and is reported, so the
 * ID3v2 tag carries the value alone. The track number lives in the last two comment bytes (ID3v1.1)
 * and is written only where those bytes are free.
 */

// -- Library Imports --
use std::ops::Range;

/// A mirrored field.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum V1Field {
    Title,
    Artist,
    Album,
    Year,
    Track,
}

impl V1Field {
    /// The field an ID3v2 text frame mirrors into, if any.
    pub fn of_frame(id: &[u8; 4]) -> Option<V1Field> {
        match id {
            b"TIT2" => Some(V1Field::Title),
            b"TPE1" => Some(V1Field::Artist),
            b"TALB" => Some(V1Field::Album),
            b"TYER" | b"TDRC" => Some(V1Field::Year),
            b"TRCK" => Some(V1Field::Track),
            _ => None,
        }
    }

    fn span(self) -> Range<usize> {
        match self {
            V1Field::Title => 3..33,
            V1Field::Artist => 33..63,
            V1Field::Album => 63..93,
            V1Field::Year => 93..97,
            V1Field::Track => TRACK..TRACK + 1,
        }
    }
}

/// A new value for one field. An empty value clears it.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct V1Change {
    pub field: V1Field,
    pub value: String,
}

// The ID3v1.1 track byte, and the zero byte before it that marks it.
const TRACK: usize = 126;
const TRACK_MARK: usize = 125;

/// The tag with `changes` applied, None when no byte changes, and the changes left out.
pub fn rebuild_v1(tag: &[u8; 128], changes: &[V1Change]) -> (Option<[u8; 128]>, Vec<V1Change>) {
    let mut out = *tag;
    let mut left_alone = Vec::new();
    for change in changes {
        let span = change.field.span();
        let bytes = match change.field {
            V1Field::Track if out[TRACK_MARK] != 0 => None,
            V1Field::Track => track(&change.value).map(|n| vec![n]),
            _ => latin1(&change.value).filter(|b| b.len() <= span.len()),
        };
        let Some(mut bytes) = bytes else {
            left_alone.push(change.clone());
            continue;
        };
        bytes.resize(span.len(), 0);
        out[span].copy_from_slice(&bytes);
    }
    let changed = (out != *tag).then_some(out);
    (changed, left_alone)
}

// The value in Latin-1; None when a character is outside it or is a null.
fn latin1(value: &str) -> Option<Vec<u8>> {
    value
        .chars()
        .map(|c| match u32::from(c) {
            1..=0xFF => Some(u32::from(c) as u8),
            _ => None,
        })
        .collect()
}

// The track byte of a value such as "3" or "03/12"; 0 clears it. None when the number does not fit.
fn track(value: &str) -> Option<u8> {
    let number = value.split('/').next().unwrap_or("").trim();
    if number.is_empty() {
        return Some(0);
    }
    number.parse::<u8>().ok().filter(|&n| n > 0)
}
