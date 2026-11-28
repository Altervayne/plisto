// Read-path tests over throwaway audio files: precedence, SYLT units, language pick, formats, shared
// stems and the cache.

use super::cache::{Key, LyricsCache};
use super::model::LyricsKind;
use super::probe_p2::{
    hand_mp3, minimal_flac, minimal_mp3, raw_frame, raw_sylt, raw_uslt, synchsafe,
};
use super::source::{read_sources, shares_stem, sidecar_path, Found};
use crate::covers::test_support::minimal_mp4;
use crate::dto::LyricsSourceKind;
use lofty::config::WriteOptions;
use lofty::tag::{ItemKey, Tag, TagExt, TagType};
use std::fs;
use std::path::{Path, PathBuf};

struct Dir(PathBuf);

impl Dir {
    fn new(name: &str) -> Self {
        let dir =
            std::env::temp_dir().join(format!("plisto_lyrics_src_{}_{name}", std::process::id()));
        let _ = fs::remove_dir_all(&dir);
        fs::create_dir_all(&dir).unwrap();
        Dir(dir)
    }

    fn write(&self, name: &str, bytes: &[u8]) -> PathBuf {
        let path = self.0.join(name);
        fs::write(&path, bytes).unwrap();
        path
    }
}

impl Drop for Dir {
    fn drop(&mut self) {
        let _ = fs::remove_dir_all(&self.0);
    }
}

const LRC: &str = "[00:01.00]one\n[00:02.00]two\n";
const PLAIN: &str = "line one\nline two";

// An ID3v2.4 MP3 holding `frames`.
fn mp3_with(frames: Vec<Vec<u8>>) -> Vec<u8> {
    let body: Vec<u8> = frames.concat();
    let mut file = b"ID3".to_vec();
    file.extend_from_slice(&[4, 0, 0]);
    file.extend_from_slice(&synchsafe(body.len()));
    file.extend(body);
    file.extend(minimal_mp3());
    file
}

fn kinds(found: &[Found]) -> Vec<(LyricsSourceKind, LyricsKind)> {
    found.iter().map(|f| (f.info.kind, f.info.lyrics)).collect()
}

fn times(found: &Found) -> Vec<i64> {
    found.doc.timeline().iter().map(|t| t.time_ms).collect()
}

fn read(audio: &Path, locale: &str) -> Vec<Found> {
    read_sources(audio, locale, None).unwrap().found
}

#[test]
fn sidecar_then_embedded_synced_then_embedded_plain() {
    use LyricsKind::{Plain, Synced};
    use LyricsSourceKind::{Sidecar, Tags};
    let dir = Dir::new("precedence");
    let audio = dir.write(
        "song.mp3",
        &mp3_with(vec![
            raw_uslt(4, b"eng", "", PLAIN),
            raw_sylt(4, 2, "", &[(1000, "one"), (2500, "two")]),
        ]),
    );
    dir.write("song.lrc", b"just text");
    let found = read(&audio, "en");
    assert_eq!(
        kinds(&found),
        vec![(Sidecar, Plain), (Tags, Synced), (Tags, Plain)]
    );
    assert_eq!(found[0].info.name.as_deref(), Some("song.lrc"));

    fs::remove_file(sidecar_path(&audio)).unwrap();
    assert_eq!(
        kinds(&read(&audio, "en")),
        vec![(Tags, Synced), (Tags, Plain)]
    );

    let plain_only = dir.write("plain.mp3", &mp3_with(vec![raw_uslt(4, b"eng", "", PLAIN)]));
    assert_eq!(kinds(&read(&plain_only, "en")), vec![(Tags, Plain)]);
}

#[test]
fn a_plain_sidecar_beats_synced_tags() {
    let dir = Dir::new("sidecar_wins");
    let audio = dir.write("a.mp3", &mp3_with(vec![raw_uslt(4, b"eng", "", LRC)]));
    dir.write("a.lrc", b"[00:09.00]from the file\n");
    let found = read(&audio, "en");
    assert_eq!(found[0].info.kind, LyricsSourceKind::Sidecar);
    assert_eq!(found[1].info.kind, LyricsSourceKind::Tags);
}

#[test]
fn a_sidecar_with_no_lyrics_is_no_source() {
    let dir = Dir::new("empty_sidecar");
    let audio = dir.write("a.mp3", &mp3_with(vec![raw_uslt(4, b"eng", "", PLAIN)]));
    dir.write("a.lrc", b"[ti:Only a tag]\n");
    assert_eq!(read(&audio, "en").len(), 1);
}

#[test]
fn sylt_in_milliseconds() {
    let dir = Dir::new("sylt_ms");
    let audio = dir.write(
        "a.mp3",
        &mp3_with(vec![raw_sylt(4, 2, "", &[(1000, "one"), (2500, "two")])]),
    );
    let found = read(&audio, "en");
    assert_eq!(times(&found[0]), vec![1000, 2500]);
    assert_eq!(found[0].doc.lines[1].text, "two");
}

#[test]
fn sylt_in_mpeg_frames_converts_by_the_files_frame_size() {
    let dir = Dir::new("sylt_frames");
    let audio = dir.write(
        "a.mp3",
        &mp3_with(vec![raw_sylt(4, 1, "", &[(100, "one"), (200, "two")])]),
    );
    // MPEG1 Layer III at 44100 Hz: 1152 samples per frame.
    assert_eq!(times(&read(&audio, "en")[0]), vec![2612, 5224]);
}

#[test]
fn a_sylt_that_is_not_lyrics_or_does_not_parse_is_skipped() {
    let dir = Dir::new("sylt_skip");
    let mut events = raw_sylt(4, 2, "", &[(1000, "one")]);
    // The content type byte: frame header 10, encoding 1, language 3, unit 1, then the type.
    events[10 + 1 + 3 + 1] = 2;
    let garbage = raw_frame(4, b"SYLT", &[0xFF, 1, 2]);
    let audio = dir.write(
        "a.mp3",
        &mp3_with(vec![events, garbage, raw_uslt(4, b"eng", "", PLAIN)]),
    );
    assert_eq!(read(&audio, "en").len(), 1);
}

#[test]
fn the_app_language_picks_among_several_texts() {
    let dir = Dir::new("language");
    let audio = dir.write(
        "a.mp3",
        &mp3_with(vec![
            raw_uslt(4, b"eng", "", "english"),
            raw_uslt(4, b"fra", "", "francais"),
        ]),
    );
    let first = |locale| read(&audio, locale)[0].info.lang.clone();
    assert_eq!(first("fr").as_deref(), Some("fra"));
    assert_eq!(first("en").as_deref(), Some("eng"));
    assert_eq!(read(&audio, "fr").len(), 2);
}

#[test]
fn a_fully_tagged_mp3_lists_every_source() {
    let dir = Dir::new("hand");
    let audio = dir.write("a.mp3", &hand_mp3(3));
    // Two SYLT (ms, frames) and two USLT.
    assert_eq!(read(&audio, "en").len(), 4);
}

#[test]
fn lrc_text_in_uslt_counts_as_synced() {
    let dir = Dir::new("uslt_lrc");
    let audio = dir.write(
        "a.mp3",
        &mp3_with(vec![
            raw_uslt(4, b"eng", "", PLAIN),
            raw_uslt(4, b"eng", "x", LRC),
        ]),
    );
    let found = read(&audio, "en");
    assert_eq!(found[0].info.lyrics, LyricsKind::Synced);
    assert_eq!(found[1].info.lyrics, LyricsKind::Plain);
}

#[test]
fn vorbis_lyrics_key_comes_before_unsynced_and_lrc_text_is_synced() {
    let dir = Dir::new("flac");
    let audio = dir.write("a.flac", &minimal_flac());
    let mut tag = Tag::new(TagType::VorbisComments);
    tag.insert_text(ItemKey::UnsyncLyrics, PLAIN.into());
    tag.insert_text(ItemKey::Lyrics, LRC.into());
    tag.save_to_path(&audio, WriteOptions::default()).unwrap();
    let found = read(&audio, "en");
    assert_eq!(found.len(), 2);
    assert_eq!(found[0].info.lyrics, LyricsKind::Synced);
    assert_eq!(found[1].info.lyrics, LyricsKind::Plain);
    assert_eq!(found[0].info.lang, None);
}

#[test]
fn m4a_text_is_sniffed_for_stamps() {
    let dir = Dir::new("m4a");
    for (name, text, kind) in [
        ("synced.m4a", LRC, LyricsKind::Synced),
        ("plain.m4a", PLAIN, LyricsKind::Plain),
    ] {
        let audio = dir.write(name, &minimal_mp4());
        let mut tag = Tag::new(TagType::Mp4Ilst);
        tag.insert_text(ItemKey::Lyrics, text.into());
        tag.save_to_path(&audio, WriteOptions::default()).unwrap();
        let found = read(&audio, "en");
        assert_eq!(found.len(), 1, "{name}");
        assert_eq!(found[0].info.lyrics, kind, "{name}");
    }
}

#[test]
fn an_unreadable_audio_file_has_no_embedded_source() {
    let dir = Dir::new("junk");
    let audio = dir.write("a.mp3", b"not audio at all");
    assert!(read(&audio, "en").is_empty());
    assert!(read(&dir.0.join("gone.mp3"), "en").is_empty());
}

#[test]
fn an_unknown_encoding_label_is_the_one_error() {
    let dir = Dir::new("encoding");
    let audio = dir.write("a.mp3", &mp3_with(Vec::new()));
    dir.write("a.lrc", LRC.as_bytes());
    assert!(read_sources(&audio, "en", Some("no-such-encoding")).is_err());
    assert!(read_sources(&audio, "en", Some("windows-1252")).is_ok());
}

#[test]
fn another_audio_file_with_the_same_stem_shares_the_sidecar() {
    let dir = Dir::new("shared");
    let mp3 = dir.write("song.mp3", &minimal_mp3());
    dir.write("other.mp3", &minimal_mp3());
    dir.write("song.lrc", LRC.as_bytes());
    assert!(!shares_stem(&mp3));
    dir.write("SONG.flac", &minimal_flac());
    assert!(shares_stem(&mp3));
}

#[test]
fn the_cache_reads_again_when_the_sidecar_size_or_mtime_changes() {
    let dir = Dir::new("cache");
    let audio = dir.write("a.mp3", &mp3_with(Vec::new()));
    let sidecar = dir.write("a.lrc", LRC.as_bytes());
    let cache = LyricsCache::default();
    let reads = std::cell::Cell::new(0);
    let get = || {
        let key = Key::of(&audio, "en", None).unwrap();
        cache
            .get_or_read(7, key, || {
                reads.set(reads.get() + 1);
                read_sources(&audio, "en", None)
            })
            .unwrap()
    };
    assert_eq!(get().found.len(), 1);
    get();
    assert_eq!(reads.get(), 1);

    // Same size, later mtime.
    let file = fs::File::options().write(true).open(&sidecar).unwrap();
    file.set_modified(std::time::SystemTime::now() + std::time::Duration::from_secs(5))
        .unwrap();
    drop(file);
    get();
    assert_eq!(reads.get(), 2);

    // A different size.
    fs::write(&sidecar, "[00:01.00]one\n[00:02.00]two\n[00:03.00]three\n").unwrap();
    let third = get();
    assert_eq!(reads.get(), 3);
    assert_eq!(third.found[0].doc.lines.len(), 3);

    // The sidecar going away.
    fs::remove_file(&sidecar).unwrap();
    let gone = get();
    assert!(gone.found.is_empty());
    assert_eq!(gone.sidecar_hash, None);
    assert_eq!(reads.get(), 4);
}

#[test]
fn the_cache_key_covers_the_encoding_pick_and_the_language() {
    let dir = Dir::new("cache_key");
    let audio = dir.write("a.mp3", &mp3_with(Vec::new()));
    let en = Key::of(&audio, "en", None).unwrap();
    assert_ne!(en, Key::of(&audio, "fr", None).unwrap());
    assert_ne!(en, Key::of(&audio, "en", Some("gbk")).unwrap());
    assert!(Key::of(&dir.0.join("gone.mp3"), "en", None).is_none());
}

// A chunk of a RIFF (little-endian) or IFF (big-endian) file, padded to an even length.
fn chunk(id: &[u8; 4], body: &[u8], big: bool) -> Vec<u8> {
    let len = body.len() as u32;
    let mut c = id.to_vec();
    c.extend_from_slice(&if big {
        len.to_be_bytes()
    } else {
        len.to_le_bytes()
    });
    c.extend_from_slice(body);
    if body.len() % 2 == 1 {
        c.push(0);
    }
    c
}

fn id3_body(frames: Vec<Vec<u8>>) -> Vec<u8> {
    let mp3 = mp3_with(frames);
    mp3[..mp3.len() - minimal_mp3().len()].to_vec()
}

fn container(form: &[u8; 4], kind: &[u8; 4], chunks: Vec<Vec<u8>>, big: bool) -> Vec<u8> {
    let body: Vec<u8> = [kind.to_vec(), chunks.concat()].concat();
    chunk(form, &body, big)
}

fn wav_with(frames: Vec<Vec<u8>>) -> Vec<u8> {
    let mut fmt = vec![1, 0, 1, 0];
    fmt.extend_from_slice(&44_100u32.to_le_bytes());
    fmt.extend_from_slice(&88_200u32.to_le_bytes());
    fmt.extend_from_slice(&[2, 0, 16, 0]);
    container(
        b"RIFF",
        b"WAVE",
        vec![
            chunk(b"fmt ", &fmt, false),
            chunk(b"data", &[0; 4], false),
            chunk(b"id3 ", &id3_body(frames), false),
        ],
        false,
    )
}

fn aiff_with(frames: Vec<Vec<u8>>) -> Vec<u8> {
    let mut comm = vec![0, 1, 0, 0, 0, 1, 0, 16];
    comm.extend_from_slice(&[0x40, 0x0E, 0xAC, 0x44, 0, 0, 0, 0, 0, 0]);
    container(
        b"FORM",
        b"AIFF",
        vec![
            chunk(b"COMM", &comm, true),
            chunk(b"SSND", &[0; 10], true),
            chunk(b"ID3 ", &id3_body(frames), true),
        ],
        true,
    )
}

#[test]
fn wav_and_aiff_read_id3v2_natively() {
    let dir = Dir::new("riff");
    let frames = || {
        vec![
            raw_uslt(4, b"fra", "", PLAIN),
            raw_sylt(4, 2, "", &[(1000, "one"), (2500, "two")]),
            // MPEG frame units have no frame size here.
            raw_sylt(4, 1, "", &[(100, "one")]),
        ]
    };
    for (name, bytes) in [
        ("a.wav", wav_with(frames())),
        ("a.aiff", aiff_with(frames())),
    ] {
        let found = read(&dir.write(name, &bytes), "fr");
        assert_eq!(found.len(), 2, "{name}");
        assert_eq!(times(&found[0]), vec![1000, 2500], "{name}");
        assert_eq!(found[1].info.lang.as_deref(), Some("fra"), "{name}");
    }
}

#[test]
fn embedded_text_over_the_cap_is_no_source() {
    let dir = Dir::new("oversized");
    let big = "a".repeat(super::encoding::MAX_LYRICS_BYTES + 1);
    let audio = dir.write(
        "a.mp3",
        &mp3_with(vec![
            raw_uslt(4, b"eng", "", &big),
            raw_sylt(4, 2, "", &[(1000, &big)]),
            raw_uslt(4, b"eng", "", PLAIN),
        ]),
    );
    assert_eq!(read(&audio, "en").len(), 1);
}

#[test]
fn an_mp3_with_only_an_ape_tag_reads_the_generic_tag() {
    let dir = Dir::new("ape");
    let audio = dir.write("a.mp3", &minimal_mp3());
    let mut tag = Tag::new(TagType::Ape);
    tag.insert_text(ItemKey::Lyrics, LRC.into());
    tag.save_to_path(&audio, WriteOptions::default()).unwrap();
    let found = read(&audio, "en");
    assert_eq!(found.len(), 1);
    assert_eq!(found[0].info.lyrics, LyricsKind::Synced);
}
