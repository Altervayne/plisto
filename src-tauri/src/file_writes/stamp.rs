/*
 * The stamp diff: what writing the library's values into a music file's tags would change, per
 * field and per tag unit, with nothing written. The file is read through its format's own walker,
 * the managed entries of each tag are decoded from their stored bytes (fields.rs), and a field is
 * changed only where the file's value, as the scan normalizes it, differs from the library's. The
 * edits are then planned once against the file with the format's tag writer, so a shape the writer
 * refuses is a `layout` skip before any write is offered.
 *
 * A file whose only tags are mirrors (ID3v1 in an MP3, INFO in a WAV) gets a new ID3v2.3 tag seeded
 * with what the mirror holds, since the scan reads the new tag in its place. ID3v1 follows the
 * fields that change. INFO, which Windows Explorer reads, gets every library value it can hold, but
 * only along with a write of changed fields.
 */

// -- Module Declarations --
#[cfg(windows)]
pub mod batch;
mod fields;
pub mod preview;
#[cfg(test)]
pub(crate) mod tests;
#[cfg(windows)]
pub mod undo;
#[cfg(windows)]
pub mod write;

// -- Library Imports --
use std::collections::BTreeSet;
use std::fs::File;
use std::io::{BufReader, Read, Seek, SeekFrom};
use std::path::Path;

// -- Local Imports --
use super::container::flac::{tags as flac_tags, walk_flac, Flac};
use super::container::id3v2::rebuild::Change as FrameChange;
use super::container::id3v2::Tag;
use super::container::mp3::tags::{self as mp3_tags, TagChanges as Mp3Changes};
use super::container::mp3::{walk_mp3, Mp3};
use super::container::mp4::ilst::ItemChange;
use super::container::mp4::{tags as mp4_tags, walk_mp4, Mp4};
use super::container::pace::{Pace, Paused};
use super::container::riff::tags::{
    self as riff_tags, TagChanges as WavChanges, TagsError, WavShape,
};
use super::container::riff::{walk_riff, Wav};
use super::container::vorbis::Change as CommentChange;
use super::container::{Layout, WritePlan};
use super::formats::{writable, WriteKind};
use super::verify::read_back::{Field, ReadBack};
use super::verify::{Walk, WalkError};
use crate::dto::{SkipReason, StampChange, StampField};
use crate::model::RawTags;
use crate::normalize::{clean_text, normalize_track};
use crate::splice::Format;
use fields::{Store, TagKind};

/// The library's values for one file. A None field, or no genres, leaves the file's value alone.
#[derive(Debug, Clone, Default, PartialEq, Eq)]
pub struct StampValues {
    pub title: Option<String>,
    pub artist: Option<String>,
    pub album: Option<String>,
    pub album_artist: Option<String>,
    pub year: Option<i64>,
    pub track: Option<i64>,
    pub disc: Option<i64>,
    pub genres: Vec<String>,
}

/// A file's values as the scan normalizes them: text trimmed, numbers read from their leading
/// digits, and every genre value as stored.
#[derive(Debug, Clone, Default, PartialEq, Eq)]
pub struct FileValues {
    pub title: Option<String>,
    pub artist: Option<String>,
    pub album: Option<String>,
    pub album_artist: Option<String>,
    pub year: Option<i64>,
    pub track: Option<i64>,
    pub disc: Option<i64>,
    pub genres: Vec<String>,
}

impl FileValues {
    /// The values the scan's own normalization gives `raw`.
    pub fn from_raw(raw: &RawTags) -> Self {
        let rec = normalize_track("", 0, 0, 0, raw);
        FileValues {
            title: rec.raw_title,
            artist: rec.raw_artist,
            album: rec.raw_album,
            album_artist: rec.raw_album_artist,
            year: rec.raw_year,
            track: rec.raw_track_no,
            disc: rec.raw_disc_no,
            genres: raw.genres.clone().unwrap_or_default(),
        }
    }
}

/// The fields whose library value differs from the file's, in field order.
pub fn differing(values: &StampValues, file: &FileValues) -> Vec<StampField> {
    let text = |value: &Option<String>, current: &Option<String>| {
        clean_text(value).is_some_and(|t| Some(t) != *current)
    };
    let number = |value: Option<i64>, current: Option<i64>| value.is_some() && value != current;
    let managed = managed_genres(&values.genres);
    [
        (StampField::Title, text(&values.title, &file.title)),
        (StampField::Artist, text(&values.artist, &file.artist)),
        (StampField::Album, text(&values.album, &file.album)),
        (
            StampField::AlbumArtist,
            text(&values.album_artist, &file.album_artist),
        ),
        (StampField::Year, number(values.year, file.year)),
        (StampField::Track, number(values.track, file.track)),
        (StampField::Disc, number(values.disc, file.disc)),
        (
            StampField::Genres,
            !managed.is_empty() && !genres_equal(&file.genres, &managed),
        ),
    ]
    .into_iter()
    .filter_map(|(field, differs)| differs.then_some(field))
    .collect()
}

/// Whether two genre lists hold the same values: trimmed, case kept, order and repeats ignored.
pub fn genres_equal(file: &[String], managed: &[String]) -> bool {
    genre_set(file) == genre_set(managed)
}

fn genre_set(genres: &[String]) -> BTreeSet<&str> {
    genres
        .iter()
        .map(|g| g.trim())
        .filter(|g| !g.is_empty())
        .collect()
}

/// The managed genres to write: trimmed, in their order, each once.
pub fn managed_genres(genres: &[String]) -> Vec<String> {
    let mut seen = BTreeSet::new();
    genres
        .iter()
        .map(|g| g.trim())
        .filter(|g| !g.is_empty() && seen.insert(*g))
        .map(str::to_string)
        .collect()
}

/// The unit edits of one file, in the shape its format's tag writer takes.
#[derive(Debug, Clone, PartialEq, Eq)]
pub enum StampEdits {
    Wav(WavChanges),
    Flac(Vec<CommentChange>),
    Mp3(Mp3Changes),
    M4a(Vec<ItemChange>),
}

/// What a stamp would change in one file.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct FileDiff {
    pub changes: Vec<StampChange>,
    /// The file changes other fields, but its genres stay: an ID3v2.3 tag holds one.
    pub genres_kept: bool,
    pub edits: StampEdits,
}

/// Why a stamp leaves a file alone, as read from the file.
#[derive(Debug, Clone, PartialEq, Eq)]
pub enum FileSkip {
    /// A format the tag writer does not write.
    Unsupported,
    Unchanged,
    /// Only the genres differ, and the file's ID3v2.3 tag cannot hold several.
    V23Genres,
    /// A shape the walker or the tag writer does not write.
    Layout(String),
    Failed(String),
}

impl FileSkip {
    pub fn reason(&self) -> SkipReason {
        match self {
            FileSkip::Unsupported => SkipReason::Unsupported,
            FileSkip::Unchanged => SkipReason::Unchanged,
            FileSkip::V23Genres => SkipReason::V23Genres,
            FileSkip::Layout(_) => SkipReason::Layout,
            FileSkip::Failed(_) => SkipReason::Failed,
        }
    }
}

impl From<WalkError> for FileSkip {
    fn from(e: WalkError) -> Self {
        match e {
            WalkError::Unparsed(detail) => FileSkip::Layout(detail),
            WalkError::Paused(why) => paused(why),
            WalkError::Io(e) => FileSkip::Failed(e.to_string()),
        }
    }
}

impl From<TagsError> for FileSkip {
    fn from(e: TagsError) -> Self {
        match e {
            TagsError::Layout(detail) | TagsError::Change(detail) => FileSkip::Layout(detail),
            TagsError::Paused(why) => paused(why),
            TagsError::Io(e) => FileSkip::Failed(e.to_string()),
        }
    }
}

impl From<std::io::Error> for FileSkip {
    fn from(e: std::io::Error) -> Self {
        FileSkip::Failed(e.to_string())
    }
}

fn paused(why: Paused) -> FileSkip {
    let detail = match why {
        Paused::Yielded => "yielded",
        Paused::Cancelled => "cancelled",
    };
    FileSkip::Failed(detail.to_string())
}

/// Reads the file at `path` and works out what writing `values` into its tags would change.
pub fn diff_file(path: &Path, values: &StampValues, pace: &mut Pace) -> Result<FileDiff, FileSkip> {
    let format = Format::from_source(path)
        .filter(|&f| writable(WriteKind::Tags, f))
        .ok_or(FileSkip::Unsupported)?;
    let mut reader = BufReader::new(File::open(path)?);
    diff_reader(&mut reader, format, values, pace)
}

/// `diff_file` over an open file of a known format.
pub fn diff_reader<R: Read + Seek>(
    reader: &mut R,
    format: Format,
    values: &StampValues,
    pace: &mut Pace,
) -> Result<FileDiff, FileSkip> {
    let len = reader.seek(SeekFrom::End(0))?;
    let diff = match format {
        Format::Wav => diff_wav(reader, len, values, pace)?,
        Format::Flac => diff_flac(reader, len, values, pace)?,
        Format::Mp3 => diff_mp3(reader, len, values, pace)?,
        Format::M4a => diff_m4a(reader, len, values, pace)?,
        Format::Opus => return Err(FileSkip::Unsupported),
    };
    // The writer plans the edits once here, so a change it refuses is known before the run.
    plan_edits(reader, &diff.edits, pace)?;
    Ok(diff)
}

/// A tag write planned against the file it was read from, with the walker that reads its temp.
pub struct PlannedTags {
    pub layout: Layout,
    pub plan: WritePlan,
    pub walker: &'static dyn Walk,
    /// The source's shape, for a WAV.
    pub wav: Option<WavShape>,
}

/// Plans `edits` against the file `reader` holds with its format's tag writer. Nothing is written.
pub fn plan_edits<R: Read + Seek>(
    reader: &mut R,
    edits: &StampEdits,
    pace: &mut Pace,
) -> Result<PlannedTags, TagsError> {
    let mut wav = None;
    let (layout, plan, walker): (_, _, &'static dyn Walk) = match edits {
        StampEdits::Wav(c) => {
            let t = riff_tags::plan_tags(reader, c, pace)?;
            wav = Some(t.shape);
            (t.layout, t.plan, &Wav)
        }
        StampEdits::Flac(c) => {
            let t = flac_tags::plan_tags(reader, c, pace)?;
            (t.layout, t.plan, &Flac)
        }
        StampEdits::Mp3(c) => {
            let t = mp3_tags::plan_tags(reader, c, pace)?;
            (t.layout, t.plan, &Mp3)
        }
        StampEdits::M4a(c) => {
            let t = mp4_tags::plan_tags(reader, c, pace)?;
            (t.layout, t.plan, &Mp4)
        }
    };
    Ok(PlannedTags {
        layout,
        plan,
        walker,
        wav,
    })
}

/// What the scan must read from a stamped file: `before` for every field the stamp leaves alone,
/// and the library's value for each field in `changes`.
pub fn read_back(before: RawTags, changes: &[StampChange], values: &StampValues) -> ReadBack {
    let mut intended = before.clone();
    let mut named = Vec::new();
    let number = |n: Option<i64>| n.map(|n| n.to_string());
    for change in changes {
        let field = match change.field {
            StampField::Title => {
                intended.title = values.title.clone();
                Field::Title
            }
            StampField::Artist => {
                intended.artist = values.artist.clone();
                Field::Artist
            }
            StampField::Album => {
                intended.album = values.album.clone();
                Field::Album
            }
            StampField::AlbumArtist => {
                intended.album_artist = values.album_artist.clone();
                Field::AlbumArtist
            }
            StampField::Year => {
                intended.year = number(values.year);
                Field::Year
            }
            StampField::Track => {
                intended.track_no = number(values.track);
                Field::TrackNo
            }
            StampField::Disc => {
                intended.disc_no = number(values.disc);
                Field::DiscNo
            }
            StampField::Genres => {
                let genres = managed_genres(&values.genres);
                intended.genre = genres.first().cloned();
                intended.genres = Some(genres);
                Field::Genres
            }
        };
        named.push(field);
    }
    ReadBack {
        before,
        named,
        intended,
    }
}

// The fields a tag read as `file` changes. A `v23` tag keeps its genres when the library has
// several, since ID3v2.3 holds one. Refuses a file with nothing to change.
fn fields_of(
    file: &FileValues,
    v23: bool,
    values: &StampValues,
) -> Result<(Vec<StampField>, bool), FileSkip> {
    let mut fields = differing(values, file);
    if fields.is_empty() {
        return Err(FileSkip::Unchanged);
    }
    let several = managed_genres(&values.genres).len() > 1;
    let kept = v23 && several && fields.contains(&StampField::Genres);
    if kept {
        fields.retain(|&f| f != StampField::Genres);
        if fields.is_empty() {
            return Err(FileSkip::V23Genres);
        }
    }
    Ok((fields, kept))
}

// The frame changes for an ID3v2 tag: the edits of `tag` when the file has one, else a new v2.3
// tag seeded from the mirror the scan reads now.
fn id3_changes<R: Read + Seek>(
    reader: &mut R,
    tag: Option<&Tag>,
    mirror: &Store,
    values: &StampValues,
) -> Result<(Vec<StampChange>, bool, Vec<FrameChange>), FileSkip> {
    match tag {
        Some(tag) => {
            let (store, frames) = fields::id3_store(reader, tag)?;
            let v23 = store.kind == TagKind::Id3v23;
            let (fields, kept) = fields_of(&store.scan_values(), v23, values)?;
            let ops = fields::ops(&store, &fields, values, true);
            let changes = fields::shown(&store, &fields, values);
            let edits = fields::id3_edits(tag, &frames, &ops).map_err(FileSkip::Layout)?;
            Ok((changes, kept, edits))
        }
        None => {
            let (fields, kept) = fields_of(&mirror.scan_values(), true, values)?;
            let changes = fields::shown(mirror, &fields, values);
            let fresh = Store::empty(TagKind::Id3v23);
            let mut ops = fields::seed(mirror, &fields);
            ops.extend(fields::ops(&fresh, &fields, values, true));
            let edits = fields::id3_edits(&Tag::fresh(0), &[], &ops).map_err(FileSkip::Layout)?;
            Ok((changes, kept, edits))
        }
    }
}

fn diff_wav<R: Read + Seek>(
    reader: &mut R,
    len: u64,
    values: &StampValues,
    pace: &mut Pace,
) -> Result<FileDiff, FileSkip> {
    let riff = walk_riff(reader, len, pace)?;
    let (info, subs) = match riff.info() {
        Some(list) => fields::info_store(reader, list)?,
        None => (Store::empty(TagKind::Info), Vec::new()),
    };
    let tag = riff.id3().map(|found| &found.tag);
    let (changes, genres_kept, id3) = id3_changes(reader, tag, &info, values)?;
    Ok(FileDiff {
        changes,
        genres_kept,
        edits: StampEdits::Wav(WavChanges {
            info: fields::info_fill(&info, &subs, values),
            id3,
            restore: None,
        }),
    })
}

fn diff_mp3<R: Read + Seek>(
    reader: &mut R,
    len: u64,
    values: &StampValues,
    pace: &mut Pace,
) -> Result<FileDiff, FileSkip> {
    let mp3 = walk_mp3(reader, len, pace)?;
    if mp3.tag.is_none() && mp3.ape.is_some() {
        return Err(FileSkip::Layout("an ape tag and no id3v2 tag".to_string()));
    }
    let (v1, v1_bytes) = match &mp3.v1 {
        Some(unit) => {
            let bytes = read_range(reader, unit.range.start, unit.range.end)?;
            (fields::v1_store(&bytes), true)
        }
        None => (Store::empty(TagKind::V1), false),
    };
    let (changes, genres_kept, id3) = id3_changes(reader, mp3.tag.as_ref(), &v1, values)?;
    let fields: Vec<StampField> = changes.iter().map(|c| c.field).collect();
    let v1_changes = match v1_bytes {
        true => fields::v1_edits(&v1, &fields::ops(&v1, &fields, values, false)),
        false => Vec::new(),
    };
    Ok(FileDiff {
        changes,
        genres_kept,
        edits: StampEdits::Mp3(Mp3Changes {
            id3,
            v1: v1_changes,
            v1_raw: None,
        }),
    })
}

fn diff_flac<R: Read + Seek>(
    reader: &mut R,
    len: u64,
    values: &StampValues,
    pace: &mut Pace,
) -> Result<FileDiff, FileSkip> {
    let flac = walk_flac(reader, len, pace)?;
    let (store, entries) = match flac.comment() {
        Some(comment) => fields::vorbis_store(reader, comment)?,
        None => (Store::empty(TagKind::Vorbis), Vec::new()),
    };
    let (fields, genres_kept) = fields_of(&store.scan_values(), false, values)?;
    let ops = fields::ops(&store, &fields, values, true);
    Ok(FileDiff {
        changes: fields::shown(&store, &fields, values),
        genres_kept,
        edits: StampEdits::Flac(fields::vorbis_edits(&store, &entries, &ops)),
    })
}

fn diff_m4a<R: Read + Seek>(
    reader: &mut R,
    len: u64,
    values: &StampValues,
    pace: &mut Pace,
) -> Result<FileDiff, FileSkip> {
    let mp4 = walk_mp4(reader, len, pace)?;
    let (store, items) = match mp4.tag_path()[2] {
        Some(ilst) => fields::ilst_store(reader, ilst)?,
        None => (Store::empty(TagKind::Ilst), Vec::new()),
    };
    let (fields, genres_kept) = fields_of(&store.scan_values(), false, values)?;
    let ops = fields::ops(&store, &fields, values, true);
    Ok(FileDiff {
        changes: fields::shown(&store, &fields, values),
        genres_kept,
        edits: StampEdits::M4a(fields::ilst_edits(&items, &ops).map_err(FileSkip::Layout)?),
    })
}

/// The bytes of `start..end`, which a walk has bounded by the file length.
fn read_range<R: Read + Seek>(reader: &mut R, start: u64, end: u64) -> std::io::Result<Vec<u8>> {
    let mut bytes = vec![0u8; end.saturating_sub(start) as usize];
    reader.seek(SeekFrom::Start(start))?;
    reader.read_exact(&mut bytes)?;
    Ok(bytes)
}
