/*
 * Bulk genre changes: several genres merged into the ones kept, or removed. A check refuses the whole
 * change before anything is written and returns the plan with its counts; the write then lands in one
 * transaction. Only `genres` and `track_genres` change, so a scan has nothing to bring back.
 */

// -- Library Imports --
use std::collections::HashSet;

use rusqlite::{params, Connection};

// -- Local Imports --
use crate::dto::{GenreChange, GenreChangeImpact, GenreMergeGroup};

/// From this many distinct tracks, a restore point is saved before the change.
const POINT_TRACKS: usize = 100;

/// From this many genres going away, a restore point is saved before the change.
const POINT_GENRES: usize = 6;

/// Why a genre change was refused. The text is the code the front end reads, listed as
/// GenreChangeRefusal in types.ts.
#[derive(Debug)]
pub enum GenreChangeError {
    Sql(rusqlite::Error),
    /// A named genre no longer exists.
    Stale,
    /// A genre is named twice: in two groups, or both kept and merged away.
    Overlap,
}

impl std::fmt::Display for GenreChangeError {
    fn fmt(&self, f: &mut std::fmt::Formatter<'_>) -> std::fmt::Result {
        match self {
            GenreChangeError::Sql(e) => write!(f, "{e}"),
            GenreChangeError::Stale => write!(f, "stale"),
            GenreChangeError::Overlap => write!(f, "overlap"),
        }
    }
}

impl From<rusqlite::Error> for GenreChangeError {
    fn from(e: rusqlite::Error) -> Self {
        GenreChangeError::Sql(e)
    }
}

/// A checked change: the genres that go away and the distinct tracks that carry one of them.
#[derive(Debug)]
pub struct GenrePlan {
    pub gone_ids: Vec<i64>,
    pub track_ids: Vec<i64>,
}

impl GenrePlan {
    pub fn impact(&self) -> GenreChangeImpact {
        GenreChangeImpact {
            tracks: self.track_ids.len() as i64,
            genres: self.gone_ids.len() as i64,
            takes_point: self.track_ids.len() >= POINT_TRACKS
                || self.gone_ids.len() >= POINT_GENRES,
        }
    }
}

/// Checks a change and counts what it touches. Read-only.
pub fn plan_genre_change(
    conn: &Connection,
    change: &GenreChange,
) -> Result<GenrePlan, GenreChangeError> {
    let (kept_ids, gone_ids): (Vec<i64>, Vec<i64>) = match change {
        GenreChange::Merge { groups } => (
            groups.iter().map(|g| g.target_id).collect(),
            groups.iter().flat_map(|g| g.source_ids.clone()).collect(),
        ),
        GenreChange::Remove { genre_ids } => (Vec::new(), genre_ids.clone()),
    };
    let mut seen = HashSet::new();
    let mut known = conn.prepare("SELECT EXISTS (SELECT 1 FROM genres WHERE id = ?1)")?;
    for &id in kept_ids.iter().chain(&gone_ids) {
        if !seen.insert(id) {
            return Err(GenreChangeError::Overlap);
        }
        if !known.query_row(params![id], |r| r.get(0))? {
            return Err(GenreChangeError::Stale);
        }
    }
    let track_ids = conn
        .prepare(
            "SELECT DISTINCT track_id FROM track_genres
             WHERE genre_id IN (SELECT value FROM json_each(?1)) ORDER BY track_id",
        )?
        .query_map(params![json_ids(&gone_ids)], |r| r.get(0))?
        .collect::<rusqlite::Result<_>>()?;
    Ok(GenrePlan {
        gone_ids,
        track_ids,
    })
}

/// Writes a checked change in one transaction, then renumbers the genres of every touched track 1..N.
pub fn apply_genre_change(
    conn: &mut Connection,
    change: &GenreChange,
    plan: &GenrePlan,
) -> rusqlite::Result<()> {
    let tx = conn.transaction()?;
    if let GenreChange::Merge { groups } = change {
        for group in groups {
            place_target(&tx, group)?;
        }
    }
    // The memberships cascade with their genre.
    tx.execute(
        "DELETE FROM genres WHERE id IN (SELECT value FROM json_each(?1))",
        params![json_ids(&plan.gone_ids)],
    )?;
    tx.execute(
        "UPDATE track_genres SET position = ranked.place
         FROM (SELECT track_id, genre_id,
                      ROW_NUMBER() OVER (PARTITION BY track_id ORDER BY position, genre_id) AS place
               FROM track_genres
               WHERE track_id IN (SELECT value FROM json_each(?1))) AS ranked
         WHERE track_genres.track_id = ranked.track_id
           AND track_genres.genre_id = ranked.genre_id
           AND track_genres.position <> ranked.place",
        params![json_ids(&plan.track_ids)],
    )?;
    tx.commit()
}

// Gives the kept genre to every track of the group, at the lowest position among the names it replaces
// and its own.
fn place_target(conn: &Connection, group: &GenreMergeGroup) -> rusqlite::Result<()> {
    let mut ids = group.source_ids.clone();
    ids.push(group.target_id);
    conn.execute(
        "INSERT INTO track_genres (track_id, genre_id, position)
         SELECT track_id, ?1, MIN(position) FROM track_genres
         WHERE genre_id IN (SELECT value FROM json_each(?2))
         GROUP BY track_id
         ON CONFLICT (track_id, genre_id) DO UPDATE SET position = excluded.position",
        params![group.target_id, json_ids(&ids)],
    )?;
    Ok(())
}

// Ids as one JSON parameter: a list of tracks can pass SQLite's limit on bound variables.
fn json_ids(ids: &[i64]) -> String {
    serde_json::json!(ids).to_string()
}

#[cfg(test)]
mod tests;
