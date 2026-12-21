/*
 * The stamp's scope and values from the index: which tracks a tag write covers, the values each
 * file would get, and the file's values as the last scan read them. A filed track (album member or
 * single) gets its full set, resolved by the export's `track_tags` so a stamped file and an exported
 * copy carry the same values. A loose track gets only the fields edited in Plisto; a loose track
 * with no edit is out of scope. Comparing the values with the raw columns answers how many files
 * differ without opening one; the file itself is read only when its diff is planned.
 */

// -- Library Imports --
use std::collections::{HashMap, HashSet};
use std::path::{Path, PathBuf};

use rusqlite::Connection;

// -- Local Imports --
use crate::db;
use crate::dto::{SkipReason, StampField, StampScope};
use crate::export::plan::{Bucket, ContainerKind, CoverPlan, ExportContainer, ExportTrack};
use crate::export::track_tags;
use crate::file_writes::formats::{writable, WriteKind};
use crate::file_writes::stamp::{differing, FileValues, StampValues};
use crate::resolve::{effective_artist, effective_title};
use crate::splice::Format;

/// One file a stamp covers.
#[derive(Debug, Clone, PartialEq)]
pub struct StampTarget {
    pub track_id: i64,
    /// The title the library shows for the track.
    pub title: String,
    pub root_id: i64,
    pub root: PathBuf,
    /// The file, with its real case.
    pub path: PathBuf,
    pub missing: bool,
    pub values: StampValues,
    /// The file's values as the last scan read them.
    pub raw: FileValues,
}

impl StampTarget {
    /// The fields whose value in Plisto differs from the file's last scan.
    pub fn differing(&self) -> Vec<StampField> {
        differing(&self.values, &self.raw)
    }

    /// Why the stamp leaves this file alone before reading it: gone from disk, its folder does not
    /// answer `reachable`, or a format the tag writer does not write.
    pub fn index_skip(&self, reachable: &dyn Fn(&Path) -> bool) -> Option<SkipReason> {
        if self.missing {
            return Some(SkipReason::Missing);
        }
        if !reachable(&self.root) {
            return Some(SkipReason::Offline);
        }
        let tagged = Format::from_source(&self.path).is_some_and(|f| writable(WriteKind::Tags, f));
        (!tagged).then_some(SkipReason::Unsupported)
    }
}

/// The tracks `scope` covers, filed tracks first in album and track order, then loose tracks.
pub fn stamp_targets(conn: &Connection, scope: &StampScope) -> rusqlite::Result<Vec<StampTarget>> {
    let rows = target_rows(conn)?;
    let mut genres = track_genres(conn)?;
    let keep = |row: &Row| match scope {
        StampScope::Albums { album_ids } => row
            .album
            .as_ref()
            .is_some_and(|a| album_ids.contains(&a.id)),
        StampScope::Tracks { track_ids } => track_ids.contains(&row.track_id),
        StampScope::Library => true,
    };
    let mut seen = HashSet::new();
    Ok(rows
        .into_iter()
        .filter(|row| keep(row) && seen.insert(row.track_id))
        .filter_map(|row| {
            let managed = genres.remove(&row.track_id).unwrap_or_default();
            target(row, managed)
        })
        .collect())
}

/// One track's target as the index holds it now, for the run to check each file's values again
/// before it writes. None for a track the stamp does not cover.
pub fn stamp_target(conn: &Connection, track_id: i64) -> rusqlite::Result<Option<StampTarget>> {
    let scope = StampScope::Tracks {
        track_ids: vec![track_id],
    };
    Ok(stamp_targets(conn, &scope)?.into_iter().next())
}

/// How many files in `scope` differ from their last scan, without opening any: missing files and
/// formats the tag writer does not write are not counted.
pub fn differ_count(conn: &Connection, scope: &StampScope) -> rusqlite::Result<usize> {
    Ok(stamp_targets(conn, scope)?
        .iter()
        .filter(|t| t.index_skip(&|_| true).is_none() && !t.differing().is_empty())
        .count())
}

// The album a track is filed into.
struct Filed {
    id: i64,
    kind: String,
    title: Option<String>,
    album_artist: Option<String>,
    year: Option<i64>,
    track_no: Option<i64>,
}

// The edit-layer columns of a track; all None when it has none.
#[derive(Default)]
struct Edits {
    title: Option<String>,
    artist: Option<String>,
    album: Option<String>,
    album_artist: Option<String>,
    year: Option<i64>,
    disc_no: Option<i64>,
}

struct Row {
    track_id: i64,
    title: String,
    root_id: i64,
    root: String,
    path: String,
    missing: bool,
    album: Option<Filed>,
    edits: Edits,
    raw_title: Option<String>,
    raw_artist: Option<String>,
    raw: FileValues,
}

// Every track with its root, album membership, edits and raw columns. A track filed twice comes
// once per membership, the first in album order kept by the caller.
const TARGET_SELECT: &str = "
    SELECT t.id, COALESCE(te.title, t.raw_title, t.filename), t.root_id, r.path,
           COALESCE(t.display_path, t.source_path), t.missing_at IS NOT NULL,
           a.id, a.kind, a.title, a.album_artist, a.year, at.track_no,
           te.title, te.artist, te.album, te.album_artist, te.year, te.disc_no,
           t.raw_title, t.raw_artist, t.raw_album, t.raw_album_artist, t.raw_year,
           t.raw_track_no, t.raw_disc_no, t.raw_genre, t.raw_genres
    FROM tracks t
    JOIN roots r ON r.id = t.root_id
    LEFT JOIN album_tracks at ON at.track_id = t.id
    LEFT JOIN albums a ON a.id = at.album_id
    LEFT JOIN track_edits te ON te.track_id = t.id
    ORDER BY a.id IS NULL, a.id, at.track_no, t.id";

fn target_rows(conn: &Connection) -> rusqlite::Result<Vec<Row>> {
    let mut stmt = conn.prepare(TARGET_SELECT)?;
    let rows = stmt
        .query_map([], |r| {
            let album = match r.get::<_, Option<i64>>(6)? {
                Some(id) => Some(Filed {
                    id,
                    kind: r.get(7)?,
                    title: r.get(8)?,
                    album_artist: r.get(9)?,
                    year: r.get(10)?,
                    track_no: r.get(11)?,
                }),
                None => None,
            };
            let raw_genre: Option<String> = r.get(25)?;
            let raw_genres: Option<String> = r.get(26)?;
            Ok(Row {
                track_id: r.get(0)?,
                title: r.get(1)?,
                root_id: r.get(2)?,
                root: r.get(3)?,
                path: r.get(4)?,
                missing: r.get(5)?,
                album,
                edits: Edits {
                    title: r.get(12)?,
                    artist: r.get(13)?,
                    album: r.get(14)?,
                    album_artist: r.get(15)?,
                    year: r.get(16)?,
                    disc_no: r.get(17)?,
                },
                raw_title: r.get(18)?,
                raw_artist: r.get(19)?,
                raw: FileValues {
                    title: r.get(18)?,
                    artist: r.get(19)?,
                    album: r.get(20)?,
                    album_artist: r.get(21)?,
                    year: r.get(22)?,
                    track: r.get(23)?,
                    disc: r.get(24)?,
                    genres: raw_genre_list(raw_genres.as_deref(), raw_genre),
                },
            })
        })?
        .collect::<rusqlite::Result<Vec<_>>>()?;
    Ok(rows)
}

// The file's genres: every value the scan read, or the first genre alone for a track not read
// since the full list was kept.
fn raw_genre_list(raw_genres: Option<&str>, raw_genre: Option<String>) -> Vec<String> {
    match raw_genres.and_then(|json| serde_json::from_str::<Vec<String>>(json).ok()) {
        Some(list) => list,
        None => raw_genre.into_iter().collect(),
    }
}

fn track_genres(conn: &Connection) -> rusqlite::Result<HashMap<i64, Vec<String>>> {
    let mut genres: HashMap<i64, Vec<String>> = HashMap::new();
    for (track_id, name) in db::load_export_track_genres(conn)? {
        genres.entry(track_id).or_default().push(name);
    }
    Ok(genres)
}

// The target of one row; None for a loose track with no edit.
fn target(row: Row, managed: Vec<String>) -> Option<StampTarget> {
    let e = &row.edits;
    let edited = e.title.is_some()
        || e.artist.is_some()
        || e.album.is_some()
        || e.album_artist.is_some()
        || e.year.is_some()
        || e.disc_no.is_some()
        || !managed.is_empty();
    if row.album.is_none() && !edited {
        return None;
    }
    let values = values_of(&row, managed);
    Some(StampTarget {
        track_id: row.track_id,
        title: row.title,
        root_id: row.root_id,
        root: PathBuf::from(row.root),
        path: PathBuf::from(row.path),
        missing: row.missing,
        values,
        raw: row.raw,
    })
}

// The values through `track_tags`, the export's one resolution of a track's tags. A loose track
// sits in a container with no fields of its own, so only its edits come through.
fn values_of(row: &Row, managed: Vec<String>) -> StampValues {
    let e = &row.edits;
    let (container, title, artist, track_no, disc_no) = match &row.album {
        Some(album) => (
            container(
                album.id,
                match album.kind == db::SINGLE_KIND {
                    true => ContainerKind::Single,
                    false => ContainerKind::Album,
                },
                album.title.clone(),
                album.album_artist.clone(),
                album.year,
            ),
            effective_title(&row.raw_title, &e.title),
            effective_artist(&row.raw_artist, &e.artist),
            album.track_no,
            e.disc_no.or(row.raw.disc),
        ),
        None => (
            container(0, ContainerKind::Unsorted, None, None, None),
            e.title.clone(),
            e.artist.clone(),
            None,
            e.disc_no,
        ),
    };
    let track = ExportTrack {
        track_id: row.track_id,
        source: row.path.clone(),
        ext: String::new(),
        size_bytes: 0,
        mtime: 0,
        title,
        artist,
        album_override: e.album.clone(),
        album_artist_override: e.album_artist.clone(),
        year_override: e.year,
        genres: managed,
        track_no,
        disc_no,
        has_embedded: false,
        keep_own_cover: false,
        own_cover: CoverPlan::None,
        lyrics: None,
        copy_audio: false,
    };
    let tags = track_tags(&container, &track);
    StampValues {
        title: tags.title.map(str::to_string),
        artist: tags.artist.map(str::to_string),
        album: tags.album.map(str::to_string),
        album_artist: tags.album_artist.map(str::to_string),
        year: tags.year,
        track: tags.track_no,
        disc: tags.disc_no,
        genres: tags.genres.to_vec(),
    }
}

fn container(
    album_id: i64,
    kind: ContainerKind,
    title: Option<String>,
    album_artist: Option<String>,
    year: Option<i64>,
) -> ExportContainer {
    ExportContainer {
        album_id,
        kind,
        bucket: Bucket::Root,
        flat: false,
        album_artist,
        title,
        year,
        cover: CoverPlan::None,
        tracks: Vec::new(),
        skipped: Vec::new(),
    }
}
