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
}
