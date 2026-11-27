/*
 * The LRC parser. It never rejects input: a line that is neither stamped nor a tag is a plain lyric
 * line, so a file with no stamps at all reads as plain text. Lines stay in file order; display order is
 * `LyricsDoc::timeline`.
 */

// -- Local Imports --
use super::encoding::Decoded;
use super::model::{detect_kind, EncodingOrigin, Line, LineEnding, LyricsDoc, Meta, Tag, Word};
use super::offset::{first_offset, OFFSET_KEY};

/// Parses decoded file text into a document carrying the source encoding.
pub fn parse(decoded: Decoded) -> LyricsDoc {
    let mut doc = parse_str(&decoded.text);
    doc.bom = decoded.bom;
    doc.encoding = decoded.encoding.name().to_string();
    doc.encoding_origin = decoded.origin;
    doc.malformed = decoded.malformed;
    doc
}

/// Parses text that is already a string (an embedded tag, a new file) as UTF-8 with no BOM.
pub fn parse_str(text: &str) -> LyricsDoc {
    let split = split_lines(text);
    let line_ending = split.iter().find_map(|(_, e)| *e).unwrap_or(LineEnding::Lf);
    let final_newline = split.last().is_some_and(|(_, e)| e.is_some());
    let lines: Vec<Line> = split
        .into_iter()
        .map(|(raw, ending)| {
            let mut line = parse_line(raw);
            line.ending = ending.filter(|&e| e != line_ending);
            line
        })
        .collect();
    LyricsDoc {
        meta: meta_of(&lines),
        offset_ms: first_offset(&lines).map_or(0, |(_, ms)| ms),
        kind: detect_kind(&lines),
        line_ending,
        final_newline,
        bom: false,
        encoding: encoding_rs::UTF_8.name().to_string(),
        encoding_origin: EncodingOrigin::Utf8,
        malformed: false,
        lines,
    }
}

/// Splits on LF, CRLF and a lone CR, keeping which ending each line had. A trailing ending does not
/// open an empty last line.
fn split_lines(text: &str) -> Vec<(&str, Option<LineEnding>)> {
    let bytes = text.as_bytes();
    let mut out = Vec::new();
    let mut start = 0;
    let mut i = 0;
    while i < bytes.len() {
        let ending = match bytes[i] {
            b'\n' => Some((LineEnding::Lf, 1)),
            b'\r' if bytes.get(i + 1) == Some(&b'\n') => Some((LineEnding::CrLf, 2)),
            b'\r' => Some((LineEnding::Cr, 1)),
            _ => None,
        };
        match ending {
            Some((e, len)) => {
                out.push((&text[start..i], Some(e)));
                i += len;
                start = i;
            }
            None => i += 1,
        }
    }
    if start < bytes.len() {
        out.push((&text[start..], None));
    }
    out
}

/// Reads one line: leading time stamps make a lyric line, else a `[key:value]` tag, else plain text.
pub fn parse_line(raw: &str) -> Line {
    let mut stamps = Vec::new();
    let mut rest = raw;
    while let Some((ms, after)) = bracketed_time(rest, '[', ']') {
        stamps.push(ms);
        rest = after;
    }
    if stamps.is_empty() {
        if let Some(tag) = parse_tag(raw) {
            return Line {
                tag: Some(tag),
                text: String::new(),
                ..Line::plain(raw)
            };
        }
    }
    let words = parse_words(rest);
    let text = if words.is_empty() {
        rest.to_string()
    } else {
        words.iter().map(|w| w.text.as_str()).collect()
    };
    Line {
        raw: raw.to_string(),
        stamps,
        words,
        text,
        tag: None,
        edited: false,
        ending: None,
    }
}

/// The time at the start of `s` between `open` and `close`, and what follows it.
fn bracketed_time(s: &str, open: char, close: char) -> Option<(i64, &str)> {
    let inner = s.strip_prefix(open)?;
    let end = inner.find(close)?;
    let ms = parse_time(&inner[..end])?;
    Some((ms, &inner[end + close.len_utf8()..]))
}

/// Parses `m:ss`, `m:ss.f` or `m:ss:f` into milliseconds: any number of minute digits, one or two
/// second digits, one to three fraction digits read as a decimal fraction of a second.
pub fn parse_time(s: &str) -> Option<i64> {
    let (min, rest) = s.split_once(':')?;
    let (sec, frac) = match rest.find(['.', ':']) {
        Some(i) => (&rest[..i], Some(&rest[i + 1..])),
        None => (rest, None),
    };
    let min = number(min, 9)?;
    let sec = number(sec, 2)?;
    let frac_ms = match frac {
        Some(f) => number(f, 3)? * 10i64.pow(3 - f.len() as u32),
        None => 0,
    };
    Some(min * 60_000 + sec * 1000 + frac_ms)
}

/// A run of one to `max_len` ASCII digits.
fn number(t: &str, max_len: usize) -> Option<i64> {
    if t.is_empty() || t.len() > max_len || !t.bytes().all(|b| b.is_ascii_digit()) {
        return None;
    }
    t.parse().ok()
}

/// Splits an enhanced body on `<mm:ss.xx>` markers. Empty when the body has none.
fn parse_words(body: &str) -> Vec<Word> {
    let mut words = Vec::new();
    let mut current = Word {
        time_ms: None,
        text: String::new(),
    };
    let mut rest = body;
    let mut found = false;
    while !rest.is_empty() {
        if let Some((ms, after)) = bracketed_time(rest, '<', '>') {
            if current.time_ms.is_some() || !current.text.is_empty() {
                words.push(current);
            }
            current = Word {
                time_ms: Some(ms),
                text: String::new(),
            };
            rest = after;
            found = true;
            continue;
        }
        // Step past the first char before looking for the next marker, so text holding a stray '<'
        // still advances.
        let first = rest.chars().next().map_or(1, char::len_utf8);
        let next = rest[first..].find('<').map_or(rest.len(), |i| i + first);
        current.text.push_str(&rest[..next]);
        rest = &rest[next..];
    }
    if !found {
        return Vec::new();
    }
    if current.time_ms.is_some() || !current.text.is_empty() {
        words.push(current);
    }
    words
}

/// `[key:value]` with a key of ASCII letters, digits, `_` or `-` holding at least one letter, or a
/// `[#comment]`. Surrounding whitespace is allowed.
fn parse_tag(raw: &str) -> Option<Tag> {
    let inner = raw.trim().strip_prefix('[')?.strip_suffix(']')?;
    if let Some(comment) = inner.strip_prefix('#') {
        return Some(Tag {
            key: "#".to_string(),
            value: comment.to_string(),
        });
    }
    let (key, value) = inner.split_once(':')?;
    let key_ok = !key.is_empty()
        && key
            .bytes()
            .all(|b| b.is_ascii_alphanumeric() || b == b'_' || b == b'-')
        && key.bytes().any(|b| b.is_ascii_alphabetic());
    key_ok.then(|| Tag {
        key: key.to_string(),
        value: value.to_string(),
    })
}

fn meta_of(lines: &[Line]) -> Meta {
    let mut meta = Meta::default();
    for tag in lines.iter().filter_map(|l| l.tag.as_ref()) {
        let value = tag.value.trim().to_string();
        let slot = match tag.key.to_ascii_lowercase().as_str() {
            "ar" => &mut meta.ar,
            "ti" => &mut meta.ti,
            "al" => &mut meta.al,
            "by" => &mut meta.by,
            "length" => &mut meta.length,
            k if k == OFFSET_KEY => continue,
            _ => {
                meta.other.push(tag.clone());
                continue;
            }
        };
        slot.get_or_insert(value);
    }
    meta
}
