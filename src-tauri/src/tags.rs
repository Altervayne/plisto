/*
 * The metadata writer, shared by every producer of an output file. It takes a resolved set of tag
 * values and writes them onto a file in place, embedding a front cover where the format allows and
 * clearing any managed field the caller left empty so a stale value never survives. Export retags
 * each copy through it; the splicer tags each cut segment. `copy_tags` is the inverse the cropper
 * needs: carry a source file's whole primary tag onto a freshly cut file that has none.
 */

// -- Library Imports --
use std::fs::File;
use std::path::Path;

use lofty::config::{ParseOptions, WriteOptions};
use lofty::file::{AudioFile, FileType, TaggedFile};
use lofty::id3::v2::Frame;
use lofty::iff::aiff::AiffFile;
use lofty::iff::wav::WavFile;
use lofty::mp4::{AtomIdent, Ilst, Mp4File};
use lofty::mpeg::MpegFile;
use lofty::picture::{MimeType, Picture, PictureType};
use lofty::prelude::{Accessor, ItemKey, TagExt, TaggedFileExt};
use lofty::probe::Probe;
use lofty::tag::{ItemValue, Tag, TagItem, TagType};

/// How a file's art embedding landed. `Embedded` wrote the cover; `Unsupported` skipped it because
/// the format cannot carry embedded art; `NoArt` had no cover to embed.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum EmbedResult {
    Embedded,
    Unsupported,
    NoArt,
}

/// A failure reading or writing tags on a file. The file is left as it was on a write failure; the
/// source is never touched by `copy_tags`.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum TagError {
    Read,
    Write,
}

impl std::fmt::Display for TagError {
    fn fmt(&self, f: &mut std::fmt::Formatter<'_>) -> std::fmt::Result {
        let msg = match self {
            TagError::Read => "could not read the file's tags",
            TagError::Write => "could not write the file's tags",
        };
        f.write_str(msg)
    }
}

impl std::error::Error for TagError {}

/// The resolved tag values to write into one output file. Borrowed so nothing is cloned per file.
/// Album, album_artist and year are resolved by the caller; `genres` is the whole managed list,
/// written as a multi-value tag.
pub struct TrackTags<'a> {
    pub title: Option<&'a str>,
    pub artist: Option<&'a str>,
    pub album: Option<&'a str>,
    pub album_artist: Option<&'a str>,
    pub year: Option<i64>,
    pub genres: &'a [String],
    pub track_no: Option<i64>,
    pub disc_no: Option<i64>,
}

/// Writes `tags` onto the file at `path` in place, embedding `cover` when the format supports it.
/// Starts from the file's own primary tag (preserving fields not managed here), or a fresh native tag
/// when it has none, and writes the same ItemKeys the scan reads. Returns how the embed landed.
pub fn tag_file(
    path: &Path,
    tags: &TrackTags<'_>,
    cover: Option<&[u8]>,
) -> Result<EmbedResult, TagError> {
    let (mut tag, file_type, tag_type) = match open_tags(path)? {
        OpenedTags::Mp4(mut ilst) => {
            // lofty carries `covr` and unmapped atoms beside the generic tag and merges them back on
            // save, where the old art would win over a new picture. A new cover clears them first.
            if cover.is_some() {
                ilst.remove_pictures();
            }
            (Tag::from(ilst), FileType::Mp4, TagType::Mp4Ilst)
        }
        OpenedTags::Other(tagged) => {
            let tag_type = tagged.primary_tag_type();
            let tag = tagged
                .primary_tag()
                .cloned()
                .unwrap_or_else(|| Tag::new(tag_type));
            (tag, tagged.file_type(), tag_type)
        }
    };

    write_accessor(&mut tag, tags);
    write_genres(&mut tag, tags.genres);
    set_text(
        &mut tag,
        ItemKey::AlbumArtist,
        tags.album_artist.map(str::to_string),
    );
    set_text(
        &mut tag,
        ItemKey::TrackNumber,
        tags.track_no.map(|n| n.to_string()),
    );
    set_text(
        &mut tag,
        ItemKey::DiscNumber,
        tags.disc_no.map(|n| n.to_string()),
    );
    write_year(&mut tag, tags.year);

    let embed = embed_cover(&mut tag, file_type, tag_type, cover);

    save_with_comment_repair(&mut tag, path)?;
    Ok(embed)
}

/// Saves the tag, repairing the file's comments if the first write is refused. A source can carry a
/// comment frame lofty reads but cannot re-encode - a duplicate COMM, or an invalid language code such
/// as the null-byte language some taggers leave behind - which fails the whole write. On a refusal the
/// comments are rebuilt deduped and re-inserted, so lofty re-encodes them under a valid default language
/// and keeps their text, then the write is retried; if even that is refused the comments are dropped so
/// one bad frame never blocks the write. A clean file writes on the first pass and is never touched.
fn save_with_comment_repair(tag: &mut Tag, path: &Path) -> Result<(), TagError> {
    if tag.save_to_path(path, WriteOptions::default()).is_ok() {
        return Ok(());
    }
    dedupe_comments(tag);
    if tag.save_to_path(path, WriteOptions::default()).is_ok() {
        return Ok(());
    }
    tag.remove_key(ItemKey::Comment);
    tag.save_to_path(path, WriteOptions::default())
        .map_err(|_| TagError::Write)
}

/// Rebuilds the tag's comments as a deduped set of plain text items, so lofty re-encodes them under a
/// valid default language rather than preserving a malformed one, and never emits two frames that collide.
fn dedupe_comments(tag: &mut Tag) {
    let mut seen = std::collections::HashSet::new();
    let unique: Vec<String> = tag
        .get_strings(ItemKey::Comment)
        .map(str::to_string)
        .filter(|c| seen.insert(c.clone()))
        .collect();
    if unique.is_empty() {
        return;
    }
    tag.remove_key(ItemKey::Comment);
    for c in unique {
        tag.push(TagItem::new(ItemKey::Comment, ItemValue::Text(c)));
    }
}

/// A file opened for tag work. MP4-family files keep their native `Ilst`, because lofty's generic
/// `Tag` conversion drops the `covr` atom and every other atom it has no key for; every other format
/// goes through the generic tag.
enum OpenedTags {
    Mp4(Ilst),
    Other(TaggedFile),
}

/// Opens `path` once and returns its tags in the form that loses nothing. An MP4 with no `ilst` yet
/// yields an empty one.
fn open_tags(path: &Path) -> Result<OpenedTags, TagError> {
    let probe = Probe::open(path).map_err(|_| TagError::Read)?;
    if probe.file_type() != Some(FileType::Mp4) {
        return Ok(OpenedTags::Other(probe.read().map_err(|_| TagError::Read)?));
    }
    let mut reader = probe.into_inner();
    let file =
        Mp4File::read_from(&mut reader, ParseOptions::default()).map_err(|_| TagError::Read)?;
    Ok(OpenedTags::Mp4(file.ilst().cloned().unwrap_or_default()))
}

/// Carries the source file's primary tag onto `dest`, so a freshly cut file keeps the metadata the
/// cut itself drops. An MP4 source carries its whole `ilst`, cover included. A source with no tag is
/// a no-op. The source is only read.
pub fn copy_tags(source: &Path, dest: &Path) -> Result<(), TagError> {
    match open_tags(source)? {
        OpenedTags::Mp4(ilst) => {
            if !ilst.is_empty() {
                ilst.save_to_path(dest, WriteOptions::default())
                    .map_err(|_| TagError::Write)?;
            }
        }
        OpenedTags::Other(tagged) => {
            if let Some(tag) = tagged.primary_tag() {
                tag.save_to_path(dest, WriteOptions::default())
                    .map_err(|_| TagError::Write)?;
            }
        }
    }
    Ok(())
}

/// Overlays the splitter's per-track fields onto `output`, which `copy_tags` has already carried the
/// source's whole tag onto. Title is set or, when None (an untitled piece), removed so it does not
/// keep the source's whole-file title; artist is set only when Some, leaving the source's own when
/// None; the track number always lands, each piece being a distinct track. Everything else the source
/// carried (album, album_artist, year, genre, cover, disc) rides through untouched. A file with no tag
/// yet (a WAV source that carried none) gets a fresh native tag holding just these fields. An MP4
/// output is edited as its native `ilst`, so the cover and any other unmapped atom survive. The
/// source's lyrics are dropped: a piece is a fragment, and the whole song's lines do not fit it.
pub fn retag_split_segment(
    output: &Path,
    title: Option<&str>,
    artist: Option<&str>,
    track_no: i64,
) -> Result<(), TagError> {
    match open_tags(output)? {
        OpenedTags::Mp4(mut ilst) => {
            overlay_title_artist(&mut ilst, title, artist);
            drop(ilst.remove(&AtomIdent::Fourcc(*b"\xa9lyr")));
            // `trkn` holds 16-bit numbers; `set_track` keeps an existing total, as the generic path does.
            if let Ok(n) = u16::try_from(track_no) {
                ilst.set_track(u32::from(n));
            }
            ilst.save_to_path(output, WriteOptions::default())
                .map_err(|_| TagError::Write)
        }
        OpenedTags::Other(tagged) => {
            let tag_type = tagged.primary_tag_type();
            let mut tag = tagged
                .primary_tag()
                .cloned()
                .unwrap_or_else(|| Tag::new(tag_type));
            overlay_title_artist(&mut tag, title, artist);
            tag.remove_key(ItemKey::Lyrics);
            tag.remove_key(ItemKey::UnsyncLyrics);
            set_text(&mut tag, ItemKey::TrackNumber, Some(track_no.to_string()));
            tag.save_to_path(output, WriteOptions::default())
                .map_err(|_| TagError::Write)?;
            drop_synced_lyrics(output, tagged.file_type())
        }
    }
}

/// Removes the SYLT frames of an ID3v2 tag. The generic tag cannot see them, so its save leaves them in
/// place. Other formats have none.
fn drop_synced_lyrics(path: &Path, file_type: FileType) -> Result<(), TagError> {
    let is_sylt = |f: &Frame<'_>| matches!(f, Frame::Binary(b) if b.id().as_str() == "SYLT");
    let mut file = File::open(path).map_err(|_| TagError::Read)?;
    let options = ParseOptions::default();
    match file_type {
        FileType::Mpeg => {
            let mut mpeg = MpegFile::read_from(&mut file, options).map_err(|_| TagError::Read)?;
            if let Some(tag) = mpeg.id3v2_mut() {
                tag.retain(|f| !is_sylt(f));
            }
            mpeg.save_to_path(path, WriteOptions::default())
        }
        FileType::Wav => {
            let mut wav = WavFile::read_from(&mut file, options).map_err(|_| TagError::Read)?;
            if let Some(tag) = wav.id3v2_mut() {
                tag.retain(|f| !is_sylt(f));
            }
            wav.save_to_path(path, WriteOptions::default())
        }
        FileType::Aiff => {
            let mut aiff = AiffFile::read_from(&mut file, options).map_err(|_| TagError::Read)?;
            if let Some(tag) = aiff.id3v2_mut() {
                tag.retain(|f| !is_sylt(f));
            }
            aiff.save_to_path(path, WriteOptions::default())
        }
        _ => return Ok(()),
    }
    .map_err(|_| TagError::Write)
}

/// Sets the title (removed when None) and, when Some, the artist, through the `Accessor` that both
/// `Tag` and `Ilst` implement.
fn overlay_title_artist<T: Accessor>(tag: &mut T, title: Option<&str>, artist: Option<&str>) {
    match title {
        Some(v) => tag.set_title(v.to_string()),
        None => tag.remove_title(),
    }
    if let Some(v) = artist {
        tag.set_artist(v.to_string());
    }
}

/// Writes the three accessor fields (title, artist, album), clearing any the caller resolved to None
/// so a stale value never survives. Genre is multi-valued and written through `write_genres`.
fn write_accessor(tag: &mut Tag, tags: &TrackTags<'_>) {
    match tags.title {
        Some(v) => tag.set_title(v.to_string()),
        None => tag.remove_title(),
    }
    match tags.artist {
        Some(v) => tag.set_artist(v.to_string()),
        None => tag.remove_artist(),
    }
    match tags.album {
        Some(v) => tag.set_album(v.to_string()),
        None => tag.remove_album(),
    }
}

/// Writes the track's genres as multiple values, clearing any existing genre first so a re-tag never
/// stacks a value onto a stale one. lofty maps `ItemKey::Genre` to each format's native multi-value
/// slot, so pushing each in order lands a real multi-genre tag. An empty slice clears genre entirely.
fn write_genres(tag: &mut Tag, genres: &[String]) {
    tag.remove_key(ItemKey::Genre);
    for genre in genres {
        tag.push(TagItem::new(ItemKey::Genre, ItemValue::Text(genre.clone())));
    }
}

/// Sets or clears one text item by key. A None clears it, so a tag never carries a value the caller
/// does not have.
fn set_text(tag: &mut Tag, key: ItemKey, value: Option<String>) {
    match value {
        Some(v) => {
            tag.insert_text(key, v);
        }
        None => tag.remove_key(key),
    }
}

/// Writes the year as `ItemKey::RecordingDate`, which every writable format maps (TDRC, the MP4 day
/// atom, DATE); `ItemKey::Year` has no ID3v2 or MP4 slot and is dropped on save. A leftover `Year`
/// item is removed so a Vorbis file never carries both YEAR and DATE, and a None year clears both.
/// A full date already in the file that starts with the same year is kept as it is.
fn write_year(tag: &mut Tag, year: Option<i64>) {
    tag.remove_key(ItemKey::Year);
    let year = year.map(|n| n.to_string());
    if let (Some(y), Some(date)) = (&year, tag.get_string(ItemKey::RecordingDate)) {
        let rest = date.strip_prefix(y.as_str());
        if rest.is_some_and(|r| !r.starts_with(|c: char| c.is_ascii_digit())) {
            return;
        }
    }
    set_text(tag, ItemKey::RecordingDate, year);
}

/// Embeds the cover as the front picture when the format supports it, replacing any existing front
/// cover so a re-tag does not stack art. Formats that cannot carry embedded art (WAV) skip the embed
/// and rely on a folder sidecar.
fn embed_cover(
    tag: &mut Tag,
    file_type: FileType,
    tag_type: TagType,
    cover: Option<&[u8]>,
) -> EmbedResult {
    let Some(bytes) = cover else {
        return EmbedResult::NoArt;
    };
    if !embed_supported(file_type, tag_type) {
        return EmbedResult::Unsupported;
    }
    tag.remove_picture_type(PictureType::CoverFront);
    let picture = Picture::unchecked(bytes.to_vec())
        .pic_type(PictureType::CoverFront)
        .mime_type(MimeType::Jpeg)
        .build();
    tag.push_picture(picture);
    EmbedResult::Embedded
}

/// Whether a format can carry an embedded front cover. ID3v2, Vorbis Comments, MP4 and APE embed
/// fine; WAV (whose native tag would be ID3v2) is treated as embed-unsupported so its art comes from
/// a sidecar.
fn embed_supported(file_type: FileType, tag_type: TagType) -> bool {
    !matches!(file_type, FileType::Wav)
        && matches!(
            tag_type,
            TagType::Id3v2 | TagType::VorbisComments | TagType::Mp4Ilst | TagType::Ape
        )
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::fs;
    use std::path::PathBuf;
    use std::sync::atomic::{AtomicU32, Ordering};

    struct TempDir {
        path: PathBuf,
    }

    impl TempDir {
        fn new() -> Self {
            static COUNTER: AtomicU32 = AtomicU32::new(0);
            let n = COUNTER.fetch_add(1, Ordering::Relaxed);
            let nanos = std::time::SystemTime::now()
                .duration_since(std::time::UNIX_EPOCH)
                .unwrap()
                .as_nanos();
            let path = std::env::temp_dir()
                .join(format!("plisto_tags_{}_{n}_{nanos}", std::process::id()));
            fs::create_dir_all(&path).unwrap();
            Self { path }
        }
    }

    impl Drop for TempDir {
        fn drop(&mut self) {
            let _ = fs::remove_dir_all(&self.path);
        }
    }

    // A minimal valid FLAC: the stream marker and a lone STREAMINFO block, enough for lofty to open
    // and rewrite. No audio frames are needed to parse.
    pub(super) fn minimal_flac() -> Vec<u8> {
        let mut v = Vec::new();
        v.extend_from_slice(b"fLaC");
        v.push(0x80);
        v.extend_from_slice(&[0x00, 0x00, 0x22]);
        v.extend_from_slice(&[0u8; 34]);
        v
    }

    #[test]
    fn tag_file_writes_and_reads_back() {
        let dir = TempDir::new();
        let path = dir.path.join("a.flac");
        fs::write(&path, minimal_flac()).unwrap();

        let genres = vec!["Ambient".to_string()];
        let tags = TrackTags {
            title: Some("A Title"),
            artist: Some("An Artist"),
            album: Some("An Album"),
            album_artist: Some("The AA"),
            year: Some(2021),
            genres: &genres,
            track_no: Some(3),
            disc_no: Some(1),
        };
        let embed = tag_file(&path, &tags, None).unwrap();
        assert_eq!(embed, EmbedResult::NoArt, "no cover was passed");

        let reopened = lofty::read_from_path(&path).unwrap();
        let tag = reopened.primary_tag().unwrap();
        assert_eq!(tag.title().as_deref(), Some("A Title"));
        assert_eq!(tag.artist().as_deref(), Some("An Artist"));
        assert_eq!(tag.get_string(ItemKey::AlbumArtist), Some("The AA"));
        assert_eq!(tag.get_string(ItemKey::TrackNumber), Some("3"));
    }

    #[test]
    fn copy_tags_carries_the_primary_tag_onto_a_bare_file() {
        let dir = TempDir::new();
        let source = dir.path.join("src.flac");
        let dest = dir.path.join("dst.flac");
        fs::write(&source, minimal_flac()).unwrap();
        fs::write(&dest, minimal_flac()).unwrap();

        // Tag the source, leave the dest bare, then copy across.
        let tags = TrackTags {
            title: Some("Carried Title"),
            artist: Some("Carried Artist"),
            album: None,
            album_artist: None,
            year: None,
            genres: &[],
            track_no: None,
            disc_no: None,
        };
        tag_file(&source, &tags, None).unwrap();
        copy_tags(&source, &dest).unwrap();

        let reopened = lofty::read_from_path(&dest).unwrap();
        let tag = reopened.primary_tag().unwrap();
        assert_eq!(tag.title().as_deref(), Some("Carried Title"));
        assert_eq!(tag.artist().as_deref(), Some("Carried Artist"));
    }

    // The cropper path: copy_tags must carry the source's whole tag, art included, onto the cut so a
    // trimmed file keeps every field.
    #[test]
    fn copy_tags_carries_every_field_and_the_cover() {
        let dir = TempDir::new();
        let source = dir.path.join("src.flac");
        let dest = dir.path.join("dst.flac");
        fs::write(&source, minimal_flac()).unwrap();
        fs::write(&dest, minimal_flac()).unwrap();

        let genres = vec!["Jazz".to_string()];
        let tags = TrackTags {
            title: Some("Whole Title"),
            artist: Some("Whole Artist"),
            album: Some("Whole Album"),
            album_artist: Some("Whole AA"),
            year: Some(1998),
            genres: &genres,
            track_no: Some(7),
            disc_no: Some(2),
        };
        let cover = vec![0xFFu8; 64];
        assert_eq!(tag_file(&source, &tags, Some(&cover)).unwrap(), EmbedResult::Embedded);
        copy_tags(&source, &dest).unwrap();

        let reopened = lofty::read_from_path(&dest).unwrap();
        let tag = reopened.primary_tag().unwrap();
        assert_eq!(tag.title().as_deref(), Some("Whole Title"));
        assert_eq!(tag.artist().as_deref(), Some("Whole Artist"));
        assert_eq!(tag.album().as_deref(), Some("Whole Album"));
        assert_eq!(tag.get_string(ItemKey::AlbumArtist), Some("Whole AA"));
        assert_eq!(tag.get_string(ItemKey::RecordingDate), Some("1998"));
        assert_eq!(tag.get_string(ItemKey::Genre), Some("Jazz"));
        assert_eq!(tag.get_string(ItemKey::TrackNumber), Some("7"));
        assert_eq!(tag.get_string(ItemKey::DiscNumber), Some("2"));
        assert_eq!(tag.pictures().len(), 1, "the cover rides along");
    }

    // The splitter path: after copy_tags, retag overlays the per-track title and number, sets artist
    // only when given, and leaves every inherited field (album, album_artist, year, genre) in place.
    #[test]
    fn retag_split_segment_overlays_over_the_inherited_tag() {
        let dir = TempDir::new();
        let source = dir.path.join("src.flac");
        let dest = dir.path.join("dst.flac");
        fs::write(&source, minimal_flac()).unwrap();
        fs::write(&dest, minimal_flac()).unwrap();

        let genres = vec!["Jazz".to_string()];
        let tags = TrackTags {
            title: Some("Source Title"),
            artist: Some("Source Artist"),
            album: Some("Source Album"),
            album_artist: Some("Source AA"),
            year: Some(1998),
            genres: &genres,
            track_no: Some(1),
            disc_no: Some(2),
        };
        tag_file(&source, &tags, None).unwrap();
        copy_tags(&source, &dest).unwrap();
        retag_split_segment(&dest, Some("Piece Title"), None, 5).unwrap();

        let reopened = lofty::read_from_path(&dest).unwrap();
        let tag = reopened.primary_tag().unwrap();
        assert_eq!(tag.title().as_deref(), Some("Piece Title"), "title overlaid");
        assert_eq!(tag.get_string(ItemKey::TrackNumber), Some("5"), "number overlaid");
        assert_eq!(
            tag.artist().as_deref(),
            Some("Source Artist"),
            "a None artist keeps the source's own"
        );
        assert_eq!(tag.album().as_deref(), Some("Source Album"));
        assert_eq!(tag.get_string(ItemKey::AlbumArtist), Some("Source AA"));
        assert_eq!(tag.get_string(ItemKey::RecordingDate), Some("1998"));
        assert_eq!(tag.get_string(ItemKey::Genre), Some("Jazz"));
    }

    // A None title on the splitter path clears the inherited whole-file title rather than keeping it,
    // while a Some artist replaces the source's.
    #[test]
    fn retag_split_segment_clears_the_title_on_none() {
        let dir = TempDir::new();
        let source = dir.path.join("src.flac");
        let dest = dir.path.join("dst.flac");
        fs::write(&source, minimal_flac()).unwrap();
        fs::write(&dest, minimal_flac()).unwrap();

        let tags = TrackTags {
            title: Some("Source Title"),
            artist: Some("Source Artist"),
            album: None,
            album_artist: None,
            year: None,
            genres: &[],
            track_no: None,
            disc_no: None,
        };
        tag_file(&source, &tags, None).unwrap();
        copy_tags(&source, &dest).unwrap();
        retag_split_segment(&dest, None, Some("New Artist"), 2).unwrap();

        let reopened = lofty::read_from_path(&dest).unwrap();
        let tag = reopened.primary_tag().unwrap();
        assert_eq!(tag.title(), None, "an untitled piece drops the source title");
        assert_eq!(tag.artist().as_deref(), Some("New Artist"), "a Some artist replaces it");
        assert_eq!(tag.get_string(ItemKey::TrackNumber), Some("2"));
    }
}

#[cfg(test)]
mod mp4_tests {
    use super::*;
    use crate::covers::read_with_art;
    use crate::covers::test_support::{minimal_mp4, png_bytes, png_picture};
    use lofty::mp4::{Atom, AtomData, AtomIdent};
    use std::fs;
    use std::path::PathBuf;
    use std::sync::atomic::{AtomicU32, Ordering};

    struct TempDir {
        path: PathBuf,
    }

    impl TempDir {
        fn new() -> Self {
            static COUNTER: AtomicU32 = AtomicU32::new(0);
            let n = COUNTER.fetch_add(1, Ordering::Relaxed);
            let nanos = std::time::SystemTime::now()
                .duration_since(std::time::UNIX_EPOCH)
                .unwrap()
                .as_nanos();
            let path = std::env::temp_dir()
                .join(format!("plisto_tags_mp4_{}_{n}_{nanos}", std::process::id()));
            fs::create_dir_all(&path).unwrap();
            Self { path }
        }
    }

    impl Drop for TempDir {
        fn drop(&mut self) {
            let _ = fs::remove_dir_all(&self.path);
        }
    }

    fn freeform() -> AtomIdent<'static> {
        AtomIdent::Freeform {
            mean: "com.apple.iTunes".into(),
            name: "MOOD".into(),
        }
    }

    // A source m4a with a cover, mapped fields, a track 1/12 pair and one atom with no generic key.
    fn write_source(path: &Path, png: &[u8]) {
        fs::write(path, minimal_mp4()).unwrap();
        let mut ilst = Ilst::new();
        ilst.insert_picture(png_picture(png.to_vec()));
        ilst.set_title("Whole Title".to_string());
        ilst.set_artist("Whole Artist".to_string());
        ilst.set_album("Whole Album".to_string());
        ilst.set_track(1);
        ilst.set_track_total(12);
        ilst.insert(Atom::new(freeform(), AtomData::UTF8("calm".to_string())));
        ilst.save_to_path(path, WriteOptions::default()).unwrap();
    }

    fn bare_dest(dir: &TempDir) -> PathBuf {
        let dest = dir.path.join("dst.m4a");
        fs::write(&dest, minimal_mp4()).unwrap();
        dest
    }

    fn read_ilst(path: &Path) -> Ilst {
        match open_tags(path).unwrap() {
            OpenedTags::Mp4(ilst) => ilst,
            OpenedTags::Other(_) => panic!("expected an MP4"),
        }
    }

    #[test]
    fn copy_tags_carries_the_mp4_cover_and_every_atom() {
        let dir = TempDir::new();
        let source = dir.path.join("src.m4a");
        let png = png_bytes(8, 8);
        write_source(&source, &png);
        let dest = bare_dest(&dir);

        copy_tags(&source, &dest).unwrap();

        let art = read_with_art(&dest).unwrap();
        assert_eq!(art.pictures().len(), 1, "the cover rides along");
        assert_eq!(art.cover().unwrap().data(), png.as_slice());
        let ilst = read_ilst(&dest);
        assert_eq!(ilst.title().as_deref(), Some("Whole Title"));
        assert_eq!(ilst.album().as_deref(), Some("Whole Album"));
        assert!(ilst.get(&freeform()).is_some(), "an unmapped atom rides along");
    }

    #[test]
    fn retag_split_segment_keeps_the_mp4_cover_and_overlays_the_fields() {
        let dir = TempDir::new();
        let source = dir.path.join("src.m4a");
        let png = png_bytes(8, 8);
        write_source(&source, &png);
        let dest = bare_dest(&dir);
        copy_tags(&source, &dest).unwrap();

        retag_split_segment(&dest, Some("Piece Title"), Some("Piece Artist"), 5).unwrap();

        let art = read_with_art(&dest).unwrap();
        assert_eq!(art.cover().unwrap().data(), png.as_slice(), "the cover survives");
        let ilst = read_ilst(&dest);
        assert_eq!(ilst.title().as_deref(), Some("Piece Title"));
        assert_eq!(ilst.artist().as_deref(), Some("Piece Artist"));
        assert_eq!(ilst.track(), Some(5));
        assert_eq!(ilst.track_total(), Some(12), "the track total is kept");
        assert_eq!(ilst.album().as_deref(), Some("Whole Album"));
        assert!(ilst.get(&freeform()).is_some(), "an unmapped atom survives");
    }

    #[test]
    fn retag_split_segment_on_mp4_drops_the_lyrics_atom_and_the_copy_keeps_it() {
        let dir = TempDir::new();
        let source = dir.path.join("src.m4a");
        write_source(&source, &png_bytes(8, 8));
        let mut ilst = read_ilst(&source);
        ilst.insert(Atom::new(
            AtomIdent::Fourcc(*b"\xa9lyr"),
            AtomData::UTF8("[00:01.00]one".to_string()),
        ));
        ilst.save_to_path(&source, WriteOptions::default()).unwrap();
        let dest = bare_dest(&dir);
        copy_tags(&source, &dest).unwrap();
        assert!(read_ilst(&dest)
            .get(&AtomIdent::Fourcc(*b"\xa9lyr"))
            .is_some());

        retag_split_segment(&dest, Some("Piece"), None, 2).unwrap();

        let ilst = read_ilst(&dest);
        assert!(ilst.get(&AtomIdent::Fourcc(*b"\xa9lyr")).is_none());
        assert_eq!(ilst.album().as_deref(), Some("Whole Album"));
    }

    #[test]
    fn retag_split_segment_on_mp4_removes_the_title_on_none() {
        let dir = TempDir::new();
        let source = dir.path.join("src.m4a");
        write_source(&source, &png_bytes(8, 8));
        let dest = bare_dest(&dir);
        copy_tags(&source, &dest).unwrap();

        retag_split_segment(&dest, None, None, 2).unwrap();

        let ilst = read_ilst(&dest);
        assert_eq!(ilst.title(), None, "an untitled piece drops the source title");
        assert_eq!(
            ilst.artist().as_deref(),
            Some("Whole Artist"),
            "a None artist keeps the source's own"
        );
        assert_eq!(ilst.track(), Some(2));
        assert_eq!(read_with_art(&dest).unwrap().pictures().len(), 1);
    }

    fn export_tags() -> TrackTags<'static> {
        TrackTags {
            title: Some("Export Title"),
            artist: Some("Export Artist"),
            album: Some("Export Album"),
            album_artist: None,
            year: Some(2020),
            genres: &[],
            track_no: Some(4),
            disc_no: None,
        }
    }

    #[test]
    fn tag_file_keeps_the_mp4_cover_when_no_cover_is_given() {
        let dir = TempDir::new();
        let path = dir.path.join("a.m4a");
        let png = png_bytes(8, 8);
        write_source(&path, &png);

        let result = tag_file(&path, &export_tags(), None).unwrap();

        assert_eq!(result, EmbedResult::NoArt);
        let art = read_with_art(&path).unwrap();
        assert_eq!(art.pictures().len(), 1, "the embedded cover survives");
        assert_eq!(art.cover().unwrap().data(), png.as_slice());
        let ilst = read_ilst(&path);
        assert_eq!(ilst.title().as_deref(), Some("Export Title"));
        assert_eq!(ilst.artist().as_deref(), Some("Export Artist"));
        assert_eq!(ilst.album().as_deref(), Some("Export Album"));
        assert_eq!(ilst.track(), Some(4));
    }

    #[test]
    fn tag_file_replaces_the_mp4_cover_with_the_given_one() {
        let dir = TempDir::new();
        let path = dir.path.join("a.m4a");
        write_source(&path, &png_bytes(8, 8));
        let new_cover = png_bytes(16, 16);

        let result = tag_file(&path, &export_tags(), Some(&new_cover)).unwrap();

        assert_eq!(result, EmbedResult::Embedded);
        let art = read_with_art(&path).unwrap();
        assert_eq!(art.pictures().len(), 1, "the old cover does not stack");
        assert_eq!(art.cover().unwrap().data(), new_cover.as_slice());
        assert_eq!(read_ilst(&path).title().as_deref(), Some("Export Title"));
    }

    #[test]
    fn retag_split_segment_seeds_a_bare_mp4() {
        let dir = TempDir::new();
        let dest = bare_dest(&dir);

        retag_split_segment(&dest, Some("Only Title"), None, 3).unwrap();

        let ilst = read_ilst(&dest);
        assert_eq!(ilst.title().as_deref(), Some("Only Title"));
        assert_eq!(ilst.track(), Some(3));
    }
}

#[cfg(test)]
mod year_tests;

#[cfg(test)]
mod comment_repair_tests {
    use super::*;

    #[test]
    fn dedupe_comments_collapses_duplicates_and_keeps_the_unique() {
        let mut tag = Tag::new(TagType::Id3v2);
        tag.push(TagItem::new(ItemKey::Comment, ItemValue::Text("same".into())));
        tag.push(TagItem::new(ItemKey::Comment, ItemValue::Text("same".into())));
        tag.push(TagItem::new(ItemKey::Comment, ItemValue::Text("other".into())));

        dedupe_comments(&mut tag);

        let got: Vec<String> = tag.get_strings(ItemKey::Comment).map(str::to_string).collect();
        assert_eq!(got, vec!["same".to_string(), "other".to_string()]);
    }

    #[test]
    fn dedupe_comments_leaves_a_commentless_tag_untouched() {
        let mut tag = Tag::new(TagType::Id3v2);
        tag.set_title("Keep me".to_string());
        dedupe_comments(&mut tag);
        assert_eq!(tag.title().as_deref(), Some("Keep me"));
        assert_eq!(tag.get_strings(ItemKey::Comment).count(), 0);
    }
}

#[cfg(test)]
mod split_lyrics_tests {
    use super::*;
    use super::tests::minimal_flac;
    use crate::lyrics::probe_p2::{minimal_mp3, raw_sylt, raw_uslt, synchsafe};
    use lofty::id3::v2::Id3v2Tag;
    use std::fs;
    use std::path::PathBuf;

    struct Dir(PathBuf);

    impl Dir {
        fn new(name: &str) -> Self {
            let dir = std::env::temp_dir()
                .join(format!("plisto_tags_lyrics_{}_{name}", std::process::id()));
            let _ = fs::remove_dir_all(&dir);
            fs::create_dir_all(&dir).unwrap();
            Dir(dir)
        }
    }

    impl Drop for Dir {
        fn drop(&mut self) {
            let _ = fs::remove_dir_all(&self.0);
        }
    }

    fn mp3_with_lyrics() -> Vec<u8> {
        let body = [
            raw_uslt(4, b"eng", "", "line one\nline two"),
            raw_sylt(4, 2, "", &[(1000, "one"), (2500, "two")]),
        ]
        .concat();
        let mut file = b"ID3".to_vec();
        file.extend_from_slice(&[4, 0, 0]);
        file.extend_from_slice(&synchsafe(body.len()));
        file.extend(body);
        file.extend(minimal_mp3());
        file
    }

    fn id3(path: &Path) -> Id3v2Tag {
        let mut file = fs::File::open(path).unwrap();
        let mpeg = MpegFile::read_from(&mut file, ParseOptions::default()).unwrap();
        mpeg.id3v2().cloned().unwrap()
    }

    fn sylt_count(tag: &Id3v2Tag) -> usize {
        tag.iter()
            .filter(|f| matches!(f, Frame::Binary(b) if b.id().as_str() == "SYLT"))
            .count()
    }

    #[test]
    fn a_split_piece_drops_the_id3v2_lyrics_and_keeps_the_rest() {
        let dir = Dir::new("mp3");
        let source = dir.0.join("src.mp3");
        let piece = dir.0.join("piece.mp3");
        fs::write(&source, mp3_with_lyrics()).unwrap();
        fs::write(&piece, minimal_mp3()).unwrap();
        let mut tag = id3(&source);
        tag.set_title("Whole Song".to_string());
        tag.set_album("Whole Album".to_string());
        tag.save_to_path(&source, WriteOptions::default()).unwrap();

        copy_tags(&source, &piece).unwrap();
        assert_eq!(
            id3(&piece).unsync_text().count(),
            1,
            "the copy carries the USLT"
        );

        retag_split_segment(&piece, Some("Piece"), None, 2).unwrap();

        let kept = id3(&piece);
        assert_eq!(kept.unsync_text().count(), 0);
        assert_eq!(sylt_count(&kept), 0);
        assert_eq!(kept.title().as_deref(), Some("Piece"));
        assert_eq!(kept.album().as_deref(), Some("Whole Album"));
    }

    #[test]
    fn a_split_piece_drops_the_generic_lyrics_items_and_the_cropper_copy_keeps_them() {
        let dir = Dir::new("flac");
        let source = dir.0.join("src.flac");
        let piece = dir.0.join("piece.flac");
        fs::write(&source, minimal_flac()).unwrap();
        fs::write(&piece, minimal_flac()).unwrap();
        let mut tag = Tag::new(TagType::VorbisComments);
        tag.insert_text(ItemKey::Lyrics, "[00:01.00]one".to_string());
        tag.insert_text(ItemKey::UnsyncLyrics, "one".to_string());
        tag.set_album("Whole Album".to_string());
        tag.save_to_path(&source, WriteOptions::default()).unwrap();

        copy_tags(&source, &piece).unwrap();
        let cropped = lofty::read_from_path(&piece).unwrap();
        let tag = cropped.primary_tag().unwrap();
        assert!(tag.get_string(ItemKey::Lyrics).is_some());
        assert!(tag.get_string(ItemKey::UnsyncLyrics).is_some());

        retag_split_segment(&piece, Some("Piece"), None, 2).unwrap();

        let split = lofty::read_from_path(&piece).unwrap();
        let tag = split.primary_tag().unwrap();
        assert!(tag.get_string(ItemKey::Lyrics).is_none());
        assert!(tag.get_string(ItemKey::UnsyncLyrics).is_none());
        assert_eq!(tag.album().as_deref(), Some("Whole Album"));
    }
}
