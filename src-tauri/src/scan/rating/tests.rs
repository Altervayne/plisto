use super::fixtures::*;
use super::{popm_stars, stars_from_comments, stars_from_popm, stars_from_text};
use crate::covers::read_art_from;
use crate::scan::raw_from_art;
use lofty::mp4::AtomData;
use lofty::probe::Probe;
use std::io::Cursor;

/// The rating the scan stores for a file holding `bytes`.
fn scanned(bytes: Vec<u8>) -> Option<u8> {
    let probe = Probe::new(Cursor::new(bytes)).guess_file_type().unwrap();
    raw_from_art(&read_art_from(probe).unwrap()).rating
}

fn frames(list: &[(&str, u8)]) -> Vec<(String, u8)> {
    list.iter().map(|(e, b)| (e.to_string(), *b)).collect()
}

fn fields(list: &[(&str, &str)]) -> Vec<(String, String)> {
    list.iter()
        .map(|(k, v)| (k.to_string(), v.to_string()))
        .collect()
}

#[test]
fn every_popm_fixture_maps_on_the_native_byte() {
    assert_eq!(scanned(mp3_with_popm(3, &[popm(WMP, 196, 5)])), Some(4));
    assert_eq!(
        scanned(mp3_with_popm(3, &[popm(MUSICBEE, 242, 0)])),
        Some(5)
    );
    assert_eq!(scanned(mp3_with_popm(3, &[popm(MUSICBEE, 13, 0)])), Some(1));
    assert_eq!(scanned(mp3_with_popm(3, &[popm(PICARD, 153, 0)])), Some(3));
    assert_eq!(scanned(mp3_with_popm(3, &[popm(OTHER, 200, 1)])), Some(4));
    assert_eq!(scanned(mp3_with_popm(4, &[popm(WMP, 128, 7)])), Some(3));
    assert_eq!(scanned(wav_with_id3(3, &[popm(WMP, 255, 2)])), Some(5));
}

#[test]
fn a_popm_byte_of_zero_is_unrated_not_one_star() {
    assert_eq!(scanned(mp3_with_popm(3, &[popm(MUSICBEE, 0, 12)])), Some(0));
    assert_eq!(scanned(mp3_with_popm(3, &[popm(WMP, 0, 3)])), Some(0));
    assert_eq!(scanned(mp3_with_popm(3, &[popm("", 0, 9)])), Some(0));
}

#[test]
fn two_popm_frames_follow_the_provider_order() {
    // MusicBee outranks WMP whatever the file order.
    assert_eq!(
        scanned(mp3_with_popm(
            3,
            &[popm(WMP, 64, 0), popm(MUSICBEE, 255, 0)]
        )),
        Some(5)
    );
    // A counter-only MusicBee frame never hides the WMP rating beside it.
    assert_eq!(
        scanned(mp3_with_popm(3, &[popm(WMP, 64, 0), popm(MUSICBEE, 0, 4)])),
        Some(2)
    );
    assert_eq!(
        stars_from_popm(&frames(&[(OTHER, 255), (PICARD, 102), (WMP, 1)])),
        1,
        "WMP before Picard before any other"
    );
    assert_eq!(stars_from_popm(&frames(&[(OTHER, 255), (PICARD, 102)])), 2);
    assert_eq!(stars_from_popm(&[]), 0);
}

#[test]
fn popm_bands_and_the_picard_scale() {
    for (byte, stars) in [
        (1, 1),
        (31, 1),
        (32, 2),
        (95, 2),
        (96, 3),
        (159, 3),
        (160, 4),
        (223, 4),
        (224, 5),
        (255, 5),
    ] {
        assert_eq!(popm_stars(WMP, byte), stars, "WMP {byte}");
        assert_eq!(popm_stars(OTHER, byte), stars, "other {byte}");
    }
    for (byte, stars) in [
        (0, 0),
        (25, 0),
        (26, 1),
        (51, 1),
        (76, 1),
        (77, 2),
        (255, 5),
    ] {
        assert_eq!(popm_stars(PICARD, byte), stars, "Picard {byte}");
    }
}

#[test]
fn every_vorbis_fixture_maps_as_recorded() {
    let flac = |pairs: &[(&str, &str)]| scanned(flac_with_comments(pairs));
    for (value, stars) in [
        ("80", 4),
        ("4", 4),
        ("5", 5),
        ("50", 3),
        ("100", 5),
        ("0", 0),
        ("abc", 0),
    ] {
        assert_eq!(flac(&[("RATING", value)]), Some(stars), "RATING={value}");
    }
    assert_eq!(flac(&[("rating", "60")]), Some(3), "keys match in any case");
    assert_eq!(flac(&[("RATING:user@example.com", "80")]), Some(4));
    assert_eq!(
        flac(&[("RATING:user@example.com", "5")]),
        Some(5),
        "1-5 is stars"
    );
    assert_eq!(flac(&[("FMPS_RATING", "0.8")]), Some(4));
    assert_eq!(flac(&[("fmps_rating", "1.0")]), Some(5));
    assert_eq!(
        flac(&[
            ("RATING", "100"),
            ("FMPS_RATING", "0.4"),
            ("RATING:user@example.com", "40"),
        ]),
        Some(5),
        "plain RATING first"
    );
    assert_eq!(
        flac(&[
            ("FMPS_RATING", "0.4"),
            ("RATING:user@example.com", "60"),
            ("RATING", "0")
        ]),
        Some(3),
        "a zero RATING never hides the next reading"
    );
    assert_eq!(
        flac(&[("TITLE", "Song")]),
        Some(0),
        "no rating field reads 0"
    );
}

#[test]
fn vorbis_five_fifty_and_a_hundred() {
    assert_eq!(stars_from_text("RATING", "5"), 5);
    assert_eq!(stars_from_text("RATING", "50"), 3);
    assert_eq!(stars_from_text("RATING", "100"), 5);
}

#[test]
fn the_text_rule_edges() {
    for (text, stars) in [
        ("4", 4),
        ("5", 5),
        ("6", 0),
        ("9", 0),
        ("10", 1),
        ("29", 1),
        ("30", 2),
        ("49", 2),
        ("70", 4),
        ("90", 5),
        ("101", 0),
        ("-3", 0),
        ("2.5", 3),
        (" 80 ", 4),
        ("abc", 0),
        ("NaN", 0),
        ("", 0),
    ] {
        assert_eq!(stars_from_text("RATING", text), stars, "{text:?}");
    }
    for (text, stars) in [
        ("0", 0),
        ("0.1", 1),
        ("0.5", 3),
        ("1", 5),
        ("1.2", 0),
        ("x", 0),
    ] {
        assert_eq!(stars_from_text("FMPS_RATING", text), stars, "FMPS {text:?}");
    }
    assert_eq!(stars_from_comments(&fields(&[("COMMENT", "80")])), 0);
}

#[test]
fn m4a_rate_reads_as_text_or_integer() {
    assert_eq!(scanned(m4a_with_rate(AtomData::UTF8("80".into()))), Some(4));
    assert_eq!(scanned(m4a_with_rate(AtomData::UTF8("4".into()))), Some(4));
    assert_eq!(scanned(m4a_with_rate(AtomData::SignedInteger(80))), Some(4));
}

#[test]
fn riff_irtd_reads_like_vorbis_rating() {
    assert_eq!(scanned(wav_with_irtd("80")), Some(4));
    assert_eq!(scanned(wav_with_irtd("4")), Some(4));
}

#[test]
fn an_unreadable_file_drains_with_zero() {
    let path =
        std::env::temp_dir().join(format!("plisto_rating_broken_{}.mp3", std::process::id()));
    std::fs::write(&path, b"").unwrap();
    let (raw, errored) = crate::scan::read_tags(&path);
    let _ = std::fs::remove_file(&path);

    assert!(errored);
    assert_eq!(
        raw.rating,
        Some(0),
        "so the re-read rule never asks for it again"
    );
}

#[test]
fn popm_in_an_adts_aac_and_an_aiff_reads_the_native_byte() {
    let aac = |frames: &[Popm]| scanned(aac_with_id3(id3_tag(3, frames)));
    assert_eq!(aac(&[popm(WMP, 196, 5)]), Some(4));
    assert_eq!(aac(&[popm(MUSICBEE, 0, 2)]), Some(0));

    assert_eq!(scanned(aiff_with_id3(3, &[popm(WMP, 255, 2)])), Some(5));
    assert_eq!(scanned(aiff_with_id3(3, &[popm(MUSICBEE, 0, 2)])), Some(0));
}

/// An MP3 whose ID3v2 tag holds the POPM frames, then a `TXXX:FMPS_Rating` with `fmps`.
fn mp3_with_fmps(frames: &[Popm], fmps: &str) -> Vec<u8> {
    let mut file = id3_tag_with(3, frames, &[txxx_frame(3, "FMPS_Rating", fmps)]);
    file.extend(crate::lyrics::probe_p2::minimal_mp3());
    file
}

#[test]
fn an_fmps_txxx_frame_reads_after_the_popm_frames() {
    assert_eq!(scanned(mp3_with_fmps(&[], "0.8")), Some(4));
    assert_eq!(scanned(mp3_with_fmps(&[popm(WMP, 64, 0)], "1.0")), Some(2));
    assert_eq!(
        scanned(mp3_with_fmps(&[popm(MUSICBEE, 0, 3)], "0.6")),
        Some(3),
        "a counter-only frame never hides it"
    );
    assert_eq!(scanned(mp3_with_fmps(&[], "abc")), Some(0));
}
