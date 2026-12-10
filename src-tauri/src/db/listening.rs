/*
 * The listening logs beside `plays`: listens ended by hand before their half mark (`skips`) and the
 * stamps of whole-log resets (`play_resets`). Skips live apart from plays so every count over `plays`
 * stays a count of plays. Each row stores the local offset from UTC it was recorded under, computed by
 * SQLite itself, so a later hour-of-day read stays right across a clock change or a trip.
 */

// -- Library Imports --
use rusqlite::{params, Connection};

// -- Local Imports --
use crate::audio::{PlayFrom, SkipReport};

/// The local offset from UTC in minutes, at the moment the statement runs.
pub(super) const TZ_OFFSET_SQL: &str =
    "(strftime('%s', 'now', 'localtime') - strftime('%s', 'now')) / 60";

/// The stored kind and id of where a play came from, NULL for both when unknown.
pub(super) fn source_columns(from: Option<PlayFrom>) -> (Option<&'static str>, Option<i64>) {
    match from {
        Some(f) => (Some(f.kind.as_str()), f.id),
        None => (None, None),
    }
}

/// Logs one listen ended before its half mark, ended now.
pub fn insert_skip(conn: &Connection, skip: &SkipReport, now: i64) -> rusqlite::Result<()> {
    let (source_kind, source_id) = source_columns(skip.from);
    conn.execute(
        &format!(
            "INSERT INTO skips (track_id, started_at, ended_at, listened_secs, tz_offset_min,
                                source_kind, source_id, shuffled)
             VALUES (?1, ?2, ?3, ?4, {TZ_OFFSET_SQL}, ?5, ?6, ?7)"
        ),
        params![
            skip.track_id,
            skip.started_at,
            now,
            skip.listened_secs,
            source_kind,
            source_id,
            skip.shuffled
        ],
    )?;
    Ok(())
}

/// Stamps a whole-log reset.
pub(super) fn insert_play_reset(conn: &Connection, now: i64) -> rusqlite::Result<()> {
    conn.execute(
        "INSERT INTO play_resets (reset_at) VALUES (?1)",
        params![now],
    )?;
    Ok(())
}

/// The oldest play still in the log, or None for an empty log. After a whole-log reset this is the
/// first play since it.
pub fn play_log_start(conn: &Connection) -> rusqlite::Result<Option<i64>> {
    conn.query_row("SELECT MIN(played_at) FROM plays", [], |r| r.get(0))
}

/// The whole-log resets stamped in `[from, to)`, oldest first.
pub fn resets_between(conn: &Connection, from: i64, to: i64) -> rusqlite::Result<Vec<i64>> {
    let mut stmt = conn.prepare(
        "SELECT reset_at FROM play_resets WHERE reset_at >= ?1 AND reset_at < ?2 ORDER BY reset_at",
    )?;
    let rows = stmt
        .query_map(params![from, to], |r| r.get(0))?
        .collect::<rusqlite::Result<Vec<_>>>()?;
    Ok(rows)
}

/// The latest whole-log reset, or None when the log was never reset.
pub fn last_reset(conn: &Connection) -> rusqlite::Result<Option<i64>> {
    conn.query_row("SELECT MAX(reset_at) FROM play_resets", [], |r| r.get(0))
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::audio::FromKind;
    use crate::db::open_in_memory;

    #[test]
    fn a_skip_stores_its_listen_and_the_local_offset() {
        let conn = open_in_memory().unwrap();
        conn.execute(
            "INSERT INTO tracks (id, source_path, filename, ext, size_bytes, mtime, scanned_at)
             VALUES (1, '/music/1.mp3', 'f.mp3', 'mp3', 1, 2, 3)",
            [],
        )
        .unwrap();
        let skip = SkipReport {
            track_id: 1,
            started_at: 1_000,
            listened_secs: 12,
            shuffled: true,
            from: Some(PlayFrom {
                kind: FromKind::Playlist,
                id: Some(4),
            }),
        };

        insert_skip(&conn, &skip, 1_015).unwrap();

        let row: (i64, i64, i64, i64, Option<i64>, String, i64, bool) = conn
            .query_row(
                "SELECT track_id, started_at, ended_at, listened_secs, tz_offset_min, source_kind,
                        source_id, shuffled FROM skips",
                [],
                |r| {
                    Ok((
                        r.get(0)?,
                        r.get(1)?,
                        r.get(2)?,
                        r.get(3)?,
                        r.get(4)?,
                        r.get(5)?,
                        r.get(6)?,
                        r.get(7)?,
                    ))
                },
            )
            .unwrap();
        assert_eq!((row.0, row.1, row.2, row.3), (1, 1_000, 1_015, 12));
        let offset = row.4.expect("the offset is stamped");
        assert!(
            (-14 * 60..=14 * 60).contains(&offset),
            "a real UTC offset: {offset}"
        );
        assert_eq!((row.5.as_str(), row.6, row.7), ("playlist", 4, true));
    }

    #[test]
    fn the_log_start_and_resets_read_back() {
        let conn = open_in_memory().unwrap();
        assert_eq!(play_log_start(&conn).unwrap(), None);
        assert_eq!(last_reset(&conn).unwrap(), None);
        conn.execute(
            "INSERT INTO tracks (id, source_path, filename, ext, size_bytes, mtime, scanned_at)
             VALUES (1, '/music/1.mp3', 'f.mp3', 'mp3', 1, 2, 3)",
            [],
        )
        .unwrap();
        for at in [500, 300, 900] {
            conn.execute(
                "INSERT INTO plays (track_id, played_at, completed) VALUES (1, ?1, 1)",
                params![at],
            )
            .unwrap();
        }
        for at in [100, 200, 400] {
            insert_play_reset(&conn, at).unwrap();
        }

        assert_eq!(play_log_start(&conn).unwrap(), Some(300));
        assert_eq!(resets_between(&conn, 200, 400).unwrap(), vec![200], "the end is open");
        assert_eq!(resets_between(&conn, 0, 1000).unwrap(), vec![100, 200, 400]);
        assert_eq!(last_reset(&conn).unwrap(), Some(400));
    }
}
