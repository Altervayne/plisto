/*
 * The `[offset:]` line. Display time is stamp - offset, so a positive offset shows lines earlier. One
 * offset applies to the whole file wherever its line sits, and the first offset line is the one read and
 * written; later ones are kept as they are and ignored. The value lives in `LyricsDoc::offset_ms` and
 * the line follows it, so moving every line never rewrites a stamp.
 */

// -- Local Imports --
use super::model::{Line, LyricsDoc, Tag};

pub const OFFSET_KEY: &str = "offset";

/// The largest offset either way, one day. A bigger value in a file or a shift is clamped to it.
pub const MAX_OFFSET_MS: i64 = 24 * 60 * 60 * 1000;

/// Moves every line's display time by `ms` (positive is later) by changing the offset line.
pub fn shift(doc: &mut LyricsDoc, ms: i64) {
    doc.offset_ms = clamp_offset(doc.offset_ms.saturating_sub(ms));
    sync_offset_line(&mut doc.lines, doc.offset_ms);
}

/// The first offset line's index and value. A value that does not parse reads as 0.
pub fn first_offset(lines: &[Line]) -> Option<(usize, i64)> {
    lines.iter().enumerate().find_map(|(i, l)| {
        let tag = l.tag.as_ref()?;
        tag.key
            .eq_ignore_ascii_case(OFFSET_KEY)
            .then(|| (i, parse_offset(&tag.value).unwrap_or(0)))
    })
}

/// `+500`, `-500` or `500`, surrounding whitespace allowed, clamped to `MAX_OFFSET_MS`.
pub fn parse_offset(value: &str) -> Option<i64> {
    let v = value.trim();
    v.strip_prefix('+')
        .unwrap_or(v)
        .parse()
        .ok()
        .map(clamp_offset)
}

fn clamp_offset(ms: i64) -> i64 {
    ms.clamp(-MAX_OFFSET_MS, MAX_OFFSET_MS)
}

pub fn format_offset(ms: i64) -> String {
    if ms > 0 {
        format!("+{ms}")
    } else {
        ms.to_string()
    }
}

/// Whether the lines already carry `offset_ms`: the first offset line holds it, or there is none and it
/// is 0.
pub fn offset_in_sync(lines: &[Line], offset_ms: i64) -> bool {
    first_offset(lines).map_or(0, |(_, ms)| ms) == offset_ms
}

/// Makes the lines carry `offset_ms`: rewrites the first offset line when its value differs, or adds one
/// after the leading tag block when there is none and the offset is not 0.
pub fn sync_offset_line(lines: &mut Vec<Line>, offset_ms: i64) {
    if offset_in_sync(lines, offset_ms) {
        return;
    }
    match first_offset(lines) {
        Some((i, _)) => {
            let line = &mut lines[i];
            if let Some(tag) = line.tag.as_mut() {
                tag.value = format_offset(offset_ms);
            }
            line.edited = true;
        }
        None => {
            let at = lines.iter().take_while(|l| l.tag.is_some()).count();
            let tag = Tag {
                key: OFFSET_KEY.to_string(),
                value: format_offset(offset_ms),
            };
            let raw = format!("[{}:{}]", tag.key, tag.value);
            lines.insert(
                at,
                Line {
                    tag: Some(tag),
                    text: String::new(),
                    edited: true,
                    ..Line::plain(&raw)
                },
            );
        }
    }
}
