/*
 * Finds a track's lyrics beside and inside its audio file. Order: the sidecar `<stem>.lrc`, then embedded
 * synced lyrics, then embedded plain lyrics; within the two embedded groups a source in the app language
 * comes first. Embedded text that parses as LRC counts as synced whatever tag field held it. ID3v2 is
 * read through its native frames, because the generic tag knows neither SYLT nor a language per frame.
 * Each tag source is then named by the field the write walker finds it in, with the hash a save of
 * that field compares against.
 */

// -- Library Imports --
use std::fs::File;
use std::io::BufReader;
use std::path::{Path, PathBuf};
use std::time::Duration;

use lofty::config::ParseOptions;
use lofty::file::{AudioFile, FileType, TaggedFile, TaggedFileExt};
use lofty::id3::v2::{
    Frame, Id3v2Tag, SyncTextContentType, SynchronizedTextFrame, TimestampFormat,
};
use lofty::iff::aiff::AiffFile;
use lofty::iff::wav::WavFile;
use lofty::mpeg::{Layer, MpegFile, MpegProperties, MpegVersion};
use lofty::probe::Probe;
use lofty::tag::{ItemKey, Tag};

// -- Local Imports --
use super::encoding::{read_capped, LyricsError, MAX_LYRICS_BYTES};
use super::lrc::parse_str;
use super::model::{LyricsDoc, LyricsKind};
use super::{content_hash, parse_bytes};
use crate::audio::stream::isolate::bounded::run_within;
use crate::dto::{LyricsSourceInfo, LyricsSourceKind};
use crate::file_writes::lyrics_tag::field::{read_fields, LyricsUnit};
use crate::normalize::is_audio;

/// One place lyrics were found and what was read from it.
#[derive(Debug, Clone)]
pub struct Found {
    pub info: LyricsSourceInfo,
    pub doc: LyricsDoc,
    /// The blake3 of the tag field the source was read from; None for the sidecar.
    pub tag_hash: Option<String>,
}

/// Every lyrics source of a file in display order, and the sidecar as read: its document and the hash
/// of its bytes (see `content_hash`), both None when there is no sidecar or it cannot be read. Both are
/// kept whichever source is shown first, so a save can edit the sidecar even when it holds only tag
/// lines, and can tell it was not touched since. `field_hash` is the hash of the file's first
/// writable lyrics tag field, which a save into the tags writes when no tag source is shown.
#[derive(Debug, Clone, Default)]
pub struct Sources {
    pub found: Vec<Found>,
    pub sidecar_doc: Option<LyricsDoc>,
    pub sidecar_hash: Option<String>,
    pub field_hash: Option<String>,
}

/// The sidecar beside an audio file: same folder and stem, `.lrc`.
pub fn sidecar_path(audio: &Path) -> PathBuf {
    audio.with_extension("lrc")
}

/// Whether another audio file in the folder has the same stem, so one sidecar serves both.
pub fn shares_stem(audio: &Path) -> bool {
    let (Some(dir), Some(stem), Some(name)) =
        (audio.parent(), audio.file_stem(), audio.file_name())
    else {
        return false;
    };
    let stem = stem.to_string_lossy().to_lowercase();
    let Ok(entries) = std::fs::read_dir(dir) else {
        return false;
    };
    entries.flatten().any(|e| {
        let path = e.path();
        let other = e.file_name();
        other != name
            && path
                .file_stem()
                .is_some_and(|s| s.to_string_lossy().to_lowercase() == stem)
            && path
                .extension()
                .is_some_and(|x| is_audio(&x.to_string_lossy()))
    })
}

/// Every lyrics source of `audio` in display order, the first being what the Player shows. `forced` is
/// an encoding label applied to the sidecar only; an unknown label is the one error. An unreadable or
/// oversized sidecar and an unreadable audio file read as no source.
pub fn read_sources(
    audio: &Path,
    locale: &str,
    forced: Option<&str>,
) -> Result<Sources, LyricsError> {
    let mut found = Vec::new();
    let bytes = sidecar_bytes(audio);
    let sidecar_doc = bytes
        .as_deref()
        .map(|b| parse_bytes(b, forced))
        .transpose()?;
    found.extend(
        sidecar_doc
            .as_ref()
            .and_then(|doc| sidecar_found(audio, doc)),
    );
    let mut embedded = read_embedded(audio);
    // A file the write walker cannot read has tag sources that no save can name.
    let units = read_fields(audio)
        .ok()
        .flatten()
        .map(|f| f.units)
        .unwrap_or_default();
    name_fields(&mut embedded, &units);
    found.extend(embedded_order(embedded, Some(locale)));
    Ok(Sources {
        found,
        sidecar_doc,
        sidecar_hash: bytes.as_deref().map(content_hash),
        field_hash: units.iter().find(|u| !u.synced).map(|u| u.hash.clone()),
    })
}

/// The lyrics sources of a file opened from outside the library: the sidecar beside it, read within
/// `wait`, then `embedded`, the source its tags held when it was opened. Neither the sidecar's document
/// nor its hash is kept, so nothing can save over it. A sidecar that does not answer in time is no source.
pub fn read_opened(
    audio: &Path,
    embedded: Option<Found>,
    forced: Option<&str>,
    wait: Duration,
) -> Result<Sources, LyricsError> {
    let beside = audio.to_path_buf();
    let bytes = run_within(wait, move || sidecar_bytes(&beside)).flatten();
    let sidecar = bytes
        .as_deref()
        .map(|b| parse_bytes(b, forced))
        .transpose()?;
    let mut found: Vec<Found> = sidecar
        .as_ref()
        .and_then(|doc| sidecar_found(audio, doc))
        .into_iter()
        .collect();
    found.extend(embedded.filter(|f| f.doc.kind != LyricsKind::None));
    Ok(Sources {
        found,
        ..Sources::default()
    })
}

/// Embedded sources in display order: synced before plain, each side in the app language first when
/// `locale` is given, then in file order. A source with nothing to show is dropped.
pub fn embedded_order(found: Vec<Found>, locale: Option<&str>) -> Vec<Found> {
    let (mut synced, mut plain): (Vec<Found>, Vec<Found>) = found
        .into_iter()
        .filter(|f| f.doc.kind != LyricsKind::None)
        .partition(|f| matches!(f.doc.kind, LyricsKind::Synced | LyricsKind::Words));
    if let Some(locale) = locale {
        prefer_language(&mut synced, locale);
        prefer_language(&mut plain, locale);
    }
    synced.extend(plain);
    synced
}

/// A source read from a tag field: `text` parsed, with its language code. None when the text is over
/// the lyrics size cap.
pub fn tag_source(text: &str, lang: Option<String>) -> Option<Found> {
    if text.len() > MAX_LYRICS_BYTES {
        return None;
    }
    let doc = parse_str(text);
    Some(Found {
        info: LyricsSourceInfo {
            kind: LyricsSourceKind::Tags,
            name: None,
            lyrics: doc.kind,
            lang,
            field: None,
        },
        doc,
        tag_hash: None,
    })
}

/// What the sidecar beside `audio` holds, read as `read_sources` reads it. A sidecar that cannot be read
/// or is over the size cap holds nothing to show.
pub fn sidecar_kind(audio: &Path) -> LyricsKind {
    sidecar_bytes(audio)
        .and_then(|b| parse_bytes(&b, None).ok())
        .map_or(LyricsKind::None, |doc| doc.kind)
}

/// The best kind the generic tags of a parsed file hold, read as `read_sources` reads a file with no
/// ID3v2 tag.
pub fn tags_kind(tagged: &TaggedFile) -> LyricsKind {
    best_kind(&tags_sources(tagged))
}

/// The lyrics sources the generic tags of a parsed file hold, in file order.
pub fn tags_sources(tagged: &TaggedFile) -> Vec<Found> {
    tagged.tags().iter().flat_map(generic_sources).collect()
}

/// The lyrics sources the ID3v2 tag of a parsed MP3 holds, its SYLT frame units sized by the audio. None
/// when the file has no ID3v2 tag.
pub fn mpeg_sources(mpeg: &MpegFile) -> Option<Vec<Found>> {
    Some(tag_sources(
        mpeg.id3v2()?,
        Some(frame_size(mpeg.properties())),
    ))
}

/// The lyrics sources the ID3v2 tag of a parsed WAV or AIFF file holds. None when there is no such tag.
pub fn id3_tag_sources(tag: Option<&Id3v2Tag>) -> Option<Vec<Found>> {
    Some(tag_sources(tag?, None))
}

/// The best kind of several sources, `LyricsKind::None` when there are none.
pub fn best_kind(found: &[Found]) -> LyricsKind {
    found
        .iter()
        .map(|f| f.doc.kind)
        .max()
        .unwrap_or(LyricsKind::None)
}

// The sidecar's bytes; None when there is none, it cannot be read or it is over the size cap.
fn sidecar_bytes(audio: &Path) -> Option<Vec<u8>> {
    let file = File::open(sidecar_path(audio)).ok()?;
    read_capped(BufReader::new(file)).ok()
}

// The sidecar as a source; None when it holds no lyrics to show.
fn sidecar_found(audio: &Path, doc: &LyricsDoc) -> Option<Found> {
    if doc.kind == LyricsKind::None {
        return None;
    }
    let name = sidecar_path(audio)
        .file_name()
        .map(|n| n.to_string_lossy().into_owned());
    Some(Found {
        info: LyricsSourceInfo {
            kind: LyricsSourceKind::Sidecar,
            name,
            lyrics: doc.kind,
            lang: None,
            field: None,
        },
        doc: doc.clone(),
        tag_hash: None,
    })
}

// Names each tag source by the field it was read from: a text field by the document its text
// parses to, then a SYLT frame, whose text the reader rebuilds, by its language in file order.
fn name_fields(found: &mut [Found], units: &[LyricsUnit]) {
    let mut used = vec![false; units.len()];
    let mut name = |f: &mut Found, pick: &dyn Fn(&LyricsUnit, &Found) -> bool| {
        let at = (0..units.len()).find(|&i| !used[i] && pick(&units[i], f));
        if let Some(i) = at {
            used[i] = true;
            f.info.field = Some(units[i].field.clone());
            f.tag_hash = Some(units[i].hash.clone());
        }
    };
    for f in found.iter_mut() {
        name(f, &|u, f| {
            !u.synced && u.text.as_deref().is_some_and(|t| parse_str(t) == f.doc)
        });
    }
    for f in found.iter_mut().filter(|f| f.info.field.is_none()) {
        name(f, &|u, f| u.synced && u.field.lang == f.info.lang);
    }
}

// A stable sort, so file order holds inside each side of the split.
fn prefer_language(found: &mut [Found], locale: &str) {
    let codes: &[&str] = match locale {
        "fr" => &["fra", "fre"],
        _ => &["eng"],
    };
    found.sort_by_key(|f| {
        !f.info
            .lang
            .as_deref()
            .is_some_and(|l| codes.contains(&l.to_ascii_lowercase().as_str()))
    });
}

// -- Embedded --

// Text over the lyrics size cap is no source, not a truncated one.
fn embedded(text: &str, lang: Option<[u8; 3]>) -> Option<Found> {
    tag_source(text, lang_label(lang))
}

// Three ASCII letters other than the "no language" marker, else None.
fn lang_label(lang: Option<[u8; 3]>) -> Option<String> {
    let l = lang?;
    let ok = l.iter().all(u8::is_ascii_alphabetic) && !l.eq_ignore_ascii_case(b"XXX");
    ok.then(|| String::from_utf8_lossy(&l).to_ascii_lowercase())
}

/// Every embedded lyrics source of the file at `audio`, in file order.
pub fn read_embedded(audio: &Path) -> Vec<Found> {
    let options = ParseOptions::new().read_cover_art(false);
    let Ok(probe) = Probe::open(audio) else {
        return Vec::new();
    };
    let Ok(probe) = probe.options(options).guess_file_type() else {
        return Vec::new();
    };
    if let Some(found) = probe
        .file_type()
        .and_then(|t| id3_sources(audio, t, options))
    {
        return found;
    }
    match probe.read() {
        Ok(tagged) => tagged.tags().iter().flat_map(generic_sources).collect(),
        Err(_) => Vec::new(),
    }
}

// The ID3v2 tag of an MP3, WAV or AIFF read through its native frames. None when the file is another
// type or has no ID3v2 tag, so its generic tags (an APE tag on an MP3) are read instead.
fn id3_sources(audio: &Path, file_type: FileType, options: ParseOptions) -> Option<Vec<Found>> {
    let mut file = File::open(audio).ok()?;
    match file_type {
        FileType::Mpeg => {
            let mpeg = MpegFile::read_from(&mut file, options).ok()?;
            Some(tag_sources(
                mpeg.id3v2()?,
                Some(frame_size(mpeg.properties())),
            ))
        }
        FileType::Wav => {
            let wav = WavFile::read_from(&mut file, options).ok()?;
            Some(tag_sources(wav.id3v2()?, None))
        }
        FileType::Aiff => {
            let aiff = AiffFile::read_from(&mut file, options).ok()?;
            Some(tag_sources(aiff.id3v2()?, None))
        }
        _ => None,
    }
}

// Vorbis comments, APE and MP4 atoms: `Lyrics` first (it may hold LRC text), then `UnsyncLyrics`. An
// MP4 file only ever has the first.
fn generic_sources(tag: &Tag) -> Vec<Found> {
    [ItemKey::Lyrics, ItemKey::UnsyncLyrics]
        .into_iter()
        .flat_map(|key| tag.get_items(key))
        .filter_map(|item| embedded(item.value().text()?, Some(*item.lang())))
        .collect()
}

/// The MPEG frame size of the audio, which turns SYLT frame units into milliseconds.
#[derive(Clone, Copy)]
struct FrameSize {
    samples: u64,
    rate: u64,
}

fn frame_size(props: &MpegProperties) -> FrameSize {
    FrameSize {
        samples: u64::from(samples_per_frame(props)),
        rate: u64::from(props.sample_rate()),
    }
}

fn tag_sources(tag: &Id3v2Tag, size: Option<FrameSize>) -> Vec<Found> {
    let mut out = synced_frames(tag, size);
    out.extend(
        tag.unsync_text()
            .filter_map(|f| embedded(&f.content, Some(f.language))),
    );
    out
}

// SYLT frames that hold lyrics, as synced documents. A frame that does not parse, whose text is over the
// cap, or that counts in MPEG frames where the file has no frame size, is skipped.
fn synced_frames(tag: &Id3v2Tag, size: Option<FrameSize>) -> Vec<Found> {
    tag.iter()
        .filter_map(|frame| {
            let Frame::Binary(binary) = frame else {
                return None;
            };
            if binary.id().as_str() != "SYLT" {
                return None;
            }
            let sylt = SynchronizedTextFrame::parse(&binary.data, binary.flags()).ok()?;
            if sylt.content_type != SyncTextContentType::Lyrics {
                return None;
            }
            if sylt.content.iter().map(|(_, t)| t.len()).sum::<usize>() > MAX_LYRICS_BYTES {
                return None;
            }
            let to_ms = |at: u32| match (sylt.timestamp_format, size) {
                (TimestampFormat::MS, _) => Some(u64::from(at)),
                (_, Some(s)) if s.rate > 0 => Some(u64::from(at) * s.samples * 1000 / s.rate),
                _ => None,
            };
            let mut text = String::new();
            for (at, line) in &sylt.content {
                let ms = to_ms(*at)?;
                let line = line.trim_matches(['\r', '\n']).replace(['\r', '\n'], " ");
                text.push_str(&format!("[{}]{line}\n", stamp(ms)));
            }
            embedded(&text, Some(sylt.language))
        })
        .collect()
}

// `mm:ss.xxx`, so a frame-unit stamp keeps its millisecond.
fn stamp(ms: u64) -> String {
    format!("{:02}:{:02}.{:03}", ms / 60_000, ms / 1000 % 60, ms % 1000)
}

/// Samples per MPEG audio frame, which turns SYLT frame units into milliseconds.
fn samples_per_frame(props: &MpegProperties) -> u32 {
    match (props.version(), props.layer()) {
        (_, Layer::Layer1) => 384,
        (MpegVersion::V1, Layer::Layer3) | (_, Layer::Layer2) => 1152,
        _ => 576,
    }
}
