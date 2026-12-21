/*
 * The one table of the formats each kind of file write handles. The refusals read it, and the front
 * end reads it through `write_formats` for its offers and switch notes, so a format joins a kind by
 * one entry here.
 */

// -- Local Imports --
use crate::dto::WriteFormats;
use crate::splice::Format;

/// A kind of write into a music file.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum WriteKind {
    Trim,
    Tags,
    Lyrics,
}

const TRIM: &[Format] = &[Format::Opus, Format::Wav, Format::Flac, Format::Mp3];
const TAGS: &[Format] = &[Format::Wav, Format::Flac, Format::Mp3, Format::M4a];
const LYRICS: &[Format] = &[Format::Wav, Format::Flac, Format::Mp3, Format::M4a];

/// The formats `kind` writes.
pub fn formats(kind: WriteKind) -> &'static [Format] {
    match kind {
        WriteKind::Trim => TRIM,
        WriteKind::Tags => TAGS,
        WriteKind::Lyrics => LYRICS,
    }
}

/// Whether `kind` writes files of `format`.
pub fn writable(kind: WriteKind, format: Format) -> bool {
    formats(kind).contains(&format)
}

/// The lowercase id the front end names a format by.
pub fn format_id(format: Format) -> &'static str {
    match format {
        Format::Wav => "wav",
        Format::Flac => "flac",
        Format::Mp3 => "mp3",
        Format::M4a => "m4a",
        Format::Opus => "opus",
    }
}

/// The whole table, by format id.
pub fn write_formats() -> WriteFormats {
    let ids = |kind| {
        formats(kind)
            .iter()
            .map(|&f| format_id(f).to_string())
            .collect()
    };
    WriteFormats {
        trim: ids(WriteKind::Trim),
        tags: ids(WriteKind::Tags),
        lyrics: ids(WriteKind::Lyrics),
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn opus_wav_flac_and_mp3_are_trimmed_and_every_format_but_opus_takes_tags_and_lyrics() {
        assert!(writable(WriteKind::Trim, Format::Opus));
        for format in [Format::Wav, Format::Flac, Format::Mp3] {
            assert!(writable(WriteKind::Trim, format), "{format:?}");
            assert!(writable(WriteKind::Tags, format), "{format:?}");
        }
        assert!(!writable(WriteKind::Trim, Format::M4a));
        assert!(writable(WriteKind::Tags, Format::M4a));
        assert!(!writable(WriteKind::Tags, Format::Opus));
        for format in [Format::Wav, Format::Flac, Format::Mp3, Format::M4a] {
            assert!(writable(WriteKind::Lyrics, format), "{format:?}");
        }
        assert!(!writable(WriteKind::Lyrics, Format::Opus));
    }

    #[test]
    fn the_table_answers_as_the_front_end_reads_it() {
        let json = serde_json::to_value(write_formats()).unwrap();
        assert_eq!(
            json,
            serde_json::json!({ "trim": ["opus", "wav", "flac", "mp3"], "tags": ["wav", "flac", "mp3", "m4a"], "lyrics": ["wav", "flac", "mp3", "m4a"] })
        );
    }
}
