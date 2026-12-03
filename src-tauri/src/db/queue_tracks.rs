/*
 * Resolves track ids into player queue rows: path, track gain, and for a track filed in an album of
 * kind `album`, its album gain and rank in album order. Two reads: the rows, then once every member
 * of the albums present, walked in album order. A single or an unfiled track has no album gain, so
 * an album tag on it is ignored.
 */

// -- Library Imports --
use std::collections::HashMap;

use rusqlite::{params_from_iter, Connection};

// -- Local Imports --
use crate::audio::{album_gain_db, track_gain_db, AlbumMember, AlbumSlot, GainInputs};

/// One resolved queue row. `album_gain_db` is None when the row has no filed album or the album is
/// not fully measured.
#[derive(Clone, Debug, PartialEq)]
pub struct QueueRow {
    pub id: i64,
    pub path: String,
    pub gain_db: f32,
    pub album_gain_db: Option<f32>,
    pub album: Option<AlbumSlot>,
}

// A measured loudness counts only while its stamp equals the file's current size and mtime.
const STAMPED: &str = "t.loudness_size IS t.size_bytes AND t.loudness_mtime IS t.mtime";

// The members of one album in album order, and the album gain they derive.
struct Album {
    rank: HashMap<i64, u32>,
    members: Vec<AlbumMember>,
    derived: Option<f32>,
}

/// Resolves `track_ids` for the player queue. Only present ids come back, in no fixed order.
pub fn load_queue_tracks(conn: &Connection, track_ids: &[i64]) -> rusqlite::Result<Vec<QueueRow>> {
    if track_ids.is_empty() {
        return Ok(Vec::new());
    }
    let placeholders = vec!["?"; track_ids.len()].join(", ");
    let sql = format!(
        "SELECT t.id, COALESCE(t.display_path, t.source_path), lower(t.ext), t.rg_track_gain,
                t.rg_track_peak, CASE WHEN {STAMPED} THEN t.loudness_lufs END,
                CASE WHEN {STAMPED} THEN t.loudness_peak END,
                CASE WHEN a.kind = 'album' THEN a.id END, t.rg_album_gain, t.rg_album_peak
         FROM tracks t
         LEFT JOIN album_tracks at ON at.track_id = t.id
         LEFT JOIN albums a ON a.id = at.album_id
         WHERE t.id IN ({placeholders})"
    );
    let mut stmt = conn.prepare(&sql)?;
    let rows = stmt
        .query_map(params_from_iter(track_ids.iter()), |r| {
            let row = (r.get::<_, i64>(0)?, r.get::<_, String>(1)?, inputs(r, 2)?);
            let album = (r.get::<_, Option<i64>>(7)?, r.get(8)?, r.get(9)?);
            Ok((row, album))
        })?
        .collect::<rusqlite::Result<Vec<_>>>()?;

    let mut ids: Vec<i64> = rows.iter().filter_map(|(_, (a, _, _))| *a).collect();
    ids.sort_unstable();
    ids.dedup();
    let albums = load_albums(conn, &ids)?;

    Ok(rows
        .into_iter()
        .map(|((id, path, row), (album_id, tag_gain, tag_peak))| {
            let mut out = QueueRow {
                id,
                path,
                gain_db: track_gain_db(&row),
                album_gain_db: None,
                album: None,
            };
            let Some((album_id, group)) = album_id.and_then(|a| Some((a, albums.get(&a)?))) else {
                return out;
            };
            out.album = group
                .rank
                .get(&id)
                .map(|&pos| AlbumSlot { id: album_id, pos });
            out.album_gain_db = match tag_gain {
                Some(_) => album_gain_db(&row, tag_gain, tag_peak, &group.members),
                None => group.derived,
            };
            out
        })
        .collect())
}

// The gain inputs read from five columns starting at `at`: ext, tag gain, tag peak, stamped lufs,
// stamped peak.
fn inputs(r: &rusqlite::Row, at: usize) -> rusqlite::Result<GainInputs> {
    let ext: String = r.get(at)?;
    Ok(GainInputs {
        tag_gain_db: r.get(at + 1)?,
        tag_peak: r.get(at + 2)?,
        measured_lufs: r.get(at + 3)?,
        measured_peak: r.get(at + 4)?,
        opus: ext == "opus",
    })
}

// Every member of `album_ids`, grouped by album in album order: disc, then track number.
fn load_albums(conn: &Connection, album_ids: &[i64]) -> rusqlite::Result<HashMap<i64, Album>> {
    let mut albums: HashMap<i64, Album> = HashMap::new();
    if album_ids.is_empty() {
        return Ok(albums);
    }
    let placeholders = vec!["?"; album_ids.len()].join(", ");
    let sql = format!(
        "SELECT at.album_id, at.track_id, lower(t.ext), t.rg_track_gain, t.rg_track_peak,
                CASE WHEN {STAMPED} THEN t.loudness_lufs END,
                CASE WHEN {STAMPED} THEN t.loudness_peak END,
                {STAMPED}, t.duration_secs
         FROM album_tracks at
         JOIN tracks t ON t.id = at.track_id
         LEFT JOIN track_edits te ON te.track_id = at.track_id
         WHERE at.album_id IN ({placeholders})
         ORDER BY at.album_id, COALESCE(te.disc_no, t.raw_disc_no, 1), COALESCE(at.track_no, 0),
                  at.track_id"
    );
    let mut stmt = conn.prepare(&sql)?;
    let mut rows = stmt.query(params_from_iter(album_ids.iter()))?;
    while let Some(r) = rows.next()? {
        let album = albums.entry(r.get(0)?).or_insert_with(|| Album {
            rank: HashMap::new(),
            members: Vec::new(),
            derived: None,
        });
        album.rank.insert(r.get(1)?, album.members.len() as u32);
        album.members.push(AlbumMember {
            inputs: inputs(r, 2)?,
            measured: r.get(7)?,
            duration_secs: r.get(8)?,
        });
    }
    for album in albums.values_mut() {
        album.derived = album_gain_db(&GainInputs::default(), None, None, &album.members);
    }
    Ok(albums)
}

#[cfg(test)]
mod tests;
