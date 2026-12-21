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

use rusqlite::{params, Connection, OptionalExtension};
use serde::{Deserialize, Serialize};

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

/// The edits a stamp cleared from a track, by field: each held the value the file now has.
#[derive(Debug, Clone, Default, PartialEq, Eq, Serialize, Deserialize)]
pub struct ClearedEdits {
    #[serde(skip_serializing_if = "Option::is_none")]
    pub title: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub artist: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub album: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub album_artist: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub year: Option<i64>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub disc_no: Option<i64>,
}

impl ClearedEdits {
    fn is_empty(&self) -> bool {
        *self == ClearedEdits::default()
    }
}

/// Clears the edits of `track_id` that equal the values the scan now reads from its file, once a
/// stamp wrote them there, and returns what it cleared. Nothing is cleared when the track would then
/// differ from its file, as an album member's album edit that only matches the file by chance does.
pub fn clear_stamped_edits(
    conn: &Connection,
    track_id: i64,
) -> rusqlite::Result<Option<ClearedEdits>> {
    let read = conn
        .query_row(
            "SELECT te.title, te.artist, te.album, te.album_artist, te.year, te.disc_no,
                    t.raw_title, t.raw_artist, t.raw_album, t.raw_album_artist, t.raw_year,
                    t.raw_disc_no
             FROM track_edits te JOIN tracks t ON t.id = te.track_id
             WHERE te.track_id = ?1",
            [track_id],
            |r| {
                let text = |edit: usize, raw: usize| -> rusqlite::Result<Option<String>> {
                    let (edit, raw): (Option<String>, Option<String>) = (r.get(edit)?, r.get(raw)?);
                    Ok(edit.filter(|e| raw.as_ref() == Some(e)))
                };
                let number = |edit: usize, raw: usize| -> rusqlite::Result<Option<i64>> {
                    let (edit, raw): (Option<i64>, Option<i64>) = (r.get(edit)?, r.get(raw)?);
                    Ok(edit.filter(|e| raw == Some(*e)))
                };
                Ok(ClearedEdits {
                    title: text(0, 6)?,
                    artist: text(1, 7)?,
                    album: text(2, 8)?,
                    album_artist: text(3, 9)?,
                    year: number(4, 10)?,
                    disc_no: number(5, 11)?,
                })
            },
        )
        .optional()?;
    let Some(cleared) = read.filter(|c| !c.is_empty()) else {
        return Ok(None);
    };
    conn.execute_batch("SAVEPOINT stamp_clear")?;
    conn.execute(
        "UPDATE track_edits SET
             title = CASE WHEN ?2 THEN NULL ELSE title END,
             artist = CASE WHEN ?3 THEN NULL ELSE artist END,
             album = CASE WHEN ?4 THEN NULL ELSE album END,
             album_artist = CASE WHEN ?5 THEN NULL ELSE album_artist END,
             year = CASE WHEN ?6 THEN NULL ELSE year END,
             disc_no = CASE WHEN ?7 THEN NULL ELSE disc_no END,
             updated_at = strftime('%s', 'now')
         WHERE track_id = ?1",
        params![
            track_id,
            cleared.title.is_some(),
            cleared.artist.is_some(),
            cleared.album.is_some(),
            cleared.album_artist.is_some(),
            cleared.year.is_some(),
            cleared.disc_no.is_some(),
        ],
    )?;
    conn.execute(
        "DELETE FROM track_edits WHERE track_id = ?1 AND title IS NULL AND artist IS NULL
             AND album IS NULL AND album_artist IS NULL AND year IS NULL AND disc_no IS NULL",
        [track_id],
    )?;
    // A loose track left with no edit is out of scope: it shows what its file holds.
    let differs = stamp_target(conn, track_id)?.is_some_and(|t| !t.differing().is_empty());
    if differs {
        conn.execute_batch("ROLLBACK TO stamp_clear; RELEASE stamp_clear")?;
        return Ok(None);
    }
    conn.execute_batch("RELEASE stamp_clear")?;
    Ok(Some(cleared))
}

/// Puts back the edits a stamp of `track_id` cleared, once its undo was read back: each only where
/// no newer edit of the field exists and the file no longer holds the cleared value. Returns whether
/// any came back.
pub fn reapply_cleared_edits(
    conn: &Connection,
    track_id: i64,
    cleared: &ClearedEdits,
) -> rusqlite::Result<bool> {
    let Some(raw) = conn
        .query_row(
            "SELECT raw_title, raw_artist, raw_album, raw_album_artist, raw_year, raw_disc_no
             FROM tracks WHERE id = ?1",
            [track_id],
            |r| {
                Ok(ClearedEdits {
                    title: r.get(0)?,
                    artist: r.get(1)?,
                    album: r.get(2)?,
                    album_artist: r.get(3)?,
                    year: r.get(4)?,
                    disc_no: r.get(5)?,
                })
            },
        )
        .optional()?
    else {
        return Ok(false);
    };
    fn back<T: PartialEq + Clone>(cleared: &Option<T>, raw: &Option<T>) -> Option<T> {
        cleared.clone().filter(|value| raw.as_ref() != Some(value))
    }
    let edits = ClearedEdits {
        title: back(&cleared.title, &raw.title),
        artist: back(&cleared.artist, &raw.artist),
        album: back(&cleared.album, &raw.album),
        album_artist: back(&cleared.album_artist, &raw.album_artist),
        year: back(&cleared.year, &raw.year),
        disc_no: back(&cleared.disc_no, &raw.disc_no),
    };
    if edits.is_empty() {
        return Ok(false);
    }
    conn.execute(
        "INSERT INTO track_edits (track_id, updated_at) VALUES (?1, strftime('%s', 'now'))
         ON CONFLICT(track_id) DO NOTHING",
        [track_id],
    )?;
    conn.execute(
        "UPDATE track_edits SET
             title = COALESCE(title, ?2),
             artist = COALESCE(artist, ?3),
             album = COALESCE(album, ?4),
             album_artist = COALESCE(album_artist, ?5),
             year = COALESCE(year, ?6),
             disc_no = COALESCE(disc_no, ?7),
             updated_at = strftime('%s', 'now')
         WHERE track_id = ?1",
        params![
            track_id,
            edits.title,
            edits.artist,
            edits.album,
            edits.album_artist,
            edits.year,
            edits.disc_no,
        ],
    )?;
    Ok(true)
}
