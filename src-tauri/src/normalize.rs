/*
 * The single boundary from a raw tag set to a persistable row. Everything here is pure and
 * deterministic: no disk, no clock, no globals. The clock and file stats are injected by the
 * caller so the same inputs always yield the same TrackRecord, which is what the tests lean on.
 */

// -- Library Imports --
use std::path::Path;

use unicode_normalization::UnicodeNormalization;

// -- Type Imports --
use crate::model::{RawTags, TrackRecord};

// The audio extensions we index. Lowercase; membership is tested case-insensitively.
const AUDIO_EXTS: &[&str] = &[
    "mp3", "flac", "m4a", "aac", "alac", "opus", "ogg", "wav", "wma", "ape",
];

/// Builds the normalized row for one file from its raw tags and file stats. `source_path` is
/// the on-disk path; `size_bytes`/`mtime` come from the file, `scanned_at` from the caller's
/// clock. Empty or whitespace tags collapse to None, numerics are parsed from their leading
/// integer, `ext` is lowercased and `source_path` is stored as its canonical dedup key.
/// `display_path` keeps the same input with its real case, for display.
pub fn normalize_track(
    source_path: &str,
    size_bytes: i64,
    mtime: i64,
    scanned_at: i64,
    raw: &RawTags,
) -> TrackRecord {
    let path = Path::new(source_path);
    let filename = path
        .file_name()
        .map(|s| s.to_string_lossy().into_owned())
        .unwrap_or_default();
    let ext = path
        .extension()
        .map(|s| s.to_string_lossy().to_lowercase())
        .unwrap_or_default();

    TrackRecord {
        source_path: normalize_path_key(source_path),
        // The real-case input, before folding: what filename and ext are derived from.
        display_path: source_path.to_string(),
        filename,
        ext,
        size_bytes,
        mtime,
        duration_secs: raw.duration_secs,
        raw_title: clean_text(&raw.title),
        raw_artist: clean_text(&raw.artist),
        raw_album: clean_text(&raw.album),
        raw_album_artist: clean_text(&raw.album_artist),
        raw_track_no: parse_leading_int(&raw.track_no),
        raw_disc_no: parse_leading_int(&raw.disc_no),
        raw_year: parse_leading_int(&raw.year),
        raw_genre: clean_text(&raw.genre),
        raw_genres: raw.genres.as_ref().map(|g| genres_json(g)),
        has_embedded_cover: raw.has_embedded_cover,
        rg_track_gain: parse_gain_db(&raw.rg_track_gain),
        rg_track_peak: parse_peak(&raw.rg_track_peak),
        rg_album_gain: parse_gain_db(&raw.rg_album_gain),
        rg_album_peak: parse_peak(&raw.rg_album_peak),
        cover_art: raw.cover_art.clone(),
        lyrics_tags: raw.lyrics.map(|k| k.as_str().to_string()),
        lyrics_sidecar: None,
        raw_rating: raw.rating.map(i64::from),
        scanned_at,
    }
}

/// The stored form of a file's genre values: a JSON array of the strings exactly as read, so a value
/// that holds a separator stays one value.
fn genres_json(genres: &[String]) -> String {
    serde_json::to_string(genres).unwrap_or_else(|_| "[]".to_string())
}

/// Lexical canonicalization for the dedup key only. Purely string-level so it never touches
/// disk and works on paths whose file no longer exists. On Windows separators fold to `\` and
/// the whole path lowercases, so one file cannot land as two rows under different casing.
/// Idempotent: running it on its own output changes nothing.
pub fn normalize_path_key(path: &str) -> String {
    #[cfg(windows)]
    {
        path.replace('/', "\\").to_lowercase()
    }
    #[cfg(not(windows))]
    {
        path.to_string()
    }
}

/// The folder a track belongs to: the parent directory of its stored source path. Pure and
/// string-level, so it folds the same way `source_path` is stored and never touches disk - a
/// folder cover set on import resolves back on read, and the image sweep keys against the same
/// value. A path with no parent yields the empty string.
pub fn folder_of(source_path: &str) -> String {
    Path::new(source_path)
        .parent()
        .map(|p| p.to_string_lossy().into_owned())
        .unwrap_or_default()
}

/// The folded identity key for a genre name, the sibling of normalize_path_key for genre dedup.
/// Collapses the display text to its comparison form: internal whitespace runs squeeze to a single
/// space, ends are trimmed, the text is NFC-normalized so accents compare by content not encoding,
/// and it lowercases. Slashes are left alone - unlike a path, a genre may legitimately contain one.
/// So "  Rock  ", "rock", and "ROCK" fold together, as do "Hip Hop" and "hip  hop". Idempotent.
pub fn normalize_genre_key(name: &str) -> String {
    let collapsed = name.split_whitespace().collect::<Vec<_>>().join(" ");
    collapsed.nfc().collect::<String>().to_lowercase()
}

/// True when `ext` is one of the audio extensions we index. Case-insensitive and tolerant of
/// a leading dot.
pub fn is_audio(ext: &str) -> bool {
    let ext = ext.trim_start_matches('.').to_lowercase();
    AUDIO_EXTS.contains(&ext.as_str())
}

/// True when a stored file's (size, mtime) differs from what is on disk now, meaning the row
/// must be re-read. Unchanged stats mean the row can be skipped without reopening the file.
pub fn needs_rescan(stored: (i64, i64), current: (i64, i64)) -> bool {
    stored != current
}

/// True when a row must be re-read: either its stats changed, or its art, genres, lyrics or rating were
/// never examined. `art_known` is false for a row whose `has_embedded_cover`, `raw_genres`, `lyrics_tags`
/// or `raw_rating` is still NULL, so a legacy row is re-read once to fill them and skipped on every later
/// pass after.
pub fn needs_reread(stored: (i64, i64), current: (i64, i64), art_known: bool) -> bool {
    needs_rescan(stored, current) || !art_known
}

/// Trims a tag and drops it to None when empty. A blank or whitespace-only tag is the same as
/// no tag: we never persist an empty string.
pub(crate) fn clean_text(opt: &Option<String>) -> Option<String> {
    opt.as_deref()
        .map(str::trim)
        .filter(|s| !s.is_empty())
        .map(str::to_string)
}

/// Parses a ReplayGain gain tag ("-6.52 dB", "+3.1", "-6.52dB") to dB, clamped to [-30, 30].
/// Anything that is not a finite number maps to None.
fn parse_gain_db(opt: &Option<String>) -> Option<f64> {
    let raw = opt.as_deref()?.trim();
    let number = match raw.len().checked_sub(2) {
        Some(at) if raw.is_char_boundary(at) && raw[at..].eq_ignore_ascii_case("db") => {
            raw[..at].trim_end()
        }
        _ => raw,
    };
    let value = number.parse::<f64>().ok().filter(|v| v.is_finite())?;
    Some(value.clamp(-30.0, 30.0))
}

/// Parses a ReplayGain peak tag (linear amplitude) to a value in (0, 10]. Zero, negative and
/// non-finite values map to None; a larger value clamps to 10.
fn parse_peak(opt: &Option<String>) -> Option<f64> {
    let value = opt
        .as_deref()?
        .trim()
        .parse::<f64>()
        .ok()
        .filter(|v| v.is_finite() && *v > 0.0)?;
    Some(value.min(10.0))
}

/// Parses the leading integer out of a messy numeric tag: "3/12" -> 3, "1997-01-01" -> 1997,
/// "" or a non-numeric value -> None. Only leading ASCII digits are read.
fn parse_leading_int(opt: &Option<String>) -> Option<i64> {
    let raw = opt.as_deref()?.trim();
    let digits: String = raw.chars().take_while(char::is_ascii_digit).collect();
    if digits.is_empty() {
        None
    } else {
        digits.parse::<i64>().ok()
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn tags() -> RawTags {
        RawTags::default()
    }

    #[test]
    fn empty_and_whitespace_tags_become_none() {
        let raw = RawTags {
            title: Some(String::new()),
            artist: Some("   ".to_string()),
            album: Some("\t\n".to_string()),
            ..tags()
        };
        let rec = normalize_track("/music/song.mp3", 10, 20, 99, &raw);
        assert_eq!(rec.raw_title, None);
        assert_eq!(rec.raw_artist, None);
        assert_eq!(rec.raw_album, None);
    }

    #[test]
    fn genres_are_stored_as_a_json_array_exactly_as_read() {
        let raw = RawTags {
            genre: Some("Rock".to_string()),
            genres: Some(vec![" Rock ".to_string(), "Pop; Soul".to_string()]),
            ..tags()
        };
        let rec = normalize_track("/music/song.mp3", 10, 20, 99, &raw);
        assert_eq!(rec.raw_genres.as_deref(), Some(r#"[" Rock ","Pop; Soul"]"#));
        assert_eq!(rec.raw_genre.as_deref(), Some("Rock"));

        let none = RawTags {
            genres: Some(Vec::new()),
            ..tags()
        };
        let rec = normalize_track("/music/song.mp3", 10, 20, 99, &none);
        assert_eq!(rec.raw_genres.as_deref(), Some("[]"));

        let unread = normalize_track("/music/song.mp3", 10, 20, 99, &tags());
        assert_eq!(unread.raw_genres, None, "an unread set stays NULL");
    }

    #[test]
    fn tags_are_trimmed() {
        let raw = RawTags {
            title: Some("  Hello  ".to_string()),
            ..tags()
        };
        let rec = normalize_track("/music/song.mp3", 10, 20, 99, &raw);
        assert_eq!(rec.raw_title.as_deref(), Some("Hello"));
    }

    #[test]
    fn track_no_parses_leading_integer() {
        let raw = RawTags {
            track_no: Some("3/12".to_string()),
            ..tags()
        };
        let rec = normalize_track("/music/song.mp3", 10, 20, 99, &raw);
        assert_eq!(rec.raw_track_no, Some(3));
    }

    #[test]
    fn year_parses_leading_integer() {
        let raw = RawTags {
            year: Some("1997-01-01".to_string()),
            ..tags()
        };
        let rec = normalize_track("/music/song.mp3", 10, 20, 99, &raw);
        assert_eq!(rec.raw_year, Some(1997));
    }

    fn gain(s: &str) -> Option<f64> {
        parse_gain_db(&Some(s.to_string()))
    }

    fn peak(s: &str) -> Option<f64> {
        parse_peak(&Some(s.to_string()))
    }

    #[test]
    fn gain_parses_db_strings() {
        assert_eq!(gain("-6.52 dB"), Some(-6.52));
        assert_eq!(gain("-6.52dB"), Some(-6.52));
        assert_eq!(gain("+3.10 DB"), Some(3.1));
        assert_eq!(gain("  0 "), Some(0.0));
        assert_eq!(gain("-6.52"), Some(-6.52));
    }

    #[test]
    fn gain_clamps_and_rejects_garbage() {
        assert_eq!(gain("-45 dB"), Some(-30.0));
        assert_eq!(gain("99.9"), Some(30.0));
        for junk in ["", "dB", "loud", "nan", "inf dB", "-inf", "1.2.3 dB", "d"] {
            assert_eq!(gain(junk), None, "{junk:?}");
        }
        assert_eq!(parse_gain_db(&None), None);
    }

    #[test]
    fn peak_is_positive_and_capped() {
        assert_eq!(peak("0.988553"), Some(0.988553));
        assert_eq!(peak("25"), Some(10.0));
        for junk in ["0", "-0.5", "", "nan", "inf", "peak"] {
            assert_eq!(peak(junk), None, "{junk:?}");
        }
    }

    #[test]
    fn replaygain_fields_land_on_the_record() {
        let raw = RawTags {
            rg_track_gain: Some("-6.52 dB".into()),
            rg_track_peak: Some("0.9".into()),
            rg_album_gain: Some("junk".into()),
            rg_album_peak: None,
            ..tags()
        };
        let rec = normalize_track("/m/a.mp3", 1, 2, 3, &raw);
        assert_eq!(rec.rg_track_gain, Some(-6.52));
        assert_eq!(rec.rg_track_peak, Some(0.9));
        assert_eq!(rec.rg_album_gain, None);
        assert_eq!(rec.rg_album_peak, None);
    }

    #[test]
    fn non_numeric_numeric_tag_is_none() {
        let raw = RawTags {
            disc_no: Some("side A".to_string()),
            year: Some("unknown".to_string()),
            ..tags()
        };
        let rec = normalize_track("/music/song.mp3", 10, 20, 99, &raw);
        assert_eq!(rec.raw_disc_no, None);
        assert_eq!(rec.raw_year, None);
    }

    #[test]
    fn ext_is_lowercased_and_filename_derived() {
        let rec = normalize_track("/music/Folder/Song.FLAC", 10, 20, 99, &tags());
        assert_eq!(rec.ext, "flac");
        assert_eq!(rec.filename, "Song.FLAC");
    }

    #[test]
    fn display_path_keeps_the_real_input() {
        let rec = normalize_track("/Music/Folder/Song.FLAC", 10, 20, 99, &tags());
        assert_eq!(rec.display_path, "/Music/Folder/Song.FLAC");
        // On Windows the dedup key folds case while display_path does not.
        if cfg!(windows) {
            assert_ne!(rec.source_path, rec.display_path);
        }
    }

    #[test]
    fn path_key_is_idempotent() {
        let once = normalize_path_key("/Music/Sub/Song.mp3");
        let twice = normalize_path_key(&once);
        assert_eq!(once, twice);
    }

    #[test]
    fn path_key_case_folds_on_windows() {
        let a = normalize_path_key("C:\\Music\\Song.mp3");
        let b = normalize_path_key("c:\\music\\song.MP3");
        if cfg!(windows) {
            assert_eq!(a, b);
        } else {
            assert_ne!(a, b);
        }
    }

    #[test]
    fn genre_key_folds_case_and_surrounding_whitespace() {
        let a = normalize_genre_key("  Rock  ");
        let b = normalize_genre_key("rock");
        let c = normalize_genre_key("ROCK");
        assert_eq!(a, b);
        assert_eq!(b, c);
    }

    #[test]
    fn genre_key_collapses_internal_whitespace() {
        assert_eq!(
            normalize_genre_key("Hip Hop"),
            normalize_genre_key("hip  hop")
        );
    }

    #[test]
    fn genre_key_folds_non_ascii_case() {
        assert_eq!(
            normalize_genre_key("Éléctro"),
            normalize_genre_key("éléctro")
        );
    }

    #[test]
    fn genre_key_keeps_slashes() {
        // A path key would fold a slash; a genre must keep it, so these stay distinct.
        assert_ne!(
            normalize_genre_key("rock/pop"),
            normalize_genre_key("rock pop")
        );
    }

    #[test]
    fn genre_key_is_idempotent() {
        let once = normalize_genre_key("  Drum & Bass  ");
        let twice = normalize_genre_key(&once);
        assert_eq!(once, twice);
    }

    #[test]
    fn audio_membership_is_case_insensitive() {
        assert!(is_audio("mp3"));
        assert!(is_audio("FLAC"));
        assert!(is_audio(".Opus"));
        assert!(is_audio("ape"));
        assert!(!is_audio("txt"));
        assert!(!is_audio("jpg"));
        assert!(!is_audio(""));
    }

    #[test]
    fn rescan_only_when_stats_change() {
        assert!(!needs_rescan((100, 200), (100, 200)));
        assert!(needs_rescan((100, 200), (101, 200)));
        assert!(needs_rescan((100, 200), (100, 201)));
    }

    #[test]
    fn reread_drains_unexamined_art_then_settles() {
        // Unchanged stats, art already examined: nothing to do.
        assert!(!needs_reread((100, 200), (100, 200), true));
        // Unchanged stats, art never examined: re-read once to fill the flag.
        assert!(needs_reread((100, 200), (100, 200), false));
        // Changed stats always re-read, whatever the art state.
        assert!(needs_reread((100, 200), (101, 200), true));
        assert!(needs_reread((100, 200), (101, 200), false));
    }
}
