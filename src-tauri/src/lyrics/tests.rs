// Parser, serializer and encoding tests over the fixture corpus in `fixtures/`.

use super::encoding::{decode, read_capped, LyricsError, MAX_LYRICS_BYTES};
use super::lrc::{parse_line, parse_str, parse_time};
use super::model::{display_ms, EncodingOrigin, LineEnding, LyricsDoc, LyricsKind, Word};
use super::offset::{shift, MAX_OFFSET_MS};
use super::parse_bytes;
use super::serialize::{format_time, serialize};

const FIXTURES: [(&str, &[u8]); 20] = [
    (
        "offset_positive",
        include_bytes!("fixtures/offset_positive.lrc"),
    ),
    (
        "offset_negative",
        include_bytes!("fixtures/offset_negative.lrc"),
    ),
    ("stamp_mmss", include_bytes!("fixtures/stamp_mmss.lrc")),
    ("stamp_ms3", include_bytes!("fixtures/stamp_ms3.lrc")),
    ("stamp_colon", include_bytes!("fixtures/stamp_colon.lrc")),
    (
        "minutes_over_99",
        include_bytes!("fixtures/minutes_over_99.lrc"),
    ),
    ("multi_stamp", include_bytes!("fixtures/multi_stamp.lrc")),
    (
        "enhanced_words",
        include_bytes!("fixtures/enhanced_words.lrc"),
    ),
    ("unsorted", include_bytes!("fixtures/unsorted.lrc")),
    ("empty_timed", include_bytes!("fixtures/empty_timed.lrc")),
    ("crlf", include_bytes!("fixtures/crlf.lrc")),
    ("lf", include_bytes!("fixtures/lf.lrc")),
    ("utf8_nobom", include_bytes!("fixtures/utf8_nobom.lrc")),
    ("utf8_bom", include_bytes!("fixtures/utf8_bom.lrc")),
    ("utf16le", include_bytes!("fixtures/utf16le.lrc")),
    ("utf16be", include_bytes!("fixtures/utf16be.lrc")),
    ("cp1252", include_bytes!("fixtures/cp1252.lrc")),
    ("gbk", include_bytes!("fixtures/gbk.lrc")),
    ("big5", include_bytes!("fixtures/big5.lrc")),
    ("sjis", include_bytes!("fixtures/sjis.lrc")),
];

const UTF_TEXT_FIRST: &str = "[00:05.00]Caf\u{e9} lights over the quay";

// The legacy fixtures, their encoding_rs name and decoded first line.
const LEGACY: [(&str, &str, &str); 4] = [
    (
        "cp1252",
        "windows-1252",
        "[ti:Lumi\u{e8}re d\u{2019}automne]",
    ),
    ("gbk", "GBK", "[ti:\u{6d77}\u{6e2f}\u{7684}\u{706f}]"),
    ("big5", "Big5", "[ti:\u{6d77}\u{6e2f}\u{7684}\u{71c8}]"),
    (
        "sjis",
        "Shift_JIS",
        "[ti:\u{6e2f}\u{306e}\u{3042}\u{304b}\u{308a}]",
    ),
];

fn fixture(name: &str) -> &'static [u8] {
    FIXTURES
        .iter()
        .find(|(n, _)| *n == name)
        .map(|(_, b)| *b)
        .unwrap()
}

fn doc(name: &str) -> LyricsDoc {
    parse_bytes(fixture(name), None).unwrap()
}

fn out(doc: &LyricsDoc) -> String {
    String::from_utf8(serialize(doc).bytes).unwrap()
}

fn times(doc: &LyricsDoc) -> Vec<i64> {
    doc.timeline().iter().map(|t| t.time_ms).collect()
}

// -- Round trip --

#[test]
fn every_fixture_round_trips_untouched() {
    for (name, bytes) in FIXTURES {
        let forced = LEGACY
            .iter()
            .find(|(n, ..)| *n == name)
            .map(|(_, enc, _)| *enc);
        let doc = parse_bytes(bytes, forced).unwrap();
        let written = serialize(&doc);
        let decoded = encoding_rs::Encoding::for_label(doc.encoding.as_bytes())
            .unwrap()
            .decode(bytes)
            .0;
        let utf8 = doc.encoding == "UTF-8";
        let expected = if utf8 {
            bytes.to_vec()
        } else {
            decoded.as_bytes().to_vec()
        };
        assert_eq!(written.bytes, expected, "{name}");
        assert_eq!(written.reencoded, !utf8, "{name}");
    }
}

#[test]
fn edited_line_renders_canonically_and_neighbours_stay() {
    let mut doc = doc("stamp_ms3");
    doc.lines[1].text = "Changed line".to_string();
    doc.lines[1].stamps = vec![12_504];
    doc.lines[1].edited = true;
    assert_eq!(
        out(&doc),
        "[00:05.250]Opening line\n[00:12.50]Changed line\n[01:03.999]Closing line\n"
    );

    let mut doc = self::doc("crlf");
    doc.lines[0].edited = true;
    assert_eq!(out(&doc).as_bytes(), fixture("crlf"));
}

#[test]
fn mixed_endings_and_missing_final_newline_round_trip() {
    let text = "[00:01.00]a\r\n[00:02.00]b\n[00:03.00]c\r[00:04.00]d";
    let mut doc = parse_str(text);
    assert_eq!(doc.line_ending, LineEnding::CrLf);
    assert!(!doc.final_newline);
    assert_eq!(out(&doc), text);

    doc.lines[1].edited = true;
    doc.lines.push(parse_line("[00:05.00]e"));
    assert_eq!(
        out(&doc),
        "[00:01.00]a\r\n[00:02.00]b\n[00:03.00]c\r[00:04.00]d\r\n[00:05.00]e"
    );
}

#[test]
fn new_doc_writes_lf_utf8() {
    let mut doc = LyricsDoc::new();
    doc.lines.push(parse_line("[00:01.00]one"));
    doc.lines.push(parse_line("two"));
    let written = serialize(&doc);
    assert_eq!(written.bytes, b"[00:01.00]one\ntwo\n");
    assert!(!written.reencoded);
}

#[test]
fn utf16_source_is_reencoded_without_bom() {
    let doc = doc("utf16le");
    assert!(doc.bom);
    let written = serialize(&doc);
    assert!(written.reencoded);
    assert!(written.bytes.starts_with(b"[00:05.00]Caf\xC3\xA9"));
}

// -- Stamps and lines --

#[test]
fn stamp_forms_parse() {
    assert_eq!(doc("stamp_mmss").lines[2].stamps, vec![63_000]);
    assert_eq!(doc("stamp_ms3").lines[0].stamps, vec![5_250]);
    assert_eq!(doc("stamp_colon").lines[2].stamps, vec![63_990]);
    let long = doc("minutes_over_99");
    let stamps: Vec<i64> = long.lines.iter().map(|l| l.stamps[0]).collect();
    assert_eq!(stamps, vec![10_000, 5_999_990, 6_000_000, 7_530_500]);
    assert_eq!(parse_time("1:2.5"), Some(62_500));
    assert_eq!(parse_time("ti:x"), None);
    assert_eq!(parse_time("00:123"), None);
    assert_eq!(format_time(7_530_500), "125:30.50");
    assert_eq!(format_time(63_999), "01:04.00");
}

#[test]
fn multi_stamp_lines_stay_one_line() {
    let doc = doc("multi_stamp");
    assert_eq!(doc.lines.len(), 3);
    assert_eq!(doc.lines[1].stamps, vec![16_000, 94_000, 170_000]);
    assert_eq!(doc.lines[1].text, "Chorus line two");
    assert_eq!(
        times(&doc),
        vec![12_000, 16_000, 20_000, 90_000, 94_000, 170_000]
    );
}

#[test]
fn unsorted_lines_keep_file_order_and_sort_for_display() {
    let doc = doc("unsorted");
    assert_eq!(doc.lines[0].text, "Third in time");
    let order: Vec<usize> = doc.timeline().iter().map(|t| t.line).collect();
    assert_eq!(order, vec![3, 1, 2, 0]);
}

#[test]
fn word_stamps_survive() {
    let mut doc = doc("enhanced_words");
    assert_eq!(doc.kind, LyricsKind::Words);
    let line = &doc.lines[0];
    assert_eq!(line.text, "Walking past the harbor");
    let w = |ms: i64, t: &str| Word {
        time_ms: Some(ms),
        text: t.to_string(),
    };
    assert_eq!(
        line.words,
        vec![
            w(10_000, "Walking "),
            w(10_600, "past "),
            w(11_100, "the "),
            w(11_400, "harbor")
        ]
    );
    assert!(doc.lines[2].words.is_empty());

    for line in &mut doc.lines {
        line.edited = true;
    }
    assert_eq!(out(&doc).as_bytes(), fixture("enhanced_words"));

    let closing = parse_line("[00:01.00]Lead <00:01.50>word<00:02.00>");
    assert_eq!(
        closing.words[0],
        Word {
            time_ms: None,
            text: "Lead ".to_string()
        }
    );
    assert_eq!(
        closing.words[2],
        Word {
            time_ms: Some(2_000),
            text: String::new()
        }
    );
    assert_eq!(super::serialize::render_line(&closing), closing.raw);
}

#[test]
fn gaps_are_empty_timed_lines() {
    let doc = doc("empty_timed");
    assert_eq!(doc.kind, LyricsKind::Synced);
    assert_eq!(doc.lines[1].stamps, vec![9_000]);
    assert_eq!(doc.lines[1].text, "");
    assert_eq!(doc.lines[3].stamps, vec![20_000]);
    assert_eq!(times(&doc), vec![5_000, 9_000, 15_000, 20_000]);
}

#[test]
fn unstamped_lines_stay_plain_lines() {
    let text = "[00:01.00]first\nno time yet\n[00:03.00]third\n";
    let doc = parse_str(text);
    assert_eq!(doc.kind, LyricsKind::Synced);
    assert!(doc.lines[1].stamps.is_empty() && doc.lines[1].tag.is_none());
    assert_eq!(doc.lines[1].text, "no time yet");
    assert_eq!(times(&doc), vec![1_000, 3_000]);
    assert_eq!(out(&doc), text);

    assert_eq!(
        parse_str("just words\nmore words\n").kind,
        LyricsKind::Plain
    );
    assert_eq!(parse_str("[ti:Only a title]\n\n").kind, LyricsKind::None);
    assert_eq!(parse_str("").kind, LyricsKind::None);
}

#[test]
fn tags_fill_meta_and_unknown_tags_are_kept() {
    let doc = parse_str(
        "[ti:Title]\n[ar: Artist ]\n[re:Some Tool]\n[#note]\n[length:03:20]\n[00:01.00]x\n",
    );
    assert_eq!(doc.meta.ti.as_deref(), Some("Title"));
    assert_eq!(doc.meta.ar.as_deref(), Some("Artist"));
    assert_eq!(doc.meta.length.as_deref(), Some("03:20"));
    let other: Vec<(&str, &str)> = doc
        .meta
        .other
        .iter()
        .map(|t| (t.key.as_str(), t.value.as_str()))
        .collect();
    assert_eq!(other, vec![("re", "Some Tool"), ("#", "note")]);
}

// -- Offset --

#[test]
fn offset_positive_shows_lines_earlier() {
    let doc = doc("offset_positive");
    assert_eq!(doc.offset_ms, 500);
    assert_eq!(times(&doc), vec![9_500, 14_000, 18_500]);
    let doc = self::doc("offset_negative");
    assert_eq!(doc.offset_ms, -500);
    assert_eq!(times(&doc), vec![10_500, 15_000, 19_500]);
}

#[test]
fn offset_applies_to_the_whole_file() {
    let doc = parse_str("[00:10.00]before\n[offset:+500]\n[00:20.00]after\n[offset:+9000]\n");
    assert_eq!(doc.offset_ms, 500);
    assert_eq!(times(&doc), vec![9_500, 19_500]);
}

#[test]
fn shift_rewrites_only_the_offset_line() {
    let mut doc = doc("offset_positive");
    shift(&mut doc, -2_000);
    assert_eq!(doc.offset_ms, 2_500);
    assert_eq!(times(&doc)[0], 7_500);
    let expected = String::from_utf8(fixture("offset_positive").to_vec())
        .unwrap()
        .replace("+500", "+2500");
    assert_eq!(out(&doc), expected);

    let mut doc = self::doc("stamp_mmss");
    shift(&mut doc, 1_000);
    assert_eq!(
        out(&doc),
        "[offset:-1000]\n[00:05]Opening line\n[00:12]Middle line\n[01:03]Closing line\n"
    );
    shift(&mut doc, -1_000);
    assert_eq!(
        out(&doc),
        "[offset:0]\n[00:05]Opening line\n[00:12]Middle line\n[01:03]Closing line\n"
    );
}

#[test]
fn offset_extremes_clamp_without_overflow() {
    let doc = parse_str(
        "[offset:+9223372036854775807]
[00:01.00]a
",
    );
    assert_eq!(doc.offset_ms, MAX_OFFSET_MS);
    assert_eq!(
        parse_str(
            "[offset:-99999999999]
"
        )
        .offset_ms,
        -MAX_OFFSET_MS
    );
    assert_eq!(
        parse_str(
            "[offset:+99999999999999999999]
"
        )
        .offset_ms,
        0
    );

    let mut doc = parse_str(
        "[00:01.00]a
",
    );
    doc.offset_ms = i64::MAX;
    shift(&mut doc, -1);
    assert_eq!(doc.offset_ms, MAX_OFFSET_MS);
    shift(&mut doc, i64::MAX);
    assert_eq!(doc.offset_ms, -MAX_OFFSET_MS);
    shift(&mut doc, i64::MIN);
    assert_eq!(doc.offset_ms, MAX_OFFSET_MS);

    assert_eq!(display_ms(i64::MIN, 1), i64::MIN);
    assert_eq!(display_ms(i64::MAX, -1), i64::MAX);
}

#[test]
fn serialize_follows_offset_ms() {
    let mut doc = parse_str("[ti:T]\n[00:01.00]a\n");
    doc.offset_ms = 250;
    assert_eq!(out(&doc), "[ti:T]\n[offset:+250]\n[00:01.00]a\n");
}

// -- Encoding --

#[test]
fn unicode_fixtures_decode_with_their_origin() {
    for (name, encoding, origin, bom) in [
        ("utf8_nobom", "UTF-8", EncodingOrigin::Utf8, false),
        ("utf8_bom", "UTF-8", EncodingOrigin::Bom, true),
        ("utf16le", "UTF-16LE", EncodingOrigin::Bom, true),
        ("utf16be", "UTF-16BE", EncodingOrigin::Bom, true),
    ] {
        let decoded = decode(fixture(name), None).unwrap();
        assert_eq!(decoded.encoding.name(), encoding, "{name}");
        assert_eq!(decoded.origin, origin, "{name}");
        assert_eq!(decoded.bom, bom, "{name}");
        assert_eq!(decoded.text.lines().next(), Some(UTF_TEXT_FIRST), "{name}");
        assert!(decoded.text.ends_with("roofs \u{2603}\n"), "{name}");
    }
}

#[test]
fn legacy_fixtures_are_guessed() {
    for (name, encoding, first) in LEGACY {
        let decoded = decode(fixture(name), None).unwrap();
        assert_eq!(decoded.encoding.name(), encoding, "{name}");
        assert_eq!(decoded.origin, EncodingOrigin::Guess, "{name}");
        assert!(!decoded.malformed, "{name}");
        assert_eq!(decoded.text.lines().next(), Some(first), "{name}");
    }
}

#[test]
fn forced_encoding_wins() {
    let decoded = decode(fixture("cp1252"), Some("gbk")).unwrap();
    assert_eq!(decoded.encoding.name(), "GBK");
    assert_eq!(decoded.origin, EncodingOrigin::Forced);

    let short = decode(b"[00:01.00]Caf\xE9\n", Some("windows-1252")).unwrap();
    assert_eq!(short.text, "[00:01.00]Caf\u{e9}\n");

    let bom = decode(fixture("utf8_bom"), Some("utf-8")).unwrap();
    assert!(bom.bom);
    assert_eq!(bom.text.lines().next(), Some(UTF_TEXT_FIRST));

    let mismatched = decode(fixture("utf8_bom"), Some("windows-1252")).unwrap();
    assert!(mismatched.bom);
    assert_eq!(mismatched.encoding.name(), "windows-1252");
    assert!(mismatched.text.starts_with("[00:05.00]Caf\u{c3}\u{a9}"));

    assert_eq!(
        decode(b"x", Some("no-such")),
        Err(LyricsError::UnknownEncoding("no-such".to_string()))
    );
}

#[test]
fn read_is_capped_at_one_mib() {
    let exact = vec![b'a'; MAX_LYRICS_BYTES];
    assert_eq!(
        read_capped(exact.as_slice()).unwrap().len(),
        MAX_LYRICS_BYTES
    );
    let over = vec![b'a'; MAX_LYRICS_BYTES + 1];
    assert_eq!(read_capped(over.as_slice()), Err(LyricsError::TooLarge));
    assert_eq!(parse_bytes(&over, None).unwrap_err(), LyricsError::TooLarge);
}

// -- IPC --

#[test]
fn doc_survives_json() {
    let doc = doc("enhanced_words");
    let json = serde_json::to_value(&doc).unwrap();
    assert_eq!(json["kind"], "words");
    assert_eq!(json["line_ending"], "lf");
    assert_eq!(json["encoding_origin"], "utf8");
    let back: LyricsDoc = serde_json::from_value(json).unwrap();
    assert_eq!(back, doc);
}

#[test]
fn a_track_row_lists_the_sidecar_first_and_words_as_synced() {
    let listed = LyricsKind::listed;
    assert_eq!(listed(None, None), None, "not yet examined");
    assert_eq!(listed(Some("none"), None), Some(LyricsKind::None));
    assert_eq!(
        listed(Some("plain"), Some("synced")),
        Some(LyricsKind::Synced)
    );
    assert_eq!(
        listed(Some("synced"), Some("none")),
        Some(LyricsKind::Synced),
        "an empty sidecar falls back to the tags"
    );
    assert_eq!(listed(Some("words"), None), Some(LyricsKind::Synced));
    assert_eq!(
        listed(Some("none"), Some("words")),
        Some(LyricsKind::Synced)
    );
    for kind in [
        LyricsKind::None,
        LyricsKind::Plain,
        LyricsKind::Synced,
        LyricsKind::Words,
    ] {
        assert_eq!(LyricsKind::from_column(kind.as_str()), Some(kind));
    }
    assert_eq!(LyricsKind::from_column("karaoke"), None);
}
