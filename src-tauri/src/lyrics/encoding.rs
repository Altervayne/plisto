/*
 * Turns lyrics file bytes into text. Order: a byte order mark, then strict UTF-8, then a chardetng
 * guess among the legacy encodings; a forced encoding skips all three and only strips a BOM. A guess needs a few lines of text
 * to be right, so a short legacy file may need the forced path.
 */

// -- Library Imports --
use std::io::Read;

use chardetng::{EncodingDetector, Iso2022JpDetection, Utf8Detection};
use encoding_rs::Encoding;

// -- Local Imports --
use super::model::EncodingOrigin;

/// The largest lyrics file read. Anything bigger is not a lyrics file.
pub const MAX_LYRICS_BYTES: usize = 1024 * 1024;

#[derive(Debug, Clone, PartialEq, Eq)]
pub enum LyricsError {
    TooLarge,
    UnknownEncoding(String),
    Io(std::io::ErrorKind),
}

impl std::fmt::Display for LyricsError {
    fn fmt(&self, f: &mut std::fmt::Formatter<'_>) -> std::fmt::Result {
        match self {
            LyricsError::TooLarge => f.write_str("lyrics file is larger than 1 MiB"),
            LyricsError::UnknownEncoding(label) => write!(f, "unknown text encoding: {label}"),
            LyricsError::Io(kind) => write!(f, "could not read the lyrics file: {kind}"),
        }
    }
}

impl std::error::Error for LyricsError {}

/// Decoded text and how it was decoded. `bom` is whether one was found and stripped; `malformed` is
/// whether any bytes were replaced with U+FFFD.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct Decoded {
    pub text: String,
    pub encoding: &'static Encoding,
    pub origin: EncodingOrigin,
    pub bom: bool,
    pub malformed: bool,
}

/// Reads at most `MAX_LYRICS_BYTES`, failing rather than truncating a bigger source.
pub fn read_capped<R: Read>(reader: R) -> Result<Vec<u8>, LyricsError> {
    let mut bytes = Vec::new();
    reader
        .take(MAX_LYRICS_BYTES as u64 + 1)
        .read_to_end(&mut bytes)
        .map_err(|e| LyricsError::Io(e.kind()))?;
    if bytes.len() > MAX_LYRICS_BYTES {
        return Err(LyricsError::TooLarge);
    }
    Ok(bytes)
}

/// Decodes `bytes`, with `forced` an encoding label ("windows-1252", "gbk", "shift_jis", ...) that
/// overrides detection.
pub fn decode(bytes: &[u8], forced: Option<&str>) -> Result<Decoded, LyricsError> {
    if bytes.len() > MAX_LYRICS_BYTES {
        return Err(LyricsError::TooLarge);
    }
    if let Some(label) = forced {
        let encoding = Encoding::for_label(label.trim().as_bytes())
            .filter(|&e| e != encoding_rs::REPLACEMENT)
            .ok_or_else(|| LyricsError::UnknownEncoding(label.to_string()))?;
        // Any recognised BOM is dropped, even one naming another encoding: its bytes are never text.
        let bom_len = Encoding::for_bom(bytes).map_or(0, |(_, len)| len);
        return Ok(decode_as(bytes, bom_len, encoding, EncodingOrigin::Forced));
    }
    if let Some((encoding, bom_len)) = Encoding::for_bom(bytes) {
        return Ok(decode_as(bytes, bom_len, encoding, EncodingOrigin::Bom));
    }
    if let Ok(text) = std::str::from_utf8(bytes) {
        return Ok(Decoded {
            text: text.to_string(),
            encoding: encoding_rs::UTF_8,
            origin: EncodingOrigin::Utf8,
            bom: false,
            malformed: false,
        });
    }
    Ok(decode_as(bytes, 0, guess(bytes), EncodingOrigin::Guess))
}

fn decode_as(
    bytes: &[u8],
    bom_len: usize,
    encoding: &'static Encoding,
    origin: EncodingOrigin,
) -> Decoded {
    let (text, malformed) = encoding.decode_without_bom_handling(&bytes[bom_len..]);
    Decoded {
        text: text.into_owned(),
        encoding,
        origin,
        bom: bom_len > 0,
        malformed,
    }
}

/// The likeliest legacy encoding. UTF-8 is excluded: the strict check already ruled it out.
fn guess(bytes: &[u8]) -> &'static Encoding {
    let mut detector = EncodingDetector::new(Iso2022JpDetection::Deny);
    detector.feed(bytes, true);
    detector.guess(None, Utf8Detection::Deny)
}
