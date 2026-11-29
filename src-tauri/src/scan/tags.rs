/*
 * Reading one file's tags with lofty. Numeric tags (track, disc, year) are pulled as their
 * raw strings, not lofty's parsed integers, so the single numeric-parsing boundary stays in
 * normalize.rs. A file lofty cannot open is not dropped: it yields default (all-None) tags and
 * the failure, so the caller still indexes it from its path and stats and records it.
 */

// -- Library Imports --
use std::path::Path;

use lofty::file::FileType;
use lofty::prelude::{Accessor, AudioFile, ItemKey, TaggedFileExt};
use lofty::tag::Tag;

// -- Cover Imports --
use crate::covers::{art_key, read_with_art, ArtFile};

// -- Lyrics Imports --
use crate::lyrics::model::LyricsKind;
use crate::lyrics::source::tags_kind;

// -- Type Imports --
use super::issues::{classify, describe, Reason};
use super::rating::{stars_from_comments, stars_from_popm, stars_from_text};
use crate::model::RawTags;

/// Why a file's tags could not be read. `reason` is None when the file vanished before the read,
/// which is not recorded as an issue.
pub struct TagFailure {
    pub reason: Option<Reason>,
    pub detail: String,
}

/// Reads the primary tag and duration from one file. Returns the tags plus a flag that is true
/// when lofty could not parse the file.
pub fn read_tags(path: &Path) -> (RawTags, bool) {
    let (raw, failure) = read_tags_detailed(path);
    (raw, failure.is_some())
}

/// Reads the primary tag and duration from one file, with the failure when lofty could not parse
/// it, in which case the tags are all None and only the duration is missing. `has_embedded_cover`,
/// `lyrics` and `rating` are always set here (Some) - any file lofty opens, tags or not, and any file it
/// cannot, counts as examined, so the row never stays NULL.
pub fn read_tags_detailed(path: &Path) -> (RawTags, Option<TagFailure>) {
    let art = match read_with_art(path) {
        Ok(a) => a,
        Err(err) => {
            let failure = TagFailure {
                reason: classify(&err),
                detail: describe(&err),
            };
            return (
                RawTags {
                    has_embedded_cover: Some(false),
                    genres: Some(Vec::new()),
                    lyrics: Some(LyricsKind::None),
                    rating: Some(0),
                    ..RawTags::default()
                },
                Some(failure),
            );
        }
    };
    let mut raw = raw_from_art(&art);
    raw.lyrics = Some(art.id3_lyrics().unwrap_or_else(|| tags_kind(art.tagged())));
    (raw, None)
}

/// The tags, duration and cover key of a file lofty has parsed.
pub fn raw_from_art(art: &ArtFile) -> RawTags {
    let tagged = art.tagged();
    let mut raw = RawTags {
        duration_secs: Some(tagged.properties().duration().as_secs_f64()),
        has_embedded_cover: Some(false),
        genres: Some(Vec::new()),
        ..RawTags::default()
    };

    if let Some(tag) = tagged.primary_tag().or_else(|| tagged.first_tag()) {
        raw.title = tag.title().map(|c| c.into_owned());
        raw.artist = tag.artist().map(|c| c.into_owned());
        raw.album = tag.album().map(|c| c.into_owned());
        raw.genre = tag.genre().map(|c| c.into_owned());
        raw.genres = Some(tag.get_strings(ItemKey::Genre).map(str::to_string).collect());
        raw.album_artist = tag.get_string(ItemKey::AlbumArtist).map(str::to_string);
        raw.track_no = tag.get_string(ItemKey::TrackNumber).map(str::to_string);
        raw.disc_no = tag.get_string(ItemKey::DiscNumber).map(str::to_string);
        raw.year = tag
            .get_string(ItemKey::Year)
            .or_else(|| tag.get_string(ItemKey::RecordingDate))
            .map(str::to_string);
        read_replaygain(tag, tagged.file_type() == FileType::Opus, &mut raw);
    }
    raw.rating = Some(file_rating(art));

    // Rides the file already read, so it costs no extra read: one hash pass over the picture bytes
    // and a header parse, no decode.
    let cover = art.cover();
    raw.has_embedded_cover = Some(cover.is_some());
    raw.cover_art = cover.and_then(|picture| art_key(picture.data()));
    raw
}

/// The file's rating in whole stars, 0 when it has none. The native fields win when the format has
/// them; otherwise the generic tag's rating strings are read as text.
fn file_rating(art: &ArtFile) -> u8 {
    if let Some(fields) = art.ratings() {
        return match stars_from_popm(&fields.popm) {
            0 => stars_from_comments(&fields.text),
            stars => stars,
        };
    }
    let tagged = art.tagged();
    tagged
        .primary_tag()
        .or_else(|| tagged.first_tag())
        .into_iter()
        .flat_map(|tag| tag.get_strings(ItemKey::Popularimeter))
        .map(|text| stars_from_text("RATING", text))
        .find(|stars| *stars > 0)
        .unwrap_or(0)
}

/// Fills the four ReplayGain fields from the tag. lofty maps `REPLAYGAIN_*` for ID3v2 (TXXX), Vorbis
/// comments (FLAC, Ogg) and MP4 freeform atoms; other containers read as untagged. Opus ignores the
/// `REPLAYGAIN_*` gains, as its spec does, and reads `R128_TRACK_GAIN` / `R128_ALBUM_GAIN` instead: a
/// Q7.8 fixed-point integer relative to -23 LUFS, stored as plain dB with no reference shift.
fn read_replaygain(tag: &Tag, opus: bool, raw: &mut RawTags) {
    let text = |key| tag.get_string(key).map(str::to_string);
    raw.rg_track_peak = text(ItemKey::ReplayGainTrackPeak);
    raw.rg_album_peak = text(ItemKey::ReplayGainAlbumPeak);
    if opus {
        raw.rg_track_gain = r128_db(tag.get_string(ItemKey::R128TrackGain));
        raw.rg_album_gain = r128_db(tag.get_string(ItemKey::R128AlbumGain));
    } else {
        raw.rg_track_gain = text(ItemKey::ReplayGainTrackGain);
        raw.rg_album_gain = text(ItemKey::ReplayGainAlbumGain);
    }
}

/// An R128 gain tag (a Q7.8 integer, 256 units per dB) as a "<db> dB" string; None when not an integer.
fn r128_db(value: Option<&str>) -> Option<String> {
    let q78 = value?.trim().parse::<i32>().ok()?;
    Some(format!("{} dB", f64::from(q78) / 256.0))
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::covers::test_support::{
        minimal_mp4, png_bytes, png_picture, write_mp4_with_pictures,
    };
    use lofty::config::WriteOptions;
    use lofty::mp4::{Atom, AtomData, AtomIdent, Ilst};
    use lofty::prelude::TagExt;
    use lofty::tag::TagType;

    // A temp file path unique to this test, removed when dropped.
    struct TempFile(std::path::PathBuf);

    impl TempFile {
        fn new(name: &str) -> Self {
            let dir = std::env::temp_dir();
            Self(dir.join(format!("plisto_rg_{}_{name}", std::process::id())))
        }
    }

    impl Drop for TempFile {
        fn drop(&mut self) {
            let _ = std::fs::remove_file(&self.0);
        }
    }

    // Three silent MPEG-1 Layer III frames (128 kbps, 44.1 kHz), enough for lofty to open the file.
    fn minimal_mp3() -> Vec<u8> {
        let mut v = Vec::new();
        for _ in 0..3 {
            v.extend_from_slice(&[0xFF, 0xFB, 0x90, 0x00]);
            v.extend_from_slice(&[0u8; 413]);
        }
        v
    }

    fn minimal_flac() -> Vec<u8> {
        let mut v = b"fLaC".to_vec();
        v.push(0x80);
        v.extend_from_slice(&[0x00, 0x00, 0x22]);
        v.extend_from_slice(&[0u8; 34]);
        v
    }

    // The Ogg page CRC: polynomial 0x04C11DB7, no reflection, zero start.
    fn ogg_crc(data: &[u8]) -> u32 {
        let mut crc = 0u32;
        for &byte in data {
            crc ^= u32::from(byte) << 24;
            for _ in 0..8 {
                crc = if crc & 0x8000_0000 != 0 {
                    (crc << 1) ^ 0x04C1_1DB7
                } else {
                    crc << 1
                };
            }
        }
        crc
    }

    // One Ogg page holding a single packet.
    fn ogg_page(flags: u8, granule: u64, seq: u32, packet: &[u8]) -> Vec<u8> {
        let mut segments = vec![255u8; packet.len() / 255];
        segments.push((packet.len() % 255) as u8);
        let mut page = b"OggS".to_vec();
        page.push(0);
        page.push(flags);
        page.extend_from_slice(&granule.to_le_bytes());
        page.extend_from_slice(&1u32.to_le_bytes());
        page.extend_from_slice(&seq.to_le_bytes());
        page.extend_from_slice(&0u32.to_le_bytes());
        page.push(segments.len() as u8);
        page.extend_from_slice(&segments);
        page.extend_from_slice(packet);
        let crc = ogg_crc(&page);
        page[22..26].copy_from_slice(&crc.to_le_bytes());
        page
    }

    // A minimal Ogg Opus stream whose OpusTags carry `comments`, plus one audio page for the length.
    fn opus_with_comments(comments: &[&str]) -> Vec<u8> {
        let mut head = b"OpusHead".to_vec();
        head.extend_from_slice(&[1, 2]);
        head.extend_from_slice(&312u16.to_le_bytes());
        head.extend_from_slice(&48_000u32.to_le_bytes());
        head.extend_from_slice(&0u16.to_le_bytes());
        head.push(0);

        let mut tags = b"OpusTags".to_vec();
        let vendor = b"plisto-test";
        tags.extend_from_slice(&(vendor.len() as u32).to_le_bytes());
        tags.extend_from_slice(vendor);
        tags.extend_from_slice(&(comments.len() as u32).to_le_bytes());
        for comment in comments {
            tags.extend_from_slice(&(comment.len() as u32).to_le_bytes());
            tags.extend_from_slice(comment.as_bytes());
        }

        let mut file = ogg_page(0x02, 0, 0, &head);
        file.extend(ogg_page(0, 0, 1, &tags));
        file.extend(ogg_page(0x04, 48_000, 2, &[0xF8, 0xFF, 0xFE]));
        file
    }

    // Writes `bytes` to a temp file, tags it with the four ReplayGain keys through lofty, and reads it.
    fn tagged_read(name: &str, bytes: Vec<u8>, tag_type: TagType) -> RawTags {
        let file = TempFile::new(name);
        std::fs::write(&file.0, bytes).unwrap();
        let mut tag = Tag::new(tag_type);
        tag.insert_text(ItemKey::ReplayGainTrackGain, "-6.52 dB".to_string());
        tag.insert_text(ItemKey::ReplayGainTrackPeak, "0.988553".to_string());
        tag.insert_text(ItemKey::ReplayGainAlbumGain, "-7.10 dB".to_string());
        tag.insert_text(ItemKey::ReplayGainAlbumPeak, "0.999".to_string());
        tag.save_to_path(&file.0, WriteOptions::default()).unwrap();
        let (raw, errored) = read_tags(&file.0);
        assert!(!errored, "{name} should parse");
        raw
    }

    fn assert_four(raw: &RawTags) {
        assert_eq!(raw.rg_track_gain.as_deref(), Some("-6.52 dB"));
        assert_eq!(raw.rg_track_peak.as_deref(), Some("0.988553"));
        assert_eq!(raw.rg_album_gain.as_deref(), Some("-7.10 dB"));
        assert_eq!(raw.rg_album_peak.as_deref(), Some("0.999"));
    }

    #[test]
    fn id3v2_txxx_replaygain_reads_back() {
        assert_four(&tagged_read("a.mp3", minimal_mp3(), TagType::Id3v2));
    }

    #[test]
    fn flac_vorbis_comment_replaygain_reads_back() {
        assert_four(&tagged_read(
            "a.flac",
            minimal_flac(),
            TagType::VorbisComments,
        ));
    }

    #[test]
    fn m4a_freeform_replaygain_reads_back() {
        let file = TempFile::new("a.m4a");
        std::fs::write(&file.0, minimal_mp4()).unwrap();
        let mut ilst = Ilst::new();
        for (name, value) in [
            ("replaygain_track_gain", "-6.52 dB"),
            ("replaygain_track_peak", "0.988553"),
            ("replaygain_album_gain", "-7.10 dB"),
            ("replaygain_album_peak", "0.999"),
        ] {
            ilst.insert(Atom::new(
                AtomIdent::Freeform {
                    mean: "com.apple.iTunes".into(),
                    name: name.into(),
                },
                AtomData::UTF8(value.to_string()),
            ));
        }
        ilst.save_to_path(&file.0, WriteOptions::default()).unwrap();

        let (raw, errored) = read_tags(&file.0);
        assert!(!errored);
        assert_four(&raw);
    }

    #[test]
    fn opus_r128_gain_reads_as_unshifted_db() {
        let file = TempFile::new("a.opus");
        // -1280 / 256 = -5 dB; the REPLAYGAIN_TRACK_GAIN here is ignored for Opus.
        std::fs::write(
            &file.0,
            opus_with_comments(&[
                "R128_TRACK_GAIN=-1280",
                "R128_ALBUM_GAIN=384",
                "REPLAYGAIN_TRACK_GAIN=-9.00 dB",
                "REPLAYGAIN_TRACK_PEAK=0.75",
            ]),
        )
        .unwrap();

        let (raw, errored) = read_tags(&file.0);

        assert!(!errored);
        assert_eq!(raw.rg_track_gain.as_deref(), Some("-5 dB"));
        assert_eq!(raw.rg_album_gain.as_deref(), Some("1.5 dB"));
        assert_eq!(raw.rg_track_peak.as_deref(), Some("0.75"));
        assert_eq!(raw.rg_album_peak, None);
    }

    #[test]
    fn an_untagged_file_has_no_replaygain() {
        let file = TempFile::new("plain.flac");
        std::fs::write(&file.0, minimal_flac()).unwrap();

        let (raw, errored) = read_tags(&file.0);

        assert!(!errored);
        assert_eq!(raw.rg_track_gain, None);
        assert_eq!(raw.rg_album_peak, None);
    }

    #[test]
    fn r128_db_rejects_non_integers() {
        assert_eq!(r128_db(Some("-1280")).as_deref(), Some("-5 dB"));
        assert_eq!(r128_db(Some("loud")), None);
        assert_eq!(r128_db(None), None);
    }

    #[test]
    fn an_mp4_cover_reads_as_embedded() {
        let path = std::env::temp_dir().join(format!("plisto_scan_tags_{}.m4a", std::process::id()));
        write_mp4_with_pictures(&path, vec![png_picture(png_bytes(8, 8))]);

        let (raw, errored) = read_tags(&path);
        let _ = std::fs::remove_file(&path);

        assert!(!errored);
        assert_eq!(raw.has_embedded_cover, Some(true));
    }

    #[test]
    fn the_cover_key_is_the_picture_the_resolver_reads() {
        let path = std::env::temp_dir().join(format!("plisto_scan_key_{}.m4a", std::process::id()));
        write_mp4_with_pictures(&path, vec![png_picture(png_bytes(12, 6))]);

        let (raw, _) = read_tags(&path);
        let resolved = crate::covers::read_embedded_cover_bytes(&path);
        let _ = std::fs::remove_file(&path);

        let key = raw.cover_art.expect("the cover is keyed");
        assert_eq!(Some(key.clone()), resolved.as_deref().and_then(art_key));
        assert_eq!((key.width, key.height), (12, 6));
    }

    #[test]
    fn a_file_without_a_cover_has_no_key() {
        let file = TempFile::new("nokey.flac");
        std::fs::write(&file.0, minimal_flac()).unwrap();

        let (raw, _) = read_tags(&file.0);

        assert_eq!(raw.has_embedded_cover, Some(false));
        assert_eq!(raw.cover_art, None);
    }

    fn opus_genres(name: &str, comments: &[&str]) -> RawTags {
        let file = TempFile::new(name);
        std::fs::write(&file.0, opus_with_comments(comments)).unwrap();
        let (raw, errored) = read_tags(&file.0);
        assert!(!errored);
        raw
    }

    #[test]
    fn a_file_without_a_genre_reads_an_empty_list() {
        let raw = opus_genres("none.opus", &["TITLE=Song"]);

        assert_eq!(raw.genres, Some(Vec::new()));
        assert_eq!(raw.genre, None);
    }

    #[test]
    fn one_genre_reads_as_a_one_item_list() {
        let raw = opus_genres("one.opus", &["GENRE=Rock"]);

        assert_eq!(raw.genres, Some(vec!["Rock".to_string()]));
        assert_eq!(raw.genre.as_deref(), Some("Rock"));
    }

    #[test]
    fn several_genres_read_in_order_and_a_separator_stays_inside_its_value() {
        let raw = opus_genres("many.opus", &["GENRE=Rock", "GENRE=Pop; Soul", "GENRE=Jazz"]);

        assert_eq!(
            raw.genres,
            Some(vec![
                "Rock".to_string(),
                "Pop; Soul".to_string(),
                "Jazz".to_string()
            ])
        );
        assert_eq!(raw.genre.as_deref(), Some("Rock"), "raw_genre is the first value");
    }

    #[test]
    fn an_unreadable_file_still_gets_an_empty_list() {
        let file = TempFile::new("broken.mp3");
        std::fs::write(&file.0, b"").unwrap();

        let (raw, errored) = read_tags(&file.0);

        assert!(errored);
        assert_eq!(raw.genres, Some(Vec::new()), "so the forced re-read drains");
        assert_eq!(raw.lyrics, Some(LyricsKind::None), "so the lyrics re-read drains");
    }

    // A minimal Ogg Vorbis stream whose comment header carries `comments`, plus one audio page.
    fn vorbis_with_comments(comments: &[&str]) -> Vec<u8> {
        let mut ident = b"\x01vorbis".to_vec();
        ident.extend_from_slice(&0u32.to_le_bytes());
        ident.push(2);
        ident.extend_from_slice(&44_100u32.to_le_bytes());
        ident.extend_from_slice(&[0u8; 12]);
        ident.extend_from_slice(&[0xB8, 0x01]);

        let mut tags = b"\x03vorbis".to_vec();
        let vendor = b"plisto-test";
        tags.extend_from_slice(&(vendor.len() as u32).to_le_bytes());
        tags.extend_from_slice(vendor);
        tags.extend_from_slice(&(comments.len() as u32).to_le_bytes());
        for comment in comments {
            tags.extend_from_slice(&(comment.len() as u32).to_le_bytes());
            tags.extend_from_slice(comment.as_bytes());
        }
        tags.push(1);

        let mut file = ogg_page(0x02, 0, 0, &ident);
        file.extend(ogg_page(0, 0, 1, &tags));
        file.extend(ogg_page(0, 0, 2, b"\x05vorbis\x00"));
        file.extend(ogg_page(0x04, 44_100, 3, &[0u8; 4]));
        file
    }

    fn rating_of(name: &str, bytes: Vec<u8>) -> Option<u8> {
        let file = TempFile::new(name);
        std::fs::write(&file.0, bytes).unwrap();
        let (raw, errored) = read_tags(&file.0);
        assert!(!errored, "{name} should parse");
        raw.rating
    }

    #[test]
    fn opus_and_ogg_vorbis_read_their_rating_comments_natively() {
        let opus = |name, comments: &[&str]| rating_of(name, opus_with_comments(comments));
        assert_eq!(
            opus("r_email.opus", &["RATING:user@example.com=5"]),
            Some(5)
        );
        assert_eq!(opus("r_fmps.opus", &["fmps_rating=0.6"]), Some(3));
        assert_eq!(opus("r_none.opus", &["TITLE=Song"]), Some(0));

        let vorbis = |name, comments: &[&str]| rating_of(name, vorbis_with_comments(comments));
        assert_eq!(
            vorbis("r_email.ogg", &["Rating:user@example.com=40"]),
            Some(2)
        );
        assert_eq!(vorbis("r_fmps.ogg", &["FMPS_RATING=0.8"]), Some(4));
        assert_eq!(vorbis("r_none.ogg", &["TITLE=Song"]), Some(0));
    }

    #[test]
    fn the_lyrics_kind_is_the_best_the_tags_hold() {
        let none = opus_genres("ly_none.opus", &["TITLE=Song"]);
        let plain = opus_genres("ly_plain.opus", &["LYRICS=Just words"]);
        let synced = opus_genres(
            "ly_synced.opus",
            &["UNSYNCEDLYRICS=Just words", "LYRICS=[00:01.00]Timed"],
        );

        assert_eq!(none.lyrics, Some(LyricsKind::None));
        assert_eq!(plain.lyrics, Some(LyricsKind::Plain));
        assert_eq!(synced.lyrics, Some(LyricsKind::Synced));
    }

    // Reads an ID3v2.4 MP3 holding `frames` through the scan's reader.
    fn id3_lyrics(name: &str, frames: Vec<Vec<u8>>) -> Option<LyricsKind> {
        use crate::lyrics::probe_p2::{minimal_mp3, synchsafe};
        let body = frames.concat();
        let mut bytes = b"ID3".to_vec();
        bytes.extend_from_slice(&[4, 0, 0]);
        bytes.extend_from_slice(&synchsafe(body.len()));
        bytes.extend(body);
        bytes.extend(minimal_mp3());
        let file = TempFile::new(name);
        std::fs::write(&file.0, bytes).unwrap();
        let (raw, errored) = read_tags(&file.0);
        assert!(!errored, "{name} should parse");
        raw.lyrics
    }

    #[test]
    fn the_lyrics_kind_of_an_id3v2_tag_reads_sylt_and_uslt() {
        use crate::lyrics::probe_p2::{raw_sylt, raw_uslt};
        let plain = id3_lyrics("ly_uslt.mp3", vec![raw_uslt(4, b"eng", "", "Just words")]);
        let lrc = id3_lyrics(
            "ly_uslt_lrc.mp3",
            vec![raw_uslt(4, b"eng", "", "[00:01.00]Timed")],
        );
        let ms = id3_lyrics(
            "ly_sylt_ms.mp3",
            vec![
                raw_uslt(4, b"eng", "", "Just words"),
                raw_sylt(4, 2, "", &[(1000, "Timed")]),
            ],
        );
        // Frame units need the audio's frame size, read in the same pass.
        let frames = id3_lyrics("ly_sylt_frames.mp3", vec![raw_sylt(4, 1, "", &[(38, "Timed")])]);
        let bare = id3_lyrics("ly_id3_bare.mp3", Vec::new());

        assert_eq!(plain, Some(LyricsKind::Plain));
        assert_eq!(lrc, Some(LyricsKind::Synced));
        assert_eq!(ms, Some(LyricsKind::Synced));
        assert_eq!(frames, Some(LyricsKind::Synced));
        assert_eq!(bare, Some(LyricsKind::None));
    }
}
