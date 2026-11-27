/*
 * Lyrics files: the one LRC parser and serializer the app has. A document keeps every line's raw text,
 * so reading a file and writing it back untouched gives the same bytes, re-encoded to UTF-8 at most.
 */

// TODO: drop the dead_code allows once lyrics_for_track and lyrics_save call into this module.
#[allow(dead_code)]
pub mod encoding;
#[allow(dead_code)]
pub mod lrc;
#[allow(dead_code)]
pub mod model;
#[allow(dead_code)]
pub mod offset;
#[allow(dead_code)]
pub mod serialize;

#[cfg(test)]
mod probe_p2;
#[cfg(test)]
mod tests;

// -- Local Imports --
use encoding::{decode, LyricsError};
use model::LyricsDoc;

/// Decodes and parses a lyrics file's bytes, with `forced` an encoding label that overrides detection.
#[allow(dead_code)]
pub fn parse_bytes(bytes: &[u8], forced: Option<&str>) -> Result<LyricsDoc, LyricsError> {
    Ok(lrc::parse(decode(bytes, forced)?))
}
