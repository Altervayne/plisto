/*
 * The reads behind automatic covers: the album a track belongs to, the title an item's cover draws, and
 * the items that could wear one. A member track has no seed of its own; it wears its album's.
 */

// -- Library Imports --
use rusqlite::{params, Connection, OptionalExtension};

/// The album `track_id` is a member of, if any.
pub fn track_album(conn: &Connection, track_id: i64) -> rusqlite::Result<Option<i64>> {
    conn.query_row(
        "SELECT album_id FROM album_tracks WHERE track_id = ?1",
        params![track_id],
        |r| r.get(0),
    )
    .optional()
}

/// An album's title, the outer None when the album does not exist.
pub fn album_auto_title(conn: &Connection, album_id: i64) -> rusqlite::Result<Option<Option<String>>> {
    conn.query_row(
        "SELECT title FROM albums WHERE id = ?1",
        params![album_id],
        |r| r.get(0),
    )
    .optional()
}

/// A track's title as the lists show it: the edit, else the tag, else the file name. None when the
/// track does not exist.
pub fn track_auto_title(conn: &Connection, track_id: i64) -> rusqlite::Result<Option<String>> {
    conn.query_row(
        "SELECT COALESCE(te.title, t.raw_title, t.filename)
         FROM tracks t LEFT JOIN track_edits te ON te.track_id = t.id
         WHERE t.id = ?1",
        params![track_id],
        |r| r.get(0),
    )
    .optional()
}

/// Albums, then tracks outside an album, each as `(id, title)`.
pub type AutoCoverItems = (Vec<(i64, Option<String>)>, Vec<(i64, Option<String>)>);

/// Every album and every track outside an album: the items that could wear an automatic cover.
pub fn auto_cover_items(conn: &Connection) -> rusqlite::Result<AutoCoverItems> {
    let mut albums = conn.prepare("SELECT id, title FROM albums")?;
    let albums = albums
        .query_map([], |r| Ok((r.get(0)?, r.get(1)?)))?
        .collect::<rusqlite::Result<Vec<_>>>()?;
    let mut tracks = conn.prepare(
        "SELECT t.id, COALESCE(te.title, t.raw_title, t.filename)
         FROM tracks t LEFT JOIN track_edits te ON te.track_id = t.id
         WHERE NOT EXISTS (SELECT 1 FROM album_tracks at WHERE at.track_id = t.id)",
    )?;
    let tracks = tracks
        .query_map([], |r| Ok((r.get(0)?, r.get(1)?)))?
        .collect::<rusqlite::Result<Vec<_>>>()?;
    Ok((albums, tracks))
}

/// An item with no bound art that may still find none on disk: an album with no cover of its own, or a
/// present track outside any album.
pub struct CoverlessCandidate {
    pub album_kind: Option<String>,
    pub id: i64,
    pub title: Option<String>,
    /// The track whose art decides it: the track itself, or the album's first member. None for an album
    /// with no members, which has no art.
    pub track: Option<TrackArt>,
}

/// What the index knows of one track's own art.
pub struct TrackArt {
    pub source_path: String,
    pub has_track_cover: bool,
    /// The embedded-art flag; NULL (not read yet) counts as art.
    pub has_embedded: bool,
}

/// Every album with no bound cover, in id order, then every present track outside an album with no
/// track cover, in id order.
pub fn coverless_candidates(conn: &Connection) -> rusqlite::Result<Vec<CoverlessCandidate>> {
    let mut stmt = conn.prepare(
        "SELECT a.id, a.kind, a.title, t.source_path,
                EXISTS (SELECT 1 FROM track_covers tc WHERE tc.track_id = t.id),
                COALESCE(t.has_embedded_cover, 1)
         FROM albums a
         LEFT JOIN tracks t ON t.id = (
             SELECT at.track_id FROM album_tracks at WHERE at.album_id = a.id
             ORDER BY at.track_no LIMIT 1)
         WHERE a.cover_id IS NULL
         ORDER BY a.id",
    )?;
    let mut out = stmt
        .query_map([], |r| {
            let source_path: Option<String> = r.get(3)?;
            Ok(CoverlessCandidate {
                id: r.get(0)?,
                album_kind: Some(r.get(1)?),
                title: r.get(2)?,
                track: match source_path {
                    Some(source_path) => Some(TrackArt {
                        source_path,
                        has_track_cover: r.get(4)?,
                        has_embedded: r.get(5)?,
                    }),
                    None => None,
                },
            })
        })?
        .collect::<rusqlite::Result<Vec<_>>>()?;

    let mut stmt = conn.prepare(
        "SELECT t.id, COALESCE(te.title, t.raw_title, t.filename), t.source_path,
                COALESCE(t.has_embedded_cover, 1)
         FROM tracks t LEFT JOIN track_edits te ON te.track_id = t.id
         WHERE t.missing_at IS NULL
           AND NOT EXISTS (SELECT 1 FROM album_tracks at WHERE at.track_id = t.id)
           AND NOT EXISTS (SELECT 1 FROM track_covers tc WHERE tc.track_id = t.id)
         ORDER BY t.id",
    )?;
    let tracks = stmt.query_map([], |r| {
        Ok(CoverlessCandidate {
            id: r.get(0)?,
            album_kind: None,
            title: r.get(1)?,
            track: Some(TrackArt {
                source_path: r.get(2)?,
                has_track_cover: false,
                has_embedded: r.get(3)?,
            }),
        })
    })?;
    for track in tracks {
        out.push(track?);
    }
    Ok(out)
}

/// Every folder with a bound cover.
pub fn covered_folders(conn: &Connection) -> rusqlite::Result<Vec<String>> {
    let mut stmt = conn.prepare("SELECT folder_path FROM folder_covers")?;
    let rows = stmt.query_map([], |r| r.get(0))?;
    rows.collect()
}

/// A stamp that moves whenever the index changes, through this connection or another.
pub fn index_stamp(conn: &Connection) -> rusqlite::Result<(i64, u64)> {
    let version: i64 = conn.pragma_query_value(None, "data_version", |r| r.get(0))?;
    Ok((version, conn.total_changes()))
}
