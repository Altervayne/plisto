/*
 * Lyrics files: the one LRC parser and serializer the app has. A document keeps every line's raw text,
 * so reading a file and writing it back untouched gives the same bytes, re-encoded to UTF-8 at most.
 */

pub mod cache;
pub mod encoding;
pub mod lrc;
// TODO: drop the dead_code allows once the trim shift calls offset::shift and a caller reads timeline.
#[allow(dead_code)]
pub mod model;
#[allow(dead_code)]
pub mod offset;
pub mod serialize;
pub mod source;

#[cfg(test)]
pub(crate) mod probe_p2;
#[cfg(test)]
mod source_tests;
#[cfg(test)]
mod tests;

// -- Local Imports --
use encoding::{decode, LyricsError};
use model::LyricsDoc;

/// The blake3 hash of a lyrics file's bytes, in hex: what a save compares the file on disk against.
pub fn content_hash(bytes: &[u8]) -> String {
    blake3::hash(bytes).to_hex().to_string()
}

/// Decodes and parses a lyrics file's bytes, with `forced` an encoding label that overrides detection.
pub fn parse_bytes(bytes: &[u8], forced: Option<&str>) -> Result<LyricsDoc, LyricsError> {
    Ok(lrc::parse(decode(bytes, forced)?))
}
