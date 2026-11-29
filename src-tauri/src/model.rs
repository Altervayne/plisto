/*
 * Domain types for a scanned track. RawTags is the unparsed tag set read from one file;
 * TrackRecord is the normalized row that lands in the `tracks` table. The two are split so
 * the messy input and the clean, persistable output never get confused: normalize.rs is the
 * only bridge between them. CoverRecord is the sibling persistable row for the `covers`
 * manifest, filled by the covers module's normalize_cover.
 */

// -- Type Imports --
use crate::lyrics::model::LyricsKind;

/// The raw tag set read from a single file, before any parsing or cleanup. Every field is
/// optional because a file may carry none of them, and the numeric fields stay strings here
/// because tags routinely hold junk like "3/12" or "1997-01-01" that only means something
/// after normalization. `has_embedded_cover` is Some once a file has been examined for art,
/// None only on a default set that no reader has filled.
#[derive(Debug, Clone, Default, PartialEq)]
pub struct RawTags {
    pub title: Option<String>,
    pub artist: Option<String>,
    pub album: Option<String>,
    pub album_artist: Option<String>,
    pub track_no: Option<String>,
    pub disc_no: Option<String>,
    pub year: Option<String>,
    pub genre: Option<String>,
    // Every genre value in the file, in order and as read; `genre` is the first. None only on a
    // default set that no reader has filled; a file with no genre reads as an empty list.
    pub genres: Option<Vec<String>>,
    pub duration_secs: Option<f64>,
    pub has_embedded_cover: Option<bool>,
    // ReplayGain strings as tagged ("-6.52 dB", "0.98"); parsed in normalize.rs. An Opus
    // `R128_*_GAIN` is converted to dB relative to its -23 LUFS reference, unshifted.
    pub rg_track_gain: Option<String>,
    pub rg_track_peak: Option<String>,
    pub rg_album_gain: Option<String>,
    pub rg_album_peak: Option<String>,
    // The key of the cover picture, None when the file has none or its header does not read.
    pub cover_art: Option<ArtKey>,
    // The best lyrics kind the file's tags hold; None only on a default set no scan reader has filled.
    pub lyrics: Option<LyricsKind>,
    // The file's own rating in whole stars 0-5, 0 when it has none; None only on a default set no scan
    // reader has filled.
    pub rating: Option<u8>,
}

/// The key of one piece of art: the blake3 hex of its raw bytes, which its cached thumbnails are
/// named by, and its pixel size read from the image header.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct ArtKey {
    pub hash: String,
    pub width: i64,
    pub height: i64,
}

/// A normalized, persistable row matching the `tracks` schema one-to-one. Absent tags are
/// None (never an empty string), numerics are parsed integers, `source_path` is the canonical
/// dedup key and `ext` is lowercased. `display_path` is the same path with its real case kept,
/// for display. The DB assigns `id`, so it is not carried here. `has_embedded_cover` is
/// tri-state: None means the file was never examined for art (the drain sentinel), Some(false)
/// examined with none, Some(true) examined with art. The `rg_*` fields are tag ReplayGain: gains in
/// dB within [-30, 30], peaks as linear amplitude in (0, 10], None when untagged or unparsable.
/// `cover_art` fills the three `art_*` columns together, or leaves all three NULL.
#[derive(Debug, Clone, PartialEq)]
pub struct TrackRecord {
    pub source_path: String,
    pub display_path: String,
    pub filename: String,
    pub ext: String,
    pub size_bytes: i64,
    pub mtime: i64,
    pub duration_secs: Option<f64>,
    pub raw_title: Option<String>,
    pub raw_artist: Option<String>,
    pub raw_album: Option<String>,
    pub raw_album_artist: Option<String>,
    pub raw_track_no: Option<i64>,
    pub raw_disc_no: Option<i64>,
    pub raw_year: Option<i64>,
    pub raw_genre: Option<String>,
    // A JSON array of the file's genre values; NULL (None) is the drain sentinel for a legacy row.
    pub raw_genres: Option<String>,
    pub has_embedded_cover: Option<bool>,
    pub rg_track_gain: Option<f64>,
    pub rg_track_peak: Option<f64>,
    pub rg_album_gain: Option<f64>,
    pub rg_album_peak: Option<f64>,
    pub cover_art: Option<ArtKey>,
    // The stored form of RawTags::lyrics; NULL (None) is the drain sentinel for a legacy row.
    pub lyrics_tags: Option<String>,
    // The `.lrc` beside the file, None when there is none. Filled by the scan, not by normalize.
    pub lyrics_sidecar: Option<SidecarLyrics>,
    // RawTags::rating; NULL (None) is the drain sentinel for a row not yet read for it.
    pub raw_rating: Option<i64>,
    pub scanned_at: i64,
}

/// What a scan knows of a track's `.lrc` sidecar: what it holds and the size and mtime it was read at,
/// so a later pass re-reads it alone when either moves.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub struct SidecarLyrics {
    pub kind: LyricsKind,
    pub size: i64,
    pub mtime: i64,
}

/// A normalized, persistable row matching the `covers` schema. `content_hash` is the blake3
/// hex over the raw art bytes and is both the dedup key and the on-disk thumbnail key
/// (`<content_hash>_<size>.jpg`), so no path column is stored. `source_kind` is one of
/// "embedded", "adjacent", "imported". Built only by covers::normalize_cover; the DB assigns
/// `id`, so it is not carried here.
#[derive(Debug, Clone, PartialEq)]
pub struct CoverRecord {
    pub content_hash: String,
    pub source_kind: String,
    pub origin_path: Option<String>,
    pub width: i64,
    pub height: i64,
    pub byte_len: i64,
    pub created_at: i64,
}
