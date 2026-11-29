/*
 * Reading embedded album art out of an audio file. `read_with_art` is the one place a file is
 * opened for art: the scan decides `has_embedded_cover` from it and the command-time reader
 * pulls the picture bytes from it, so both always agree. MP4-family files read their pictures
 * from the Ilst `covr` atom, which lofty's generic tag conversion drops; every other format
 * reads them from its primary tag. Rating fields are captured natively for the formats whose generic
 * conversion rescales or drops them. Read-only: the audio file is only opened, never written.
 */

// -- Library Imports --
use std::io::{Read, Seek};
use std::path::Path;

use lofty::aac::AacFile;
use lofty::config::ParseOptions;
use lofty::error::FileParseError;
use lofty::file::{FileType, TaggedFile};
use lofty::flac::FlacFile;
use lofty::id3::v2::{Frame, Id3v2Tag};
use lofty::iff::aiff::AiffFile;
use lofty::iff::wav::WavFile;
use lofty::mp4::{AtomData, AtomIdent, Ilst, Mp4File};
use lofty::mpeg::MpegFile;
use lofty::ogg::tag::VorbisComments;
use lofty::ogg::{OpusFile, VorbisFile};
use lofty::picture::{Picture, PictureType};
use lofty::prelude::{AudioFile, TaggedFileExt};
use lofty::probe::Probe;

// -- Lyrics Imports --
use crate::lyrics::model::LyricsKind;
use crate::lyrics::source::{best_kind, id3_tag_sources, mpeg_sources, tags_sources, Found};

/// A parsed audio file plus the embedded pictures it carries.
pub struct ArtFile {
    tagged: TaggedFile,
    // Set for MP4-family files only; None means read the pictures from the primary tag.
    mp4_pictures: Option<Vec<Picture>>,
    // The lyrics sources of an MP3, WAV or AIFF file's ID3v2 tag, read before the generic conversion
    // drops its SYLT frames. None for other files and for one with no ID3v2 tag.
    id3_lyrics: Option<Vec<Found>>,
    // None for a format read through the generic tag alone.
    ratings: Option<RatingFields>,
}

/// The rating fields a file stores, as written, in file order.
#[derive(Debug, Clone, Default, PartialEq)]
pub struct RatingFields {
    /// ID3v2 POPM frames as (owner email, rating byte).
    pub popm: Vec<(String, u8)>,
    /// Text fields as (key, value): Vorbis comments whose key names a rating, an ID3v2
    /// `TXXX:FMPS_Rating`, a RIFF `IRTD` entry, an MP4 `rate` atom.
    pub text: Vec<(String, String)>,
}

impl ArtFile {
    /// The parsed file, for its tags and properties.
    pub fn tagged(&self) -> &TaggedFile {
        &self.tagged
    }

    /// The lyrics kind of the file's ID3v2 tag, None when it has none.
    pub fn id3_lyrics(&self) -> Option<LyricsKind> {
        self.id3_lyrics.as_deref().map(best_kind)
    }

    /// Every embedded lyrics source, in file order: the ID3v2 tag's when there is one, else the
    /// generic tags'.
    pub fn lyrics_sources(&self) -> Vec<Found> {
        match &self.id3_lyrics {
            Some(found) => found.clone(),
            None => tags_sources(&self.tagged),
        }
    }

    /// The rating fields read natively, None when the format's generic tag is the only source.
    pub fn ratings(&self) -> Option<&RatingFields> {
        self.ratings.as_ref()
    }

    /// Every embedded picture, in file order.
    pub fn pictures(&self) -> &[Picture] {
        match &self.mp4_pictures {
            Some(pictures) => pictures,
            None => self
                .tagged
                .primary_tag()
                .or_else(|| self.tagged.first_tag())
                .map_or(&[], |tag| tag.pictures()),
        }
    }

    /// The cover picture: a CoverFront frame when present, else the first picture.
    pub fn cover(&self) -> Option<&Picture> {
        let pictures = self.pictures();
        pictures
            .iter()
            .find(|p| p.pic_type() == PictureType::CoverFront)
            .or_else(|| pictures.first())
    }
}

/// Opens `path` once, returning the parsed file and its pictures. The format comes from the
/// extension, as in `lofty::read_from_path`.
pub fn read_with_art(path: &Path) -> Result<ArtFile, FileParseError> {
    read_art_from(Probe::open(path)?)
}

/// `read_with_art` over any reader, with the format the probe names. The formats whose generic
/// conversion loses something are read through their own file types first.
pub fn read_art_from<R: Read + Seek>(probe: Probe<R>) -> Result<ArtFile, FileParseError> {
    let plain = |tagged: TaggedFile, id3_lyrics: Option<Vec<Found>>, ratings| ArtFile {
        tagged,
        mp4_pictures: None,
        id3_lyrics,
        ratings,
    };
    let options = ParseOptions::default();
    let file_type = probe.file_type();
    match file_type {
        Some(FileType::Mpeg) => {
            let file = MpegFile::read_from(&mut probe.into_inner(), options)?;
            let lyrics = mpeg_sources(&file);
            // An MP3 without an ID3v2 tag falls back to the generic tag (APE).
            let ratings = file.id3v2().map(|tag| id3_ratings(Some(tag)));
            Ok(plain(file.into(), lyrics, ratings))
        }
        Some(FileType::Aac) => {
            let file = AacFile::read_from(&mut probe.into_inner(), options)?;
            let ratings = file.id3v2().map(|tag| id3_ratings(Some(tag)));
            Ok(plain(file.into(), None, ratings))
        }
        Some(FileType::Wav) => {
            let file = WavFile::read_from(&mut probe.into_inner(), options)?;
            let lyrics = id3_tag_sources(file.id3v2());
            let irtd = file.riff_info().and_then(|info| info.get("IRTD"));
            let mut ratings = id3_ratings(file.id3v2());
            ratings
                .text
                .extend(irtd.map(|v| ("IRTD".to_string(), v.to_string())));
            Ok(plain(file.into(), lyrics, Some(ratings)))
        }
        Some(FileType::Aiff) => {
            let file = AiffFile::read_from(&mut probe.into_inner(), options)?;
            let lyrics = id3_tag_sources(file.id3v2());
            let ratings = id3_ratings(file.id3v2());
            Ok(plain(file.into(), lyrics, Some(ratings)))
        }
        Some(FileType::Mp4) => {
            let file = Mp4File::read_from(&mut probe.into_inner(), options)?;
            let pictures = file
                .ilst()
                .and_then(|ilst| ilst.pictures())
                .map(|pictures| pictures.cloned().collect())
                .unwrap_or_default();
            let ratings = RatingFields {
                popm: Vec::new(),
                text: file.ilst().map(mp4_rate).unwrap_or_default(),
            };
            Ok(ArtFile {
                tagged: file.into(),
                mp4_pictures: Some(pictures),
                id3_lyrics: None,
                ratings: Some(ratings),
            })
        }
        Some(FileType::Flac) => {
            let file = FlacFile::read_from(&mut probe.into_inner(), options)?;
            let ratings = vorbis_ratings(file.vorbis_comments());
            Ok(plain(file.into(), None, Some(ratings)))
        }
        Some(FileType::Vorbis) => {
            let file = VorbisFile::read_from(&mut probe.into_inner(), options)?;
            let ratings = vorbis_ratings(Some(file.vorbis_comments()));
            Ok(plain(file.into(), None, Some(ratings)))
        }
        Some(FileType::Opus) => {
            let file = OpusFile::read_from(&mut probe.into_inner(), options)?;
            let ratings = vorbis_ratings(Some(file.vorbis_comments()));
            Ok(plain(file.into(), None, Some(ratings)))
        }
        _ => Ok(plain(probe.read()?, None, None)),
    }
}

/// The rating frames of an ID3v2 tag: POPM as (owner email, rating byte), before the generic conversion
/// turns a byte of 0 into one star, and a `TXXX:FMPS_Rating` as an `FMPS_RATING` text field.
fn id3_ratings(tag: Option<&Id3v2Tag>) -> RatingFields {
    let mut fields = RatingFields::default();
    for frame in tag.into_iter().flat_map(|tag| tag.iter()) {
        match frame {
            Frame::Popularimeter(p) => fields.popm.push((p.email.to_string(), p.rating)),
            Frame::UserText(t) if t.description.eq_ignore_ascii_case("FMPS_Rating") => fields
                .text
                .push(("FMPS_RATING".to_string(), t.content.to_string())),
            _ => {}
        }
    }
    fields
}

/// The Vorbis comments whose key names a rating; the generic conversion drops `FMPS_RATING` and
/// rescales `RATING:<email>`.
fn vorbis_ratings(comments: Option<&VorbisComments>) -> RatingFields {
    let text = comments
        .into_iter()
        .flat_map(|c| c.items())
        .filter(|(key, _)| key.to_ascii_uppercase().contains("RATING"))
        .map(|(key, value)| (key.to_string(), value.to_string()))
        .collect();
    RatingFields {
        popm: Vec::new(),
        text,
    }
}

/// The `rate` atom's values as text; an integer form is absent from the generic tag.
fn mp4_rate(ilst: &Ilst) -> Vec<(String, String)> {
    let Some(atom) = ilst.get(&AtomIdent::Fourcc(*b"rate")) else {
        return Vec::new();
    };
    atom.data()
        .filter_map(|data| match data {
            AtomData::UTF8(text) | AtomData::UTF16(text) => Some(text.clone()),
            AtomData::SignedInteger(n) => Some(n.to_string()),
            AtomData::UnsignedInteger(n) => Some(n.to_string()),
            _ => None,
        })
        .map(|value| ("rate".to_string(), value))
        .collect()
}

/// Returns the raw bytes of the file's cover picture, or None when lofty cannot open it or it
/// carries no picture.
pub fn read_embedded_cover_bytes(path: &Path) -> Option<Vec<u8>> {
    let art = read_with_art(path).ok()?;
    Some(art.cover()?.data().to_vec())
}

/// Fixtures for tests that need an MP4 file carrying a `covr` atom.
#[cfg(test)]
pub(crate) mod test_support {
    use std::io::Cursor;
    use std::path::Path;

    use image::{DynamicImage, ImageFormat, Rgb, RgbImage};
    use lofty::config::WriteOptions;
    use lofty::mp4::Ilst;
    use lofty::picture::{MimeType, Picture, PictureType};
    use lofty::prelude::TagExt;

    // One MP4 atom: big-endian size, fourcc, payload.
    fn atom(fourcc: &[u8; 4], payload: &[u8]) -> Vec<u8> {
        let mut out = ((payload.len() + 8) as u32).to_be_bytes().to_vec();
        out.extend_from_slice(fourcc);
        out.extend_from_slice(payload);
        out
    }

    /// The smallest MP4 lofty opens: an `ftyp` and a `moov` holding one audio `trak` with just an
    /// `mdhd` and a `soun` `hdlr`, which is what the property reader requires.
    pub fn minimal_mp4() -> Vec<u8> {
        let mut ftyp = b"M4A \0\0\0\0".to_vec();
        ftyp.extend_from_slice(b"M4A mp42isom");

        let mut mdhd = vec![0u8; 24];
        mdhd[12..16].copy_from_slice(&1000u32.to_be_bytes());
        let mut hdlr = vec![0u8; 8];
        hdlr.extend_from_slice(b"soun");
        hdlr.extend_from_slice(&[0u8; 13]);

        let mut mdia = atom(b"mdhd", &mdhd);
        mdia.extend(atom(b"hdlr", &hdlr));
        let trak = atom(b"trak", &atom(b"mdia", &mdia));

        let mut file = atom(b"ftyp", &ftyp);
        file.extend(atom(b"moov", &trak));
        file
    }

    /// A solid-colour PNG of the given size, in memory.
    pub fn png_bytes(width: u32, height: u32) -> Vec<u8> {
        let img = RgbImage::from_pixel(width, height, Rgb([120, 30, 200]));
        let mut buf = Cursor::new(Vec::new());
        DynamicImage::ImageRgb8(img)
            .write_to(&mut buf, ImageFormat::Png)
            .unwrap();
        buf.into_inner()
    }

    /// Writes a minimal MP4 at `path` with the given pictures in its `covr` atom, in order.
    pub fn write_mp4_with_pictures(path: &Path, pictures: Vec<Picture>) {
        std::fs::write(path, minimal_mp4()).unwrap();
        let mut ilst = Ilst::new();
        for picture in pictures {
            ilst.insert_picture(picture);
        }
        ilst.save_to_path(path, WriteOptions::default()).unwrap();
    }

    /// A PNG picture; the MP4 `covr` atom has no picture type, so this reads back as `Other`.
    pub fn png_picture(bytes: Vec<u8>) -> Picture {
        Picture::unchecked(bytes)
            .pic_type(PictureType::Other)
            .mime_type(MimeType::Png)
            .build()
    }
}

#[cfg(test)]
mod tests {
    use super::test_support::*;
    use super::*;
    use crate::covers::thumbnail::thumbnail;
    use lofty::tag::{Tag, TagType};
    use std::fs;
    use std::path::PathBuf;
    use std::sync::atomic::{AtomicU32, Ordering};

    // A unique throwaway file under the system temp dir, removed on drop.
    struct TempFile {
        path: PathBuf,
    }

    impl TempFile {
        fn new(ext: &str) -> Self {
            static COUNTER: AtomicU32 = AtomicU32::new(0);
            let n = COUNTER.fetch_add(1, Ordering::Relaxed);
            let nanos = std::time::SystemTime::now()
                .duration_since(std::time::UNIX_EPOCH)
                .unwrap()
                .as_nanos();
            let path = std::env::temp_dir().join(format!(
                "plisto_embedded_{}_{n}_{nanos}.{ext}",
                std::process::id()
            ));
            Self { path }
        }
    }

    impl Drop for TempFile {
        fn drop(&mut self) {
            let _ = fs::remove_file(&self.path);
        }
    }

    #[test]
    fn unreadable_file_yields_none() {
        // An empty file lofty cannot open carries no picture bytes.
        let file = TempFile::new("mp3");
        fs::write(&file.path, b"").unwrap();
        assert!(read_embedded_cover_bytes(&file.path).is_none());
    }

    #[test]
    fn mp4_cover_round_trips_through_the_helper() {
        let file = TempFile::new("m4a");
        let png = png_bytes(8, 8);
        write_mp4_with_pictures(&file.path, vec![png_picture(png.clone())]);

        let art = read_with_art(&file.path).unwrap();
        assert_eq!(art.pictures().len(), 1);
        assert_eq!(art.cover().unwrap().data(), png.as_slice());
        assert_eq!(read_embedded_cover_bytes(&file.path), Some(png));
    }

    #[test]
    fn mp4_without_a_cover_has_no_picture() {
        let file = TempFile::new("m4a");
        write_mp4_with_pictures(&file.path, Vec::new());
        let art = read_with_art(&file.path).unwrap();
        assert!(art.pictures().is_empty());
        assert!(art.cover().is_none());
    }

    #[test]
    fn the_generic_tag_conversion_drops_the_mp4_cover() {
        let png = png_bytes(8, 8);
        let mut ilst = lofty::mp4::Ilst::new();
        ilst.insert_picture(png_picture(png));
        assert_eq!(ilst.pictures().unwrap().count(), 1, "the Ilst holds the cover");

        let tag: Tag = ilst.into();
        assert_eq!(tag.tag_type(), TagType::Mp4Ilst);
        assert!(tag.pictures().is_empty(), "the generic Tag drops covr");
    }

    // Run against a real file: PLISTO_M4A_SAMPLE=<path> cargo test m4a_sample -- --ignored
    #[test]
    #[ignore]
    fn m4a_sample_art_is_found_and_decodes() {
        let path = std::env::var("PLISTO_M4A_SAMPLE").expect("set PLISTO_M4A_SAMPLE");
        let art = read_with_art(Path::new(&path)).expect("the sample opens");
        assert!(!art.pictures().is_empty(), "no embedded picture found");

        let bytes = read_embedded_cover_bytes(Path::new(&path)).expect("cover bytes");
        let thumb = thumbnail(&bytes, 64).expect("the cover decodes");
        assert!(!thumb.is_empty());
    }
}
