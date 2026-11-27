/*
 * Writes a document back to bytes. An untouched line is its raw text; an edited line is rendered in the
 * canonical form, `[mm:ss.xx]` stamps and `<mm:ss.xx>` word markers. The output is always UTF-8, so a
 * file read in another encoding comes back re-encoded and the result says so.
 */

// -- Library Imports --
use std::borrow::Cow;

// -- Local Imports --
use super::model::{Line, LyricsDoc};
use super::offset::{offset_in_sync, sync_offset_line};

const UTF8_BOM: &[u8] = b"\xEF\xBB\xBF";

/// The bytes to write and whether they changed encoding from the source.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct Serialized {
    pub bytes: Vec<u8>,
    pub reencoded: bool,
}

/// Renders the document. A UTF-8 BOM is written back only when the source was UTF-8 with one; a
/// re-encoded file has none.
pub fn serialize(doc: &LyricsDoc) -> Serialized {
    let reencoded = doc.encoding != encoding_rs::UTF_8.name();
    let lines: Cow<[Line]> = if offset_in_sync(&doc.lines, doc.offset_ms) {
        Cow::Borrowed(&doc.lines)
    } else {
        let mut lines = doc.lines.clone();
        sync_offset_line(&mut lines, doc.offset_ms);
        Cow::Owned(lines)
    };

    let mut text = String::new();
    let last = lines.len().saturating_sub(1);
    for (i, line) in lines.iter().enumerate() {
        if line.edited {
            text.push_str(&render_line(line));
        } else {
            text.push_str(&line.raw);
        }
        if i < last || doc.final_newline {
            text.push_str(line.ending.unwrap_or(doc.line_ending).as_str());
        }
    }

    let mut bytes = Vec::with_capacity(text.len() + UTF8_BOM.len());
    if doc.bom && !reencoded {
        bytes.extend_from_slice(UTF8_BOM);
    }
    bytes.extend_from_slice(text.as_bytes());
    Serialized { bytes, reencoded }
}

/// The canonical text of one line, without its ending.
pub fn render_line(line: &Line) -> String {
    if let Some(tag) = &line.tag {
        return if tag.key == "#" {
            format!("[#{}]", tag.value)
        } else {
            format!("[{}:{}]", tag.key, tag.value)
        };
    }
    let mut out: String = line
        .stamps
        .iter()
        .map(|&ms| format!("[{}]", format_time(ms)))
        .collect();
    if line.words.is_empty() {
        out.push_str(&line.text);
    }
    for word in &line.words {
        if let Some(ms) = word.time_ms {
            out.push('<');
            out.push_str(&format_time(ms));
            out.push('>');
        }
        out.push_str(&word.text);
    }
    out
}

/// `mm:ss.xx`, rounded to the nearest hundredth. Minutes widen past 99; a negative time writes as 0.
pub fn format_time(ms: i64) -> String {
    let cs = (ms.max(0) + 5) / 10;
    format!("{:02}:{:02}.{:02}", cs / 6000, cs / 100 % 60, cs % 100)
}
