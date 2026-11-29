// Pins what lofty 0.25 hands back for each rating layout, natively (the frame, comment or atom as
// stored) and through the generic `Tag` (`ItemKey::Popularimeter`). A crate update that changes
// either reading fails here first.

use super::fixtures::*;
use lofty::config::ParseOptions;
use lofty::file::{AudioFile, TaggedFileExt};
use lofty::flac::FlacFile;
use lofty::id3::v2::{Frame, Id3v2Tag};
use lofty::iff::wav::WavFile;
use lofty::mp4::{AtomData, AtomIdent, Mp4File};
use lofty::mpeg::MpegFile;
use lofty::probe::Probe;
use lofty::tag::ItemKey;
use std::io::Cursor;

fn opts() -> ParseOptions {
    ParseOptions::new().read_cover_art(false)
}

/// What the generic `Tag` of the file holds under `ItemKey::Popularimeter`, as stored strings.
fn generic_strings(bytes: &[u8]) -> Vec<String> {
    let tagged = Probe::new(Cursor::new(bytes))
        .guess_file_type()
        .unwrap()
        .read()
        .unwrap();
    match tagged.primary_tag().or_else(|| tagged.first_tag()) {
        Some(tag) => tag
            .get_strings(ItemKey::Popularimeter)
            .map(String::from)
            .collect(),
        None => vec!["<no tag>".to_string()],
    }
}

/// What `Tag::ratings()` parses out of the generic tag: `email:stars`.
fn generic_ratings(bytes: &[u8]) -> Vec<String> {
    let tagged = Probe::new(Cursor::new(bytes))
        .guess_file_type()
        .unwrap()
        .read()
        .unwrap();
    let Some(tag) = tagged.primary_tag().or_else(|| tagged.first_tag()) else {
        return Vec::new();
    };
    tag.ratings()
        .map(|r| format!("{}:{}", r.email().unwrap_or(""), r.rating() as u8))
        .collect()
}

fn popm_native(tag: &Id3v2Tag) -> Vec<String> {
    tag.iter()
        .filter_map(|f| match f {
            Frame::Popularimeter(p) => Some(format!("{}|{}|{}", p.email, p.rating, p.counter)),
            _ => None,
        })
        .collect()
}

fn mp3_native(bytes: &[u8]) -> Vec<String> {
    let file = MpegFile::read_from(&mut Cursor::new(bytes), opts()).unwrap();
    popm_native(file.id3v2().expect("id3v2"))
}

fn s(items: &[&str]) -> Vec<String> {
    items.iter().map(|i| i.to_string()).collect()
}

/// One POPM case on an MP3: (native frames, generic strings, generic stars).
fn mp3_case(version: u8, frames: &[Popm]) -> (Vec<String>, Vec<String>, Vec<String>) {
    let bytes = mp3_with_popm(version, frames);
    (
        mp3_native(&bytes),
        generic_strings(&bytes),
        generic_ratings(&bytes),
    )
}

#[test]
fn popm_by_known_providers() {
    // WMP writes 1/64/128/196/255 under its application name.
    let (native, generic, stars) = mp3_case(3, &[popm(WMP, 196, 5)]);
    assert_eq!(native, s(&["Windows Media Player 9 Series|196|5"]));
    assert_eq!(generic, s(&["Windows Media Player 9 Series|4|5"]));
    assert_eq!(stars, s(&["Windows Media Player 9 Series:4"]));

    // MusicBee's half steps (4.5 stars = 242): the generic reading rounds up to 5.
    let (native, generic, _) = mp3_case(3, &[popm(MUSICBEE, 242, 0)]);
    assert_eq!(native, s(&["MusicBee|242|0"]));
    assert_eq!(generic, s(&["MusicBee|5|0"]));

    // 0.5 stars = 13: the generic reading says two stars, the half-star table says one.
    let (_, generic, _) = mp3_case(3, &[popm(MUSICBEE, 13, 0)]);
    assert_eq!(generic, s(&["MusicBee|2|0"]));

    // Picard writes stars * 51.
    let (native, generic, _) = mp3_case(3, &[popm(PICARD, 153, 0)]);
    assert_eq!(native, s(&["users@musicbrainz.org|153|0"]));
    assert_eq!(generic, s(&["users@musicbrainz.org|3|0"]));

    // An unknown owner reads as MusicBee in the generic tag, and 200 lands on five stars there.
    let (native, generic, _) = mp3_case(3, &[popm(OTHER, 200, 1)]);
    assert_eq!(native, s(&["someone@example.com|200|1"]));
    assert_eq!(generic, s(&["someone@example.com|5|1"]));
}

#[test]
fn popm_in_id3v2_4_reads_like_v2_3() {
    let (native, generic, _) = mp3_case(4, &[popm(WMP, 128, 7)]);
    assert_eq!(native, s(&["Windows Media Player 9 Series|128|7"]));
    assert_eq!(generic, s(&["Windows Media Player 9 Series|3|7"]));
}

#[test]
fn counter_only_frame_reads_one_star_generically() {
    // Byte 0 means "no rating" in the ID3 spec; the generic tag turns it into one star.
    let (native, generic, _) = mp3_case(3, &[popm(MUSICBEE, 0, 12)]);
    assert_eq!(native, s(&["MusicBee|0|12"]));
    assert_eq!(generic, s(&["MusicBee|1|12"]));

    let (native, generic, _) = mp3_case(3, &[popm(WMP, 0, 3)]);
    assert_eq!(native, s(&["Windows Media Player 9 Series|0|3"]));
    assert_eq!(generic, s(&["Windows Media Player 9 Series|1|3"]));

    // An empty owner is the classic play-counter-only frame.
    let (native, generic, _) = mp3_case(3, &[popm("", 0, 9)]);
    assert_eq!(native, s(&["|0|9"]));
    assert_eq!(generic, s(&["|1|9"]));
}

#[test]
fn two_frames_keep_file_order_natively_and_generically() {
    let (native, generic, _) = mp3_case(3, &[popm(WMP, 64, 0), popm(MUSICBEE, 255, 0)]);
    assert_eq!(
        native,
        s(&["Windows Media Player 9 Series|64|0", "MusicBee|255|0"])
    );
    assert_eq!(
        generic,
        s(&["Windows Media Player 9 Series|2|0", "MusicBee|5|0"])
    );
}

#[test]
fn popm_in_a_wav_id3_chunk_is_native_on_the_wav_file() {
    let bytes = wav_with_id3(3, &[popm(WMP, 255, 2)]);
    let file = WavFile::read_from(&mut Cursor::new(&bytes[..]), opts()).unwrap();
    assert_eq!(
        popm_native(file.id3v2().expect("id3v2")),
        s(&["Windows Media Player 9 Series|255|2"])
    );
    assert_eq!(
        generic_strings(&bytes),
        s(&["Windows Media Player 9 Series|5|2"])
    );
}

/// The `KEY=value` rating comments as stored, and the generic strings.
fn flac_case(pairs: &[(&str, &str)]) -> (Vec<String>, Vec<String>) {
    let bytes = flac_with_comments(pairs);
    let file = FlacFile::read_from(&mut Cursor::new(&bytes[..]), opts()).unwrap();
    let native = file
        .vorbis_comments()
        .expect("vorbis comments")
        .items()
        .filter(|(k, _)| k.to_ascii_uppercase().contains("RATING"))
        .map(|(k, v)| format!("{k}={v}"))
        .collect();
    (native, generic_strings(&bytes))
}

#[test]
fn vorbis_rating_keeps_the_raw_text_generically() {
    for value in ["80", "4", "5", "50", "100", "0", "abc"] {
        let (native, generic) = flac_case(&[("RATING", value)]);
        assert_eq!(native, vec![format!("RATING={value}")]);
        assert_eq!(generic, vec![value.to_string()], "RATING={value}");
    }
}

#[test]
fn vorbis_rating_key_keeps_its_case_natively() {
    // The native items keep the stored case, so a native reader matches keys case-insensitively;
    // the generic tag already does.
    let (native, generic) = flac_case(&[("rating", "60")]);
    assert_eq!(native, s(&["rating=60"]));
    assert_eq!(generic, s(&["60"]));
}

#[test]
fn vorbis_rating_with_an_email_is_rescaled_generically() {
    // The generic tag rewrites it to `email|stars|0` on the MusicBee 0-100 map, so a 1-5 value
    // of 5 reads as one star there.
    let (native, generic) = flac_case(&[("RATING:user@example.com", "80")]);
    assert_eq!(native, s(&["RATING:user@example.com=80"]));
    assert_eq!(generic, s(&["user@example.com|4|0"]));

    let (native, generic) = flac_case(&[("RATING:user@example.com", "5")]);
    assert_eq!(native, s(&["RATING:user@example.com=5"]));
    assert_eq!(generic, s(&["user@example.com|1|0"]));
}

#[test]
fn fmps_rating_is_native_only() {
    let (native, generic) = flac_case(&[("FMPS_RATING", "0.8")]);
    assert_eq!(native, s(&["FMPS_RATING=0.8"]));
    assert_eq!(generic, Vec::<String>::new());
}

#[test]
fn vorbis_with_several_rating_keys_lists_them_all() {
    let (native, generic) = flac_case(&[
        ("RATING", "100"),
        ("FMPS_RATING", "0.4"),
        ("RATING:user@example.com", "40"),
    ]);
    assert_eq!(
        native,
        s(&[
            "RATING=100",
            "FMPS_RATING=0.4",
            "RATING:user@example.com=40"
        ])
    );
    assert_eq!(generic, s(&["100", "user@example.com|2|0"]));
}

fn m4a_case(data: AtomData) -> (String, Vec<String>) {
    let bytes = m4a_with_rate(data);
    let file = Mp4File::read_from(&mut Cursor::new(&bytes[..]), opts()).unwrap();
    let atom = file
        .ilst()
        .and_then(|i| i.get(&AtomIdent::Fourcc(*b"rate")))
        .expect("rate atom");
    let native = atom.data().map(|d| format!("{d:?}")).collect::<Vec<_>>();
    (native.join(","), generic_strings(&bytes))
}

#[test]
fn m4a_rate_atom() {
    let (native, generic) = m4a_case(AtomData::UTF8("80".into()));
    assert_eq!(native, "UTF8(\"80\")");
    assert_eq!(generic, s(&["80"]));

    let (native, generic) = m4a_case(AtomData::SignedInteger(80));
    assert_eq!(native, "SignedInteger(80)");
    assert_eq!(generic, Vec::<String>::new());
}

#[test]
fn riff_irtd_entry() {
    for text in ["80", "4"] {
        let bytes = wav_with_irtd(text);
        let file = WavFile::read_from(&mut Cursor::new(&bytes[..]), opts()).unwrap();
        assert_eq!(file.riff_info().unwrap().get("IRTD"), Some(text));
        assert_eq!(generic_strings(&bytes), vec![text.to_string()]);
    }
}

#[test]
fn popm_in_an_adts_aac_is_rescaled_generically() {
    // The generic tag reports stars, not the byte, so byte 0 still reads one star there.
    let tagged = |frames: &[Popm]| generic_strings(&aac_with_id3(id3_tag(3, frames)));
    assert_eq!(
        tagged(&[popm(WMP, 196, 5)]),
        s(&["Windows Media Player 9 Series|4|5"])
    );
    assert_eq!(tagged(&[popm(MUSICBEE, 0, 2)]), s(&["MusicBee|1|2"]));
}

#[test]
fn an_fmps_txxx_frame_is_not_a_generic_rating() {
    let raw = [txxx_frame(3, "FMPS_Rating", "0.8")];
    let bytes = {
        let mut file = id3_tag_with(3, &[], &raw);
        file.extend(crate::lyrics::probe_p2::minimal_mp3());
        file
    };
    assert_eq!(generic_strings(&bytes), Vec::<String>::new());
}
