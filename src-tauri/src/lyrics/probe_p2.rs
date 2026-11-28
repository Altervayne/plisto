// Records what lofty 0.25 returns for embedded lyrics: USLT and SYLT in ID3v2.3 and v2.4 (written
// by lofty and assembled by hand), and the generic lyrics keys on FLAC and M4A. The assertions pin
// today's behaviour so a crate update that changes it fails here first.

use crate::covers::test_support::minimal_mp4;
use lofty::config::{ParseOptions, WriteOptions};
use lofty::file::{AudioFile, TaggedFileExt};
use lofty::id3::v2::{
    BinaryFrame, Frame, FrameId, Id3v2Tag, SyncTextContentType, SynchronizedTextFrame,
    TimestampFormat, UnsynchronizedTextFrame,
};
use lofty::mpeg::{Layer, MpegFile, MpegProperties, MpegVersion};
use lofty::probe::Probe;
use lofty::tag::{ItemKey, Tag, TagExt, TagType};
use lofty::TextEncoding;
use std::borrow::Cow;
use std::fs;
use std::path::PathBuf;

struct TempFile(PathBuf);

impl TempFile {
    fn new(name: &str) -> Self {
        Self(std::env::temp_dir().join(format!("plisto_lyrics_p2_{}_{name}", std::process::id())))
    }
}

impl Drop for TempFile {
    fn drop(&mut self) {
        let _ = fs::remove_file(&self.0);
    }
}

pub(super) fn minimal_mp3() -> Vec<u8> {
    let mut v = Vec::new();
    for _ in 0..3 {
        v.extend_from_slice(&[0xFF, 0xFB, 0x90, 0x00]);
        v.extend_from_slice(&[0u8; 413]);
    }
    v
}

pub(super) fn minimal_flac() -> Vec<u8> {
    let mut v = b"fLaC".to_vec();
    v.push(0x80);
    v.extend_from_slice(&[0x00, 0x00, 0x22]);
    v.extend_from_slice(&[0u8; 34]);
    v
}

const USLT_ENG: &str = "line one\nline two";
const USLT_FRA: &str = "ligne un\nligne deux";
const MS_LINES: [(u32, &str); 2] = [(1000, "one"), (2500, "two")];
const FRAME_LINES: [(u32, &str); 2] = [(100, "one"), (200, "two")];

// -- Hand-assembled ID3v2 --

pub(super) fn synchsafe(n: usize) -> [u8; 4] {
    [
        ((n >> 21) & 0x7F) as u8,
        ((n >> 14) & 0x7F) as u8,
        ((n >> 7) & 0x7F) as u8,
        (n & 0x7F) as u8,
    ]
}

pub(super) fn raw_frame(version: u8, id: &[u8; 4], body: &[u8]) -> Vec<u8> {
    let mut f = id.to_vec();
    if version == 4 {
        f.extend_from_slice(&synchsafe(body.len()));
    } else {
        f.extend_from_slice(&(body.len() as u32).to_be_bytes());
    }
    f.extend_from_slice(&[0, 0]);
    f.extend_from_slice(body);
    f
}

// Latin-1 (v2.3) or UTF-8 (v2.4); the text here is ASCII so both are the same bytes.
pub(super) fn raw_uslt(version: u8, lang: &[u8; 3], desc: &str, text: &str) -> Vec<u8> {
    let enc = if version == 4 { 3 } else { 0 };
    let mut body = vec![enc];
    body.extend_from_slice(lang);
    body.extend_from_slice(desc.as_bytes());
    body.push(0);
    body.extend_from_slice(text.as_bytes());
    raw_frame(version, b"USLT", &body)
}

pub(super) fn raw_sylt(version: u8, unit: u8, desc: &str, lines: &[(u32, &str)]) -> Vec<u8> {
    let enc = if version == 4 { 3 } else { 0 };
    let mut body = vec![enc];
    body.extend_from_slice(b"eng");
    body.push(unit);
    body.push(1);
    body.extend_from_slice(desc.as_bytes());
    body.push(0);
    for (stamp, text) in lines {
        body.extend_from_slice(text.as_bytes());
        body.push(0);
        body.extend_from_slice(&stamp.to_be_bytes());
    }
    raw_frame(version, b"SYLT", &body)
}

pub(super) fn hand_mp3(version: u8) -> Vec<u8> {
    let mut frames = Vec::new();
    frames.extend(raw_uslt(version, b"eng", "", USLT_ENG));
    frames.extend(raw_uslt(version, b"fra", "", USLT_FRA));
    frames.extend(raw_sylt(version, 2, "ms", &MS_LINES));
    frames.extend(raw_sylt(version, 1, "frames", &FRAME_LINES));
    let mut file = b"ID3".to_vec();
    file.extend_from_slice(&[version, 0, 0]);
    file.extend_from_slice(&synchsafe(frames.len()));
    file.extend(frames);
    file.extend(minimal_mp3());
    file
}

// -- Written through lofty --

fn sylt_binary(unit: TimestampFormat, desc: &str, lines: &[(u32, &str)]) -> Frame<'static> {
    let frame = SynchronizedTextFrame::new(
        TextEncoding::UTF8,
        *b"eng",
        unit,
        SyncTextContentType::Lyrics,
        Some(desc.to_string()),
        lines.iter().map(|(t, s)| (*t, (*s).to_string())).collect(),
    );
    let bytes = frame.as_bytes(WriteOptions::default()).unwrap();
    Frame::Binary(BinaryFrame::new(
        FrameId::Valid(Cow::Borrowed("SYLT")),
        bytes,
    ))
}

fn lofty_mp3(path: &PathBuf) {
    fs::write(path, minimal_mp3()).unwrap();
    let mut tag = Id3v2Tag::new();
    tag.insert(Frame::UnsynchronizedText(UnsynchronizedTextFrame::new(
        TextEncoding::UTF8,
        *b"eng",
        "",
        USLT_ENG,
    )));
    tag.insert(Frame::UnsynchronizedText(UnsynchronizedTextFrame::new(
        TextEncoding::UTF8,
        *b"fra",
        "",
        USLT_FRA,
    )));
    tag.insert(sylt_binary(TimestampFormat::MS, "ms", &MS_LINES));
    tag.insert(sylt_binary(TimestampFormat::MPEG, "frames", &FRAME_LINES));
    tag.save_to_path(path, WriteOptions::default()).unwrap();
}

// -- Reading --

/// Description, timestamp unit (1 = MPEG frames, 2 = ms) and timed lines of one SYLT frame.
type SyltRead = (String, u8, Vec<(u32, String)>);

struct Read {
    uslt: Vec<(String, String, String)>,
    sylt: Vec<SyltRead>,
    generic_unsync: Vec<String>,
    generic_lyrics: Vec<String>,
    generic_langs: Vec<(String, String)>,
    sample_rate: u32,
    frame_samples: u32,
}

/// Samples per MPEG audio frame, needed to turn SYLT frame units into milliseconds.
fn samples_per_frame(p: &MpegProperties) -> u32 {
    match (p.version(), p.layer()) {
        (_, Layer::Layer1) => 384,
        (MpegVersion::V1, Layer::Layer3) | (_, Layer::Layer2) => 1152,
        _ => 576,
    }
}

fn read_mp3(path: &PathBuf) -> Read {
    let mut file = fs::File::open(path).unwrap();
    let mpeg = MpegFile::read_from(&mut file, ParseOptions::new().read_cover_art(false)).unwrap();
    let tag = mpeg.id3v2().expect("id3v2 tag");
    let uslt = tag
        .unsync_text()
        .map(|f| {
            (
                String::from_utf8_lossy(&f.language).into_owned(),
                f.description.to_string(),
                f.content.to_string(),
            )
        })
        .collect();
    let mut sylt = Vec::new();
    for f in tag.iter() {
        if let Frame::Binary(b) = f {
            if b.id().as_str() == "SYLT" {
                let p = SynchronizedTextFrame::parse(&b.data, b.flags()).unwrap();
                sylt.push((
                    p.description.clone().unwrap_or_default(),
                    p.timestamp_format as u8,
                    p.content.clone(),
                ));
            }
        }
    }
    let generic = Tag::from(tag.clone());
    Read {
        uslt,
        sylt,
        generic_unsync: generic
            .get_strings(ItemKey::UnsyncLyrics)
            .map(String::from)
            .collect(),
        generic_lyrics: generic
            .get_strings(ItemKey::Lyrics)
            .map(String::from)
            .collect(),
        generic_langs: generic
            .get_items(ItemKey::UnsyncLyrics)
            .map(|i| {
                (
                    String::from_utf8_lossy(i.lang()).into_owned(),
                    i.description().to_string(),
                )
            })
            .collect(),
        sample_rate: mpeg.properties().sample_rate(),
        frame_samples: samples_per_frame(mpeg.properties()),
    }
}

fn check(read: &Read) {
    let uslt = |lang: &str, text: &str| (lang.to_string(), String::new(), text.to_string());
    // Every USLT frame is kept, in file order, with language and description.
    assert_eq!(
        read.uslt,
        vec![uslt("eng", USLT_ENG), uslt("fra", USLT_FRA)]
    );
    // SYLT stays a binary frame; SynchronizedTextFrame::parse decodes both units.
    let lines = |l: &[(u32, &str)]| {
        l.iter()
            .map(|(t, s)| (*t, s.to_string()))
            .collect::<Vec<_>>()
    };
    assert_eq!(
        read.sylt,
        vec![
            ("ms".to_string(), 2, lines(&MS_LINES)),
            ("frames".to_string(), 1, lines(&FRAME_LINES)),
        ]
    );
    // The generic tag carries one UnsyncLyrics item per USLT frame, with language and description,
    // and never an ItemKey::Lyrics item from ID3v2.
    assert_eq!(read.generic_unsync, vec![USLT_ENG, USLT_FRA]);
    assert!(read.generic_lyrics.is_empty());
    assert_eq!(
        read.generic_langs,
        vec![
            ("eng".to_string(), String::new()),
            ("fra".to_string(), String::new())
        ]
    );
    // MPEG1 Layer III at 44100 Hz: 1152 samples per frame, so frame 100 is 2612 ms.
    assert_eq!((read.sample_rate, read.frame_samples), (44_100, 1152));
    let ms = u64::from(100u32) * u64::from(read.frame_samples) * 1000 / u64::from(read.sample_rate);
    assert_eq!(ms, 2612);
}

#[test]
fn id3v2_written_by_lofty() {
    let f = TempFile::new("lofty.mp3");
    lofty_mp3(&f.0);
    check(&read_mp3(&f.0));
}

#[test]
fn id3v2_3_by_hand() {
    let f = TempFile::new("hand3.mp3");
    fs::write(&f.0, hand_mp3(3)).unwrap();
    check(&read_mp3(&f.0));
}

#[test]
fn id3v2_4_by_hand() {
    let f = TempFile::new("hand4.mp3");
    fs::write(&f.0, hand_mp3(4)).unwrap();
    check(&read_mp3(&f.0));
}

fn has(bytes: &[u8], needle: &[u8]) -> bool {
    bytes.windows(needle.len()).any(|w| w == needle)
}

#[test]
fn vorbis_and_mp4_generic_keys() {
    let flac = TempFile::new("a.flac");
    fs::write(&flac.0, minimal_flac()).unwrap();
    let mut vorbis = Tag::new(TagType::VorbisComments);
    vorbis.insert_text(ItemKey::Lyrics, "synced text".into());
    vorbis.insert_text(ItemKey::UnsyncLyrics, "plain text".into());
    vorbis
        .save_to_path(&flac.0, WriteOptions::default())
        .unwrap();
    let raw = fs::read(&flac.0).unwrap();
    assert!(has(&raw, b"LYRICS=synced"));
    assert!(has(&raw, b"UNSYNCEDLYRICS=plain"));
    let tagged = Probe::open(&flac.0).unwrap().read().unwrap();
    let t = tagged.primary_tag().unwrap();
    assert_eq!(t.get_string(ItemKey::Lyrics), Some("synced text"));
    assert_eq!(t.get_string(ItemKey::UnsyncLyrics), Some("plain text"));

    let m4a = TempFile::new("a.m4a");
    fs::write(&m4a.0, minimal_mp4()).unwrap();
    let mut ilst = Tag::new(TagType::Mp4Ilst);
    ilst.insert_text(ItemKey::Lyrics, "m4a text".into());
    ilst.save_to_path(&m4a.0, WriteOptions::default()).unwrap();
    let raw = fs::read(&m4a.0).unwrap();
    assert!(has(&raw, b"\xA9lyr"));
    let tagged = Probe::open(&m4a.0).unwrap().read().unwrap();
    let t = tagged.primary_tag().unwrap();
    assert_eq!(t.get_string(ItemKey::Lyrics), Some("m4a text"));
    assert_eq!(t.get_string(ItemKey::UnsyncLyrics), None);

    let m4a_plain = TempFile::new("b.m4a");
    fs::write(&m4a_plain.0, minimal_mp4()).unwrap();
    let mut ilst = Tag::new(TagType::Mp4Ilst);
    ilst.insert_text(ItemKey::UnsyncLyrics, "m4a plain".into());
    ilst.save_to_path(&m4a_plain.0, WriteOptions::default())
        .unwrap();
    let tagged = Probe::open(&m4a_plain.0).unwrap().read().unwrap();
    let t = tagged.primary_tag().unwrap();
    // An UnsyncLyrics item is stored in the same atom and reads back as Lyrics.
    assert_eq!(t.get_string(ItemKey::Lyrics), Some("m4a plain"));
    assert_eq!(t.get_string(ItemKey::UnsyncLyrics), None);
}
