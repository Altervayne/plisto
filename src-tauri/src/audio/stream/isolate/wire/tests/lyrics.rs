use super::*;
use crate::lyrics::model::LyricsKind;

fn lyrics(kind: LyricsKind, lang: Option<&str>, text: &str) -> Option<InspectedLyrics> {
    Some(InspectedLyrics {
        kind,
        lang: lang.map(str::to_string),
        text: text.to_string(),
    })
}

fn tags(lyrics: Option<InspectedLyrics>) -> InspectedFile {
    InspectedFile {
        title: Some("Title".into()),
        artist: Some("Artist".into()),
        track_gain: None,
        track_peak: None,
        duration_secs: Some(201.5),
        has_picture: false,
        lyrics,
    }
}

fn inspected(file: InspectedFile) -> HelperFrame {
    HelperFrame::Inspected(Inspected::Read(file))
}

// An `Inspected` frame of `tags(None)` whose lyrics section is `section`.
fn with_section(section: &[u8]) -> Vec<u8> {
    let frame = inspected(tags(None)).encode().unwrap();
    // Drop the header and the trailing "no lyrics" flag.
    let mut payload = frame[HEADER..frame.len() - 1].to_vec();
    payload.extend(section);
    raw(INSPECTED, &payload)
}

// A lyrics section: a source of `kind_tag`, `lang` when given, a declared length and the given bytes.
fn section(kind_tag: u8, lang: Option<&[u8]>, len: u32, bytes: &[u8]) -> Vec<u8> {
    let mut out = vec![1, kind_tag];
    match lang {
        Some(code) => {
            out.push(1);
            out.extend(code);
        }
        None => out.push(0),
    }
    out.extend(len.to_le_bytes());
    out.extend(bytes);
    out
}

#[test]
fn lyrics_ride_the_tag_answer_and_round_trip() {
    for answer in [
        None,
        lyrics(LyricsKind::Plain, None, "Only words\nand more"),
        lyrics(LyricsKind::Synced, Some("fra"), "[00:01.00]Une ligne\n"),
        lyrics(
            LyricsKind::Words,
            Some("eng"),
            "[00:01.00]<00:01.00>One <00:01.50>two\n",
        ),
    ] {
        let mut r = HelperReader::new(Cursor::new(
            inspected(tags(answer.clone())).encode().unwrap(),
        ));
        let Some(HelperFrame::Inspected(Inspected::Read(file))) = r.read_frame().unwrap() else {
            panic!("the tags read back");
        };
        assert_eq!(file, tags(answer));
    }
}

#[test]
fn the_longest_lyrics_fill_one_frame_after_the_longest_tags() {
    let longest = |text: &str| {
        let mut file = tags(lyrics(LyricsKind::Plain, Some("eng"), text));
        for field in [
            &mut file.title,
            &mut file.artist,
            &mut file.track_gain,
            &mut file.track_peak,
        ] {
            *field = Some("t".repeat(TEXT_MAX));
        }
        inspected(file).encode()
    };
    let frame = longest(&"a".repeat(LYRICS_MAX)).unwrap();
    assert_eq!(frame.len(), HEADER + WIRE_FRAME_MAX as usize);
    assert_eq!(
        longest(&"a".repeat(LYRICS_MAX + 1)),
        Err(WireError::BadLyrics)
    );
}

#[test]
fn the_encoder_refuses_a_section_the_reader_would_drop() {
    for answer in [
        lyrics(LyricsKind::Plain, None, ""),
        lyrics(LyricsKind::Plain, Some("EN"), "x"),
        lyrics(LyricsKind::Plain, Some("ENG"), "x"),
        lyrics(LyricsKind::None, None, "x"),
        lyrics(LyricsKind::Synced, None, "Only words"),
    ] {
        assert_eq!(
            inspected(tags(answer.clone())).encode(),
            Err(WireError::BadLyrics),
            "{answer:?}"
        );
        assert!(answer.unwrap().checked().is_none());
    }
}

#[test]
fn a_bad_lyrics_section_drops_only_the_lyrics() {
    let words = b"Only words";
    let n = words.len() as u32;
    for bad in [
        // A flag, kind or language outside its range.
        vec![2],
        section(3, None, n, words),
        section(0, Some(b"E1g"), n, words),
        // A length other than what is left, or none at all.
        section(0, None, n + 1, words),
        section(0, None, n - 1, words),
        section(0, None, 0, &[]),
        // Not UTF-8, or not the kind it claims.
        section(0, None, 2, &[0xC3, 0x28]),
        section(1, None, n, words),
        // Bytes after "no lyrics".
        vec![0, 7],
    ] {
        // A frame after the bad one still reads: the stream stays in step.
        let mut stream = with_section(&bad);
        stream.extend(HelperFrame::Ready.encode().unwrap());
        let mut r = HelperReader::new(Cursor::new(stream));
        let Ok(Some(HelperFrame::Inspected(Inspected::Read(file)))) = r.read_frame() else {
            panic!("the tags survive {bad:?}");
        };
        assert_eq!(file, tags(None), "{bad:?}");
        assert!(matches!(r.read_frame(), Ok(Some(HelperFrame::Ready))));
    }

    // A good section reads back as written.
    let Ok(Some(HelperFrame::Inspected(Inspected::Read(file)))) =
        read_helper(&mut Cursor::new(with_section(&section(0, None, n, words))))
    else {
        panic!("the lyrics read");
    };
    assert_eq!(file.lyrics.unwrap().text, "Only words");
}

#[test]
fn a_forged_lyrics_length_allocates_nothing_for_it() {
    // The payload holds 64 bytes where the section claims the most a frame could.
    let bytes = with_section(&section(0, None, u32::MAX, &[b'x'; 64]));
    let over = with_section(&section(0, None, LYRICS_MAX as u32 + 1, &[b'x'; 64]));
    let record = new_record();
    watch_this_thread(record);
    let read = [bytes, over].map(|b| read_helper(&mut Cursor::new(b)));
    let largest = record.load(Ordering::Relaxed);
    assert!(largest < 4096, "allocated {largest} bytes");
    for frame in read {
        let Ok(Some(HelperFrame::Inspected(Inspected::Read(file)))) = frame else {
            panic!("the tags survive");
        };
        assert!(file.lyrics.is_none());
    }
}

#[test]
fn a_malformed_byte_before_the_section_still_refuses_the_frame() {
    let frame = inspected(tags(None)).encode().unwrap();
    let mut bad = frame.clone();
    // The picture flag, just before the section.
    let at = bad.len() - 2;
    bad[at] = 2;
    assert_eq!(
        helper_err(bad).0,
        WireError::BadTag {
            field: "picture",
            tag: 2
        }
    );
}
