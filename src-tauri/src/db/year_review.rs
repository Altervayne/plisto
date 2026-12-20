/*
 * The reads behind the year review, dust and On this day. Each read is one pass over an index: the
 * year's plays are one range on `idx_plays_played_at`, and every per-track latest play is a seek on
 * `idx_plays_track_at`. Local time comes from SQLite: a play that stored its UTC offset is shifted by
 * it, an older one through the PC's time zone, so the figures computed from these rows never read a
 * clock themselves.
 */

// -- Library Imports --
use std::collections::HashMap;

use rusqlite::{params, Connection, OptionalExtension};

// -- Local Imports --
use super::listening::{last_reset, play_log_start, resets_between};
use crate::dto::{
    AlbumHistory, AlbumLastPlayed, AlbumRecency, OnThisDay, OnThisDayPlay, OnThisDayPlayed,
    YearFirstAdded, YearSummary,
};
use crate::year_stats::{AddedAlbum, TrackFacts, YearInput, YearPlay};

// The local wall-clock seconds of a `plays` instant column, through the play's own offset when stored.
macro_rules! local_of {
    ($col:literal) => {
        concat!(
            "COALESCE(",
            $col,
            " + p.tz_offset_min * 60, CAST(strftime('%s', ",
            $col,
            ", 'unixepoch', 'localtime') AS INTEGER))"
        )
    };
}

/// The plays counted in `[?1, ?2)`, oldest first. Their albums come with the track facts.
pub(super) const YEAR_PLAYS_SQL: &str = concat!(
    "SELECT p.track_id, p.played_at, ",
    local_of!("p.played_at"),
    ", p.started_at, ",
    local_of!("p.started_at"),
    ", p.listened_secs, p.completed, p.visualizer_kind, p.karaoke_secs
     FROM plays p
     WHERE p.played_at >= ?1 AND p.played_at < ?2
     ORDER BY p.played_at, p.id"
);

/// The member count of album `?1` and its latest play before `?2`: one seek per member track.
pub(super) const ALBUM_BEFORE_SQL: &str =
    "SELECT COUNT(*), MAX((SELECT MAX(p.played_at) FROM plays p
                                      WHERE p.track_id = at.track_id AND p.played_at < ?2))
     FROM album_tracks at WHERE at.album_id = ?1";

/// Every played album's latest play: one seek per member track for its own latest.
pub(super) const RECENCY_SQL: &str = "SELECT album_id, MAX(last) FROM (
         SELECT at.album_id,
                (SELECT MAX(p.played_at) FROM plays p WHERE p.track_id = at.track_id) AS last
         FROM album_tracks at)
     WHERE last IS NOT NULL GROUP BY album_id ORDER BY album_id";

/// The local days on which at least half (?2) of an album's (?1) distinct member tracks were played.
pub(super) const ALBUM_LISTENS_SQL: &str = concat!(
    "SELECT COUNT(*) FROM (
         SELECT 1 FROM plays p JOIN album_tracks at ON at.track_id = p.track_id
         WHERE at.album_id = ?1
         GROUP BY ",
    local_of!("p.played_at"),
    " / 86400
         HAVING COUNT(DISTINCT p.track_id) * 2 >= ?2)"
);

/// The unix seconds of local midnight on 1 January of `year`, and of the next year.
pub fn year_bounds(conn: &Connection, year: i32) -> rusqlite::Result<(i64, i64)> {
    conn.query_row(
        "SELECT CAST(strftime('%s', printf('%04d-01-01', ?1), 'utc') AS INTEGER),
                CAST(strftime('%s', printf('%04d-01-01', ?1 + 1), 'utc') AS INTEGER)",
        params![year],
        |r| Ok((r.get(0)?, r.get(1)?)),
    )
}

/// The local year of unix second `at`.
pub fn local_year(conn: &Connection, at: i64) -> rusqlite::Result<i32> {
    conn.query_row(
        "SELECT CAST(strftime('%Y', ?1, 'unixepoch', 'localtime') AS INTEGER)",
        params![at],
        |r| r.get(0),
    )
}

/// Everything the review of `year` is computed from. A play stamped after `now` is a wrong clock and
/// is left out.
pub fn load_year(conn: &Connection, year: i32, now: i64) -> rusqlite::Result<YearInput> {
    let (start, end) = year_bounds(conn, year)?;
    let to = end.min(now + 1);
    let resets = resets_between(conn, start, end)?;
    let mut plays = year_plays(conn, start, to)?;
    let (tracks, albums) = track_facts(conn, start, to)?;
    for play in &mut plays {
        play.album_id = albums.get(&play.track_id).copied();
    }
    let (album_members, last_before) = album_history(conn, &plays, start)?;
    let hearts = conn.query_row(
        "SELECT COUNT(*) FROM track_ratings
         WHERE favourite = 1 AND favourite_at >= ?1 AND favourite_at < ?2",
        params![start, end],
        |r| r.get(0),
    )?;
    let mut stars = [0i64; 5];
    for (value, count) in pairs(
        conn,
        "SELECT stars, COUNT(*) FROM track_ratings
         WHERE stars BETWEEN 1 AND 5 AND updated_at >= ?1 AND updated_at < ?2 GROUP BY stars",
        start,
        end,
    )? {
        stars[(value - 1) as usize] = count;
    }
    let albums_total = conn.query_row("SELECT COUNT(*) FROM albums", [], |r| r.get(0))?;
    let added = added_albums(conn, start, end)?;
    Ok(YearInput {
        year,
        year_start: start,
        year_end: end,
        plays,
        tracks,
        album_members,
        last_before,
        log_start: play_log_start(conn)?,
        resets,
        hearts,
        stars,
        albums_total,
        added,
    })
}

fn year_plays(conn: &Connection, from: i64, to: i64) -> rusqlite::Result<Vec<YearPlay>> {
    let mut stmt = conn.prepare(YEAR_PLAYS_SQL)?;
    let rows = stmt
        .query_map(params![from, to], |r| {
            Ok(YearPlay {
                track_id: r.get(0)?,
                album_id: None,
                played_at: r.get(1)?,
                local_played: r.get(2)?,
                started_at: r.get(3)?,
                local_started: r.get(4)?,
                listened_secs: r.get(5)?,
                completed: r.get(6)?,
                visualizer_kind: r.get(7)?,
                karaoke_secs: r.get(8)?,
            })
        })?
        .collect::<rusqlite::Result<Vec<_>>>()?;
    Ok(rows)
}

// Each played album's member count, and its latest play before `start` when it has one.
fn album_history(
    conn: &Connection,
    plays: &[YearPlay],
    start: i64,
) -> rusqlite::Result<(HashMap<i64, i64>, HashMap<i64, i64>)> {
    let mut albums: Vec<i64> = plays.iter().filter_map(|p| p.album_id).collect();
    albums.sort_unstable();
    albums.dedup();
    let mut members = HashMap::with_capacity(albums.len());
    let mut before = HashMap::new();
    let mut stmt = conn.prepare(ALBUM_BEFORE_SQL)?;
    for album in albums {
        let (count, last): (i64, Option<i64>) =
            stmt.query_row(params![album, start], |r| Ok((r.get(0)?, r.get(1)?)))?;
        members.insert(album, count);
        if let Some(last) = last {
            before.insert(album, last);
        }
    }
    Ok((members, before))
}

// Length, resolved year and album of every track played in `[from, to)`. The year resolves as the
// grids show it: an album member takes its album's, a single's track its edit over the single's, a loose
// track its edit over its tag.
type Facts = (HashMap<i64, TrackFacts>, HashMap<i64, i64>);
fn track_facts(conn: &Connection, from: i64, to: i64) -> rusqlite::Result<Facts> {
    let mut stmt = conn.prepare(
        "SELECT t.id, at.album_id, t.duration_secs,
                CASE WHEN al.id IS NULL THEN COALESCE(te.year, t.raw_year)
                     WHEN al.kind = 'single' THEN COALESCE(te.year, al.year)
                     ELSE al.year END
         FROM tracks t
         LEFT JOIN album_tracks at ON at.track_id = t.id
         LEFT JOIN albums al ON al.id = at.album_id
         LEFT JOIN track_edits te ON te.track_id = t.id
         WHERE t.id IN (SELECT track_id FROM plays WHERE played_at >= ?1 AND played_at < ?2)",
    )?;
    let mut facts = HashMap::new();
    let mut albums = HashMap::new();
    let mut rows = stmt.query(params![from, to])?;
    while let Some(r) = rows.next()? {
        let id: i64 = r.get(0)?;
        if let Some(album) = r.get::<_, Option<i64>>(1)? {
            albums.insert(id, album);
        }
        facts.insert(
            id,
            TrackFacts {
                duration_secs: r.get(2)?,
                year: r.get(3)?,
            },
        );
    }
    Ok((facts, albums))
}

fn added_albums(conn: &Connection, from: i64, to: i64) -> rusqlite::Result<Vec<AddedAlbum>> {
    let mut stmt = conn.prepare(
        "SELECT id, created_at, CAST(strftime('%s', created_at, 'unixepoch', 'localtime') AS INTEGER)
         FROM albums WHERE created_at >= ?1 AND created_at < ?2",
    )?;
    let rows = stmt
        .query_map(params![from, to], |r| {
            Ok(AddedAlbum {
                album_id: r.get(0)?,
                created_at: r.get(1)?,
                local_created: r.get(2)?,
            })
        })?
        .collect::<rusqlite::Result<Vec<_>>>()?;
    Ok(rows)
}

// A two-column integer read bound to `?1` and `?2`, as a map.
fn pairs(conn: &Connection, sql: &str, a: i64, b: i64) -> rusqlite::Result<HashMap<i64, i64>> {
    let mut stmt = conn.prepare(sql)?;
    let rows = stmt
        .query_map(params![a, b], |r| Ok((r.get(0)?, r.get(1)?)))?
        .collect::<rusqlite::Result<HashMap<_, _>>>()?;
    Ok(rows)
}

/// Every local year that holds plays, oldest first, each with its play count, plus the current year
/// even when it holds none. Plays stamped after `now` are left out.
pub fn year_list(conn: &Connection, now: i64) -> rusqlite::Result<Vec<YearSummary>> {
    let current = local_year(conn, now)?;
    let span: (Option<i64>, Option<i64>) = conn.query_row(
        "SELECT MIN(played_at), MAX(played_at) FROM plays WHERE played_at <= ?1",
        params![now],
        |r| Ok((r.get(0)?, r.get(1)?)),
    )?;
    let mut years = Vec::new();
    if let (Some(first), Some(last)) = span {
        let mut count =
            conn.prepare("SELECT COUNT(*) FROM plays WHERE played_at >= ?1 AND played_at < ?2")?;
        for year in local_year(conn, first)?..=local_year(conn, last)? {
            let (start, end) = year_bounds(conn, year)?;
            let plays: i64 = count.query_row(params![start, end.min(now + 1)], |r| r.get(0))?;
            if plays > 0 || year == current {
                years.push(YearSummary { year, plays });
            }
        }
    }
    if years.last().is_none_or(|y| y.year < current) {
        years.push(YearSummary {
            year: current,
            plays: 0,
        });
    }
    Ok(years)
}

/// Every played album's latest play, with the log's oldest play and its last reset.
pub fn album_last_played(conn: &Connection) -> rusqlite::Result<AlbumRecency> {
    let mut stmt = conn.prepare(RECENCY_SQL)?;
    let albums = stmt
        .query_map([], |r| {
            Ok(AlbumLastPlayed {
                album_id: r.get(0)?,
                last_played_at: r.get(1)?,
            })
        })?
        .collect::<rusqlite::Result<Vec<_>>>()?;
    Ok(AlbumRecency {
        albums,
        log_start: play_log_start(conn)?,
        last_reset: last_reset(conn)?,
    })
}

/// An album sleeve's history: the earliest filing of a member (else the album's own), the first and
/// last play of any member, and the album listens. A listen is a local day on which at least half of
/// the album's distinct member tracks were played. Each member's plays are one seek on
/// `idx_plays_track`, so the cost follows the album's own plays, never the log's size.
pub fn album_sleeve_history(conn: &Connection, album_id: i64) -> rusqlite::Result<AlbumHistory> {
    let (added_at, members): (Option<i64>, i64) = conn.query_row(
        "SELECT (SELECT MIN(t.added_at) FROM album_tracks at JOIN tracks t ON t.id = at.track_id
                 WHERE at.album_id = ?1),
                (SELECT COUNT(DISTINCT track_id) FROM album_tracks WHERE album_id = ?1)",
        params![album_id],
        |r| Ok((r.get(0)?, r.get(1)?)),
    )?;
    let created: Option<i64> = conn
        .query_row(
            "SELECT created_at FROM albums WHERE id = ?1",
            params![album_id],
            |r| r.get(0),
        )
        .optional()?;
    let (first, last): (Option<i64>, Option<i64>) = conn.query_row(
        "SELECT MIN(p.played_at), MAX(p.played_at) FROM plays p
         JOIN album_tracks at ON at.track_id = p.track_id WHERE at.album_id = ?1",
        params![album_id],
        |r| Ok((r.get(0)?, r.get(1)?)),
    )?;
    let plays: i64 = conn.query_row(ALBUM_LISTENS_SQL, params![album_id, members], |r| r.get(0))?;
    Ok(AlbumHistory {
        added_at: added_at.or(created),
        first_played_at: first,
        last_played_at: last,
        plays,
    })
}

/// What `[from, to)` holds: the album played most there (more plays first, then the later last play)
/// with its plays in the window, and the first album filed in it with how many were filed there.
pub fn on_this_day(conn: &Connection, from: i64, to: i64) -> rusqlite::Result<OnThisDay> {
    let top: Option<i64> = conn
        .query_row(
            "SELECT at.album_id FROM plays p JOIN album_tracks at ON at.track_id = p.track_id
             WHERE p.played_at >= ?1 AND p.played_at < ?2
             GROUP BY at.album_id ORDER BY COUNT(*) DESC, MAX(p.played_at) DESC, at.album_id
             LIMIT 1",
            params![from, to],
            |r| r.get(0),
        )
        .optional()?;
    let played = match top {
        Some(album_id) => {
            let mut stmt = conn.prepare(
                "SELECT p.track_id, p.played_at, p.started_at FROM plays p
                 JOIN album_tracks at ON at.track_id = p.track_id
                 WHERE at.album_id = ?1 AND p.played_at >= ?2 AND p.played_at < ?3
                 ORDER BY p.played_at, p.id",
            )?;
            let plays = stmt
                .query_map(params![album_id, from, to], |r| {
                    Ok(OnThisDayPlay {
                        track_id: r.get(0)?,
                        played_at: r.get(1)?,
                        started_at: r.get(2)?,
                    })
                })?
                .collect::<rusqlite::Result<Vec<_>>>()?;
            Some(OnThisDayPlayed { album_id, plays })
        }
        None => None,
    };
    let added = conn
        .query_row(
            "SELECT id, created_at,
                    (SELECT COUNT(*) FROM albums WHERE created_at >= ?1 AND created_at < ?2)
             FROM albums WHERE created_at >= ?1 AND created_at < ?2
             ORDER BY created_at, id LIMIT 1",
            params![from, to],
            |r| {
                Ok(YearFirstAdded {
                    album_id: r.get(0)?,
                    created_at: r.get(1)?,
                    same_day: r.get(2)?,
                })
            },
        )
        .optional()?;
    Ok(OnThisDay {
        played,
        added,
        log_start: play_log_start(conn)?,
        last_reset: last_reset(conn)?,
    })
}
