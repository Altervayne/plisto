/*
 * The lyrics section that ends an `Inspected` answer: the first embedded lyrics source of the file, as
 * text, with its kind and language code. The section is read leniently: one that fails any check (its
 * length, UTF-8, its kind, its language, a text that does not parse to the kind it claims) costs only
 * the lyrics, and the rest of the payload is skipped without being kept, so the tags still come back.
 * The text's length is checked before any buffer is sized for it. Main parses the text, which is
 * bounded by `LYRICS_MAX`; no other byte of the file reaches main's parser.
 */

// -- Library Imports --
use std::io::Read;

// -- Local Imports --
use super::decode::Payload;
use super::*;
use crate::lyrics::lrc::parse_str;
use crate::lyrics::model::LyricsKind;

// Source flag, kind, language flag and code, text length.
const LYRICS_HEAD: usize = 1 + 1 + 1 + 3 + 4;

/// The longest lyrics text an `Inspected` answer carries, in bytes: what fits one frame after the
/// largest tag texts.
pub const LYRICS_MAX: usize = WIRE_FRAME_MAX as usize - inspect::TAGS_MAX as usize - LYRICS_HEAD;

/// The first embedded lyrics source of a file. `lang` is three lowercase ASCII letters.
#[derive(Clone, Debug, PartialEq, Eq)]
pub struct InspectedLyrics {
    /// Never `LyricsKind::None`, and always the kind `text` parses to.
    pub kind: LyricsKind,
    pub lang: Option<String>,
    pub text: String,
}

impl InspectedLyrics {
    /// The lyrics, once every check the reader runs passes.
    pub fn checked(self) -> Option<InspectedLyrics> {
        check(&self).is_ok().then_some(self)
    }
}

fn check(lyrics: &InspectedLyrics) -> Result<(), WireError> {
    check_len(lyrics.text.len())?;
    if let Some(lang) = &lyrics.lang {
        check_lang(lang.as_bytes())?;
    }
    if lyrics.kind == LyricsKind::None || parse_str(&lyrics.text).kind != lyrics.kind {
        return Err(WireError::BadLyrics);
    }
    Ok(())
}

fn check_lang(lang: &[u8]) -> Result<[u8; 3], WireError> {
    match <[u8; 3]>::try_from(lang) {
        Ok(code) if code.iter().all(u8::is_ascii_lowercase) => Ok(code),
        _ => Err(WireError::BadLyrics),
    }
}

fn check_len(len: usize) -> Result<usize, WireError> {
    if len == 0 || len > LYRICS_MAX {
        return Err(WireError::BadLyrics);
    }
    Ok(len)
}

pub(super) fn put_lyrics(
    out: &mut Vec<u8>,
    lyrics: &Option<InspectedLyrics>,
) -> Result<(), WireError> {
    let Some(lyrics) = lyrics else {
        out.push(0);
        return Ok(());
    };
    check(lyrics)?;
    let kind = match lyrics.kind {
        LyricsKind::Plain => 0,
        LyricsKind::Synced => 1,
        _ => 2,
    };
    out.extend([1, kind]);
    match &lyrics.lang {
        Some(lang) => {
            out.push(1);
            out.extend(lang.as_bytes());
        }
        None => out.push(0),
    }
    out.extend((lyrics.text.len() as u32).to_le_bytes());
    out.extend(lyrics.text.as_bytes());
    Ok(())
}

/// The lyrics section, which runs to the end of the payload. A section that fails its checks is None
/// and the rest of the payload is skipped; only a stream that breaks is an error.
pub(super) fn read_lyrics<R: Read>(
    p: &mut Payload<'_, R>,
) -> Result<Option<InspectedLyrics>, WireError> {
    match section(p) {
        Err(e @ (WireError::Torn | WireError::Io(_))) => Err(e),
        Err(_) => {
            p.skip_rest()?;
            Ok(None)
        }
        Ok(lyrics) => Ok(lyrics),
    }
}

fn section<R: Read>(p: &mut Payload<'_, R>) -> Result<Option<InspectedLyrics>, WireError> {
    if p.left() == 0 {
        return Ok(None);
    }
    if !p.flag("lyrics")? {
        return match p.left() {
            0 => Ok(None),
            _ => Err(WireError::BadLyrics),
        };
    }
    let kind = match p.tag("lyrics_kind", 3)? {
        0 => LyricsKind::Plain,
        1 => LyricsKind::Synced,
        _ => LyricsKind::Words,
    };
    let lang = if p.flag("lang")? {
        let code = check_lang(&p.array::<3>()?)?;
        Some(String::from_utf8_lossy(&code).into_owned())
    } else {
        None
    };
    // The text is the last field: a length other than what is left is malformed.
    let len = check_len(p.u32()? as usize)?;
    if len != p.left() as usize {
        return Err(WireError::BadLyrics);
    }
    let text = String::from_utf8(p.bytes(len)?).map_err(|_| WireError::BadLyrics)?;
    let lyrics = InspectedLyrics { kind, lang, text };
    check(&lyrics)?;
    Ok(Some(lyrics))
}
