/*
 * The lyrics fields of a music file as its format's own walker reads them: ID3v2 USLT and SYLT
 * frames (an MP3's tag or a WAV's `id3 ` chunk), Vorbis LYRICS and UNSYNCEDLYRICS entries, and the
 * iTunes lyrics item. Each field is one unit, named by its locator and the hash of its stored
 * bytes, which is what a save compares the file against. Also the unit edit that writes new text
 * into a field, or adds the field when the file has none.
 */

// -- Library Imports --
use std::fs::File;
use std::io::{BufReader, Read, Seek, SeekFrom};
use std::path::Path;
use std::sync::atomic::AtomicBool;

// -- Local Imports --
use crate::dto::LyricsField;
use crate::file_writes::container::flac::walk_flac;
use crate::file_writes::container::id3v2::frame::{
    frame_bytes, pick_encoding, text_body, LATIN1, UTF16, UTF16BE, UTF8,
};
use crate::file_writes::container::id3v2::rebuild::{Change as FrameChange, FrameEdit};
use crate::file_writes::container::id3v2::{Tag, HEADER_LEN};
use crate::file_writes::container::mp3::tags::TagChanges as Mp3Changes;
use crate::file_writes::container::mp3::walk_mp3;
use crate::file_writes::container::mp4::ilst::{ItemChange, ItemEdit};
use crate::file_writes::container::mp4::walk_mp4;
use crate::file_writes::container::pace::Pace;
use crate::file_writes::container::riff::tags::TagChanges as WavChanges;
use crate::file_writes::container::riff::walk_riff;
use crate::file_writes::container::vorbis::{Change as CommentChange, CommentEdit};
use crate::file_writes::container::{Unit, UnitKey};
use crate::file_writes::stamp::StampEdits;
use crate::file_writes::verify::WalkError;
use crate::splice::Format;

const USLT: [u8; 4] = *b"USLT";
const SYLT: [u8; 4] = *b"SYLT";
const LYR: [u8; 4] = *b"\xA9lyr";
/// The Vorbis key a new lyrics entry gets.
const VORBIS_KEY: &[u8] = b"LYRICS";
/// The "no language" code a new USLT frame gets.
const NO_LANG: [u8; 3] = *b"XXX";
/// The SYLT content type of lyrics.
const SYLT_LYRICS: u8 = 1;

/// One lyrics field of a file.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct LyricsUnit {
    pub key: UnitKey,
    pub field: LyricsField,
    /// The text as stored; None for a SYLT frame, or a frame stored compressed or encrypted.
    pub text: Option<String>,
    /// The blake3 of the unit's bytes, in hex.
    pub hash: String,
    /// A SYLT frame, which is read-only.
    pub synced: bool,
    /// The language code of a USLT or SYLT frame as stored.
    pub lang: Option<[u8; 3]>,
    /// The encoding byte of a readable USLT or SYLT frame.
    pub encoding: Option<u8>,
}

/// The tag a lyrics edit goes into, as the walk found it.
#[derive(Debug, Clone, PartialEq, Eq)]
pub enum Shape {
    /// An MP3's ID3v2 tag, None when it has none.
    Mp3(Option<Tag>),
    /// A WAV's `id3 ` chunk tag, None when it has none.
    Wav(Option<Tag>),
    Flac,
    M4a,
}

/// A file's lyrics fields in file order, and the tag an edit goes into.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct Fields {
    pub shape: Shape,
    pub units: Vec<LyricsUnit>,
    /// Why the file cannot take a new lyrics tag: a mirror tag that a new tag would hide.
    pub no_new_tag: Option<&'static str>,
}

/// The lyrics fields of the file at `path`. None for a format with no tag writer.
pub fn read_fields(path: &Path) -> Result<Option<Fields>, WalkError> {
    let Some(format) = Format::from_source(path).filter(|f| *f != Format::Opus) else {
        return Ok(None);
    };
    let (flag, never) = (AtomicBool::new(false), || false);
    let mut pace = Pace::new(&flag, &never);
    let mut reader = BufReader::new(File::open(path)?);
    fields_of(&mut reader, format, &mut pace).map(Some)
}

/// `read_fields` over an open file of a known format.
pub fn fields_of<R: Read + Seek>(
    reader: &mut R,
    format: Format,
    pace: &mut Pace,
) -> Result<Fields, WalkError> {
    let len = reader.seek(SeekFrom::End(0))?;
    let mut no_new_tag = None;
    let (shape, units) = match format {
        Format::Mp3 => {
            let mp3 = walk_mp3(reader, len, pace)?;
            if mp3.tag.is_none() && (mp3.v1.is_some() || mp3.ape.is_some()) {
                no_new_tag = Some("an id3v1 or ape tag and no id3v2 tag");
            }
            let units = id3_units(reader, mp3.tag.as_ref())?;
            (Shape::Mp3(mp3.tag), units)
        }
        Format::Wav => {
            let riff = walk_riff(reader, len, pace)?;
            let tag = riff.id3().map(|found| found.tag.clone());
            if tag.is_none() && riff.info().is_some() {
                no_new_tag = Some("an info list and no id3 chunk");
            }
            let units = id3_units(reader, tag.as_ref())?;
            (Shape::Wav(tag), units)
        }
        Format::Flac => {
            let flac = walk_flac(reader, len, pace)?;
            let entries = flac.comment().map_or(&[][..], |c| &c.entries[..]);
            (Shape::Flac, vorbis_units(reader, entries)?)
        }
        Format::M4a => {
            let mp4 = walk_mp4(reader, len, pace)?;
            let items: Vec<&Unit> = match mp4.tag_path()[2] {
                Some(ilst) => ilst.children().iter().filter_map(|n| n.unit()).collect(),
                None => Vec::new(),
            };
            (Shape::M4a, ilst_units(reader, &items)?)
        }
        Format::Opus => return Err(WalkError::Unparsed("no tag writer".to_string())),
    };
    Ok(Fields {
        shape,
        units,
        no_new_tag,
    })
}

/// The unit edit that writes `text` into `unit`, or adds a new field when `unit` is None.
pub fn edits(fields: &Fields, unit: Option<&LyricsUnit>, text: &str) -> Result<StampEdits, String> {
    if text.contains('\0') {
        return Err("the lyrics hold a null character".to_string());
    }
    if unit.is_none() {
        if let Some(why) = fields.no_new_tag {
            return Err(why.to_string());
        }
    }
    let occurrence = |id: &[u8]| match unit {
        Some(u) => u.key.occurrence,
        None => fields.units.iter().filter(|u| u.key.id == id).count() as u32,
    };
    Ok(match &fields.shape {
        Shape::Mp3(tag) | Shape::Wav(tag) => {
            let fresh = Tag::fresh(0);
            let tag = tag.as_ref().unwrap_or(&fresh);
            let change = FrameChange {
                id: USLT,
                occurrence: occurrence(&USLT),
                edit: FrameEdit::Raw(uslt_frame(tag, unit, text)?),
            };
            match fields.shape {
                Shape::Mp3(_) => StampEdits::Mp3(Mp3Changes {
                    id3: vec![change],
                    v1: Vec::new(),
                    v1_raw: None,
                }),
                _ => StampEdits::Wav(WavChanges {
                    info: Vec::new(),
                    restore: None,
                    id3: vec![change],
                }),
            }
        }
        Shape::Flac => {
            let key = unit.map_or(VORBIS_KEY.to_vec(), |u| u.key.id.clone());
            StampEdits::Flac(vec![CommentChange {
                occurrence: occurrence(&key),
                key,
                edit: CommentEdit::Text(text.to_string()),
            }])
        }
        Shape::M4a => StampEdits::M4a(vec![ItemChange {
            id: LYR,
            occurrence: occurrence(&LYR),
            edit: ItemEdit::Text(vec![text.to_string()]),
        }]),
    })
}

// A USLT frame holding `text`. An existing frame keeps its language, description, status flags
// and, where it can hold the text, its encoding; a new one has no language and no description.
fn uslt_frame(tag: &Tag, unit: Option<&LyricsUnit>, text: &str) -> Result<Vec<u8>, String> {
    let frame = match unit {
        Some(u) => Some(
            tag.frames
                .iter()
                .find(|f| f.unit.key == u.key)
                .ok_or("the lyrics frame is gone")?,
        ),
        None => None,
    };
    if frame.is_some_and(|f| f.flags[1] != 0) {
        return Err("the lyrics frame is stored encoded".to_string());
    }
    let lang = unit.and_then(|u| u.lang).unwrap_or(NO_LANG);
    let desc = unit.and_then(|u| u.field.desc.clone()).unwrap_or_default();
    let values = [desc, text.to_string()];
    let encoding = pick_encoding(tag.major, unit.and_then(|u| u.encoding), &values);
    let mut body = vec![encoding];
    body.extend_from_slice(&lang);
    body.extend_from_slice(&text_body(encoding, &values)[1..]);
    let status = frame.map_or(0, |f| f.flags[0]);
    frame_bytes(USLT, status, tag.sizes, &body)
        .ok_or_else(|| "the lyrics are too large".to_string())
}

// ---- Reading ----

fn id3_units<R: Read + Seek>(
    reader: &mut R,
    tag: Option<&Tag>,
) -> Result<Vec<LyricsUnit>, WalkError> {
    let Some(tag) = tag else {
        return Ok(Vec::new());
    };
    let mut out = Vec::new();
    for frame in &tag.frames {
        let id = frame.id();
        if id != USLT && id != SYLT {
            continue;
        }
        let bytes = unit_bytes(reader, &frame.unit)?;
        let body = &bytes[HEADER_LEN as usize..];
        // A frame stored compressed or encrypted is listed, so a save can name it, but not read.
        let readable = frame.flags[1] == 0 && body.len() >= 4;
        let (lang, rest) = match readable {
            true => (Some(&body[1..4]), &body[4..]),
            false => (None, &[][..]),
        };
        let (desc, text) = match (readable, id == SYLT) {
            (false, _) => (None, None),
            (true, true) => {
                // Timestamp format and content type come before the description.
                if rest.len() < 2 || rest[1] != SYLT_LYRICS {
                    continue;
                }
                (split_terminated(body[0], &rest[2..]).map(|(d, _)| d), None)
            }
            (true, false) => match split_terminated(body[0], rest) {
                Some((desc, text)) => (Some(desc), decode(body[0], text)),
                None => (None, None),
            },
        };
        out.push(LyricsUnit {
            field: LyricsField {
                key: latin1(&id),
                lang: lang.and_then(lang_label),
                desc: desc.filter(|d| !d.is_empty()),
                occurrence: frame.unit.key.occurrence,
            },
            key: frame.unit.key.clone(),
            text,
            hash: frame.unit.blake3.to_hex().to_string(),
            synced: id == SYLT,
            lang: lang.and_then(|l| l.try_into().ok()),
            encoding: readable.then_some(body[0]),
        });
    }
    Ok(out)
}

fn vorbis_units<R: Read + Seek>(
    reader: &mut R,
    entries: &[Unit],
) -> Result<Vec<LyricsUnit>, WalkError> {
    let mut out = Vec::new();
    for entry in entries {
        let id = &entry.key.id;
        if !id.eq_ignore_ascii_case(b"LYRICS") && !id.eq_ignore_ascii_case(b"UNSYNCEDLYRICS") {
            continue;
        }
        let bytes = unit_bytes(reader, entry)?;
        let value = bytes.get(4 + id.len() + 1..).unwrap_or_default();
        out.push(plain_unit(
            entry,
            String::from_utf8_lossy(value).into_owned(),
        ));
    }
    Ok(out)
}

fn ilst_units<R: Read + Seek>(
    reader: &mut R,
    items: &[&Unit],
) -> Result<Vec<LyricsUnit>, WalkError> {
    let mut out = Vec::new();
    for item in items.iter().filter(|u| u.key.id == LYR) {
        let bytes = unit_bytes(reader, item)?;
        let mut unit = plain_unit(item, String::new());
        unit.text = item_text(bytes.get(8..).unwrap_or_default());
        out.push(unit);
    }
    Ok(out)
}

fn plain_unit(unit: &Unit, text: String) -> LyricsUnit {
    LyricsUnit {
        key: unit.key.clone(),
        field: LyricsField {
            key: latin1(&unit.key.id),
            lang: None,
            desc: None,
            occurrence: unit.key.occurrence,
        },
        text: Some(text),
        hash: unit.blake3.to_hex().to_string(),
        synced: false,
        lang: None,
        encoding: None,
    }
}

// The text of an item's first `data` box when it holds UTF-8: size, type, kind, locale, then the
// text up to the box end.
fn item_text(body: &[u8]) -> Option<String> {
    if body.len() < 16 || &body[4..8] != b"data" || body[8..12] != [0, 0, 0, 1] {
        return None;
    }
    let size = u32::from_be_bytes(body[..4].try_into().ok()?) as usize;
    let text = body.get(16..size.min(body.len()))?;
    Some(String::from_utf8_lossy(text).into_owned())
}

fn unit_bytes<R: Read + Seek>(reader: &mut R, unit: &Unit) -> std::io::Result<Vec<u8>> {
    let mut bytes = vec![0u8; (unit.range.end - unit.range.start) as usize];
    reader.seek(SeekFrom::Start(unit.range.start))?;
    reader.read_exact(&mut bytes)?;
    Ok(bytes)
}

// An id as stored, one char per byte, so the iTunes lyrics atom reads as its copyright-sign name.
fn latin1(id: &[u8]) -> String {
    id.iter().map(|&b| char::from(b)).collect()
}

// Three ASCII letters other than the "no language" marker, lowercased, as the lyrics reader labels
// a frame's language.
fn lang_label(lang: &[u8]) -> Option<String> {
    let ok = lang.iter().all(u8::is_ascii_alphabetic) && !lang.eq_ignore_ascii_case(b"XXX");
    ok.then(|| String::from_utf8_lossy(lang).to_ascii_lowercase())
}

// A terminated string in `encoding` and the bytes after its terminator. None for an encoding
// ID3v2 does not define or a string with no terminator.
fn split_terminated(encoding: u8, bytes: &[u8]) -> Option<(String, &[u8])> {
    let end = match encoding {
        LATIN1 | UTF8 => bytes.iter().position(|&b| b == 0)?,
        UTF16 | UTF16BE => (0..bytes.len() / 2)
            .map(|i| i * 2)
            .find(|&i| bytes[i] == 0 && bytes[i + 1] == 0)?,
        _ => return None,
    };
    let width = if matches!(encoding, UTF16 | UTF16BE) {
        2
    } else {
        1
    };
    Some((decode(encoding, &bytes[..end])?, &bytes[end + width..]))
}

// Text in `encoding`, trailing terminators dropped. None for an encoding ID3v2 does not define.
fn decode(encoding: u8, bytes: &[u8]) -> Option<String> {
    let text = match encoding {
        LATIN1 => bytes.iter().map(|&b| char::from(b)).collect(),
        UTF8 => String::from_utf8_lossy(bytes).into_owned(),
        UTF16 | UTF16BE => {
            let mut units: Vec<u16> = bytes
                .as_chunks::<2>()
                .0
                .iter()
                .map(|&p| u16::from_be_bytes(p))
                .collect();
            let swap = match units.first() {
                Some(0xFEFF) => {
                    units.remove(0);
                    false
                }
                Some(0xFFFE) => {
                    units.remove(0);
                    true
                }
                _ => encoding == UTF16,
            };
            let units: Vec<u16> = units
                .into_iter()
                .map(|u| if swap { u.swap_bytes() } else { u })
                .collect();
            String::from_utf16_lossy(&units)
        }
        _ => return None,
    };
    Some(text.trim_end_matches('\0').to_string())
}
