/*
 * The ratings store: one `track_ratings` row per track the user rated or hearted, beside the file's own
 * `tracks.raw_rating`. `stars` NULL follows the file and 0 is a rating the user cleared, so a cleared file
 * rating stays cleared. A row that follows the file and holds no heart says nothing, so it is deleted.
 * Every write hands back each track's row before and after; an undo restores only the field the write
 * changed, so a later write to the other field survives it. Each change, an undo's included, also logs a
 * rating event.
 */

// -- Library Imports --
use std::collections::HashSet;

use rusqlite::{params, Connection, OptionalExtension};

// -- Local Imports --
use super::rating_events::append_event;

// -- Type Imports --
use crate::dto::{RatingField, RatingPrior, RatingRow, TrackRating, Unratable};

/// The highest star count.
const MAX_STARS: u8 = 5;

/// The stars a track shows: the user's when set, else the file's. None is unrated, which a cleared
/// rating (user 0) and an examined file with no rating (raw 0) both are.
pub fn resolved_stars(user: Option<i64>, raw: Option<i64>) -> Option<u8> {
    match user.or(raw) {
        Some(n @ 1..=5) => Some(n as u8),
        _ => None,
    }
}

/// One track's stored row, None when it has none.
pub fn rating_of(conn: &Connection, track_id: i64) -> rusqlite::Result<Option<RatingRow>> {
    conn.query_row(
        "SELECT track_id, stars, favourite, favourite_at, updated_at FROM track_ratings
         WHERE track_id = ?1",
        params![track_id],
        |r| {
            Ok(RatingRow {
                track_id: r.get(0)?,
                stars: r.get(1)?,
                favourite: r.get(2)?,
                favourite_at: r.get(3)?,
                updated_at: r.get(4)?,
            })
        },
    )
    .optional()
}

/// Sets the user's stars (0 clears) on every present library track in `ids`. Unknown, gone and
/// negative ids are skipped and left out of the result; a track already at `stars` is listed unchanged.
/// Errors on more than five stars.
pub fn set_stars(
    conn: &Connection,
    ids: &[i64],
    stars: u8,
    now: i64,
) -> Result<Vec<RatingPrior>, String> {
    if stars > MAX_STARS {
        return Err(format!("a rating is 0 to {MAX_STARS} stars"));
    }
    let stars = i64::from(stars);
    write_each(conn, ids, RatingField::Stars, now, |prior| {
        if prior.stars == Some(stars) {
            return None;
        }
        Some(RatingRow {
            stars: Some(stars),
            updated_at: now,
            ..prior.clone()
        })
    })
    .map_err(|e| e.to_string())
}

/// Hearts (`on`) or un-hearts every present library track in `ids`, skipping as `set_stars` does. A
/// heart is stamped `now`; a track already in the asked state is listed unchanged, keeping its stamp.
pub fn set_favourite(
    conn: &Connection,
    ids: &[i64],
    on: bool,
    now: i64,
) -> rusqlite::Result<Vec<RatingPrior>> {
    write_each(conn, ids, RatingField::Favourite, now, |prior| {
        if prior.favourite == on {
            return None;
        }
        Some(RatingRow {
            favourite: on,
            favourite_at: on.then_some(now),
            updated_at: now,
            ..prior.clone()
        })
    })
}

/// Puts back each prior's field as it was before its write, leaving the row's other field as it is now,
/// and deletes a row left with nothing to say. The first prior per track and field wins, as the oldest
/// state, so the priors of several writes can be passed together in the order they were made. A track no
/// longer indexed is skipped. Returns the rows as now stored, an empty row for a deleted one.
pub fn restore_ratings(
    conn: &Connection,
    priors: &[RatingPrior],
    now: i64,
) -> rusqlite::Result<Vec<RatingRow>> {
    let tx = conn.unchecked_transaction()?;
    let mut seen = HashSet::new();
    let mut written = Vec::with_capacity(priors.len());
    for p in priors {
        if !seen.insert((p.track_id, p.field)) {
            continue;
        }
        let exists: bool = tx.query_row(
            "SELECT EXISTS(SELECT 1 FROM tracks WHERE id = ?1)",
            params![p.track_id],
            |r| r.get(0),
        )?;
        if !exists {
            continue;
        }
        let mut row = rating_of(&tx, p.track_id)?.unwrap_or_else(|| empty_row(p.track_id, now));
        let was = row.clone();
        let before = p
            .prior
            .clone()
            .unwrap_or_else(|| empty_row(p.track_id, now));
        match p.field {
            RatingField::Stars => row.stars = before.stars,
            RatingField::Favourite => {
                row.favourite = before.favourite;
                row.favourite_at = before.favourite_at;
            }
        }
        row.updated_at = now;
        store(&tx, &row)?;
        append_event(&tx, p.field, &was, &row, now)?;
        written.push(row);
    }
    tx.commit()?;
    Ok(written)
}

/// One track's rating as a single surface shows it. An opened file or a track no longer indexed reads
/// as unrated and not in the library; a gone track shows its rating but is not ratable.
pub fn track_rating(conn: &Connection, track_id: i64) -> rusqlite::Result<TrackRating> {
    let found = if track_id > 0 {
        conn.query_row(
            "SELECT t.missing_at IS NULL, t.raw_rating, tr.stars, tr.favourite
             FROM tracks t LEFT JOIN track_ratings tr ON tr.track_id = t.id
             WHERE t.id = ?1",
            params![track_id],
            |r| {
                Ok((
                    r.get::<_, bool>(0)?,
                    r.get::<_, Option<i64>>(1)?,
                    r.get::<_, Option<i64>>(2)?,
                    r.get::<_, Option<bool>>(3)?,
                ))
            },
        )
        .optional()?
    } else {
        None
    };
    let (unratable, raw, user, favourite) = match found {
        Some((present, raw, user, favourite)) => {
            let reason = if present {
                None
            } else {
                Some(Unratable::Missing)
            };
            (reason, raw, user, favourite)
        }
        None => (Some(Unratable::NotInLibrary), None, None, None),
    };
    let stars = resolved_stars(user, raw);
    Ok(TrackRating {
        track_id,
        stars: stars.unwrap_or(0),
        from_file: user.is_none() && stars.is_some(),
        favourite: favourite.unwrap_or(false),
        unratable,
    })
}

/// Runs `change` over the current row of each ratable track in `ids`, once per id, in one transaction.
/// `change` returns the new row, or None to leave the track as it is; either way the track is in the
/// result.
fn write_each(
    conn: &Connection,
    ids: &[i64],
    field: RatingField,
    now: i64,
    change: impl Fn(&RatingRow) -> Option<RatingRow>,
) -> rusqlite::Result<Vec<RatingPrior>> {
    let tx = conn.unchecked_transaction()?;
    let mut seen = HashSet::new();
    let mut out = Vec::new();
    for &id in ids {
        if id <= 0 || !seen.insert(id) || !is_ratable(&tx, id)? {
            continue;
        }
        let prior = rating_of(&tx, id)?;
        let current = prior.clone().unwrap_or_else(|| empty_row(id, now));
        let after = match change(&current) {
            Some(after) => {
                store(&tx, &after)?;
                append_event(&tx, field, &current, &after, now)?;
                after
            }
            None => current,
        };
        out.push(RatingPrior {
            track_id: id,
            field,
            prior,
            after,
        });
    }
    tx.commit()?;
    Ok(out)
}

/// A present library track: indexed and not flagged gone.
fn is_ratable(conn: &Connection, id: i64) -> rusqlite::Result<bool> {
    conn.query_row(
        "SELECT EXISTS(SELECT 1 FROM tracks WHERE id = ?1 AND missing_at IS NULL)",
        params![id],
        |r| r.get(0),
    )
}

/// The state of a track with no row: following the file, no heart.
pub(super) fn empty_row(track_id: i64, now: i64) -> RatingRow {
    RatingRow {
        track_id,
        stars: None,
        favourite: false,
        favourite_at: None,
        updated_at: now,
    }
}

/// Upserts `row`, or deletes it when it follows the file and holds no heart.
pub(super) fn store(conn: &Connection, row: &RatingRow) -> rusqlite::Result<()> {
    if row.stars.is_none() && !row.favourite {
        conn.execute(
            "DELETE FROM track_ratings WHERE track_id = ?1",
            params![row.track_id],
        )?;
        return Ok(());
    }
    conn.execute(
        "INSERT INTO track_ratings (track_id, stars, favourite, favourite_at, updated_at)
         VALUES (?1, ?2, ?3, ?4, ?5)
         ON CONFLICT(track_id) DO UPDATE SET
            stars = excluded.stars,
            favourite = excluded.favourite,
            favourite_at = excluded.favourite_at,
            updated_at = excluded.updated_at",
        params![
            row.track_id,
            row.stars,
            row.favourite,
            row.favourite_at,
            row.updated_at
        ],
    )?;
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::db;

    // Inserts a present track and returns its id.
    fn insert_track(conn: &Connection, path: &str) -> i64 {
        conn.execute(
            "INSERT INTO tracks (source_path, filename, ext, size_bytes, mtime, has_embedded_cover, scanned_at)
             VALUES (?1, 'song.mp3', 'mp3', 10, 20, 0, 30)",
            params![path],
        )
        .unwrap();
        conn.last_insert_rowid()
    }

    fn row_count(conn: &Connection) -> i64 {
        conn.query_row("SELECT COUNT(*) FROM track_ratings", [], |r| r.get(0))
            .unwrap()
    }

    #[test]
    fn resolved_stars_prefers_the_user_and_reads_zero_as_unrated() {
        let cases = [
            (None, None, None),
            (None, Some(0), None),
            (None, Some(4), Some(4)),
            (Some(0), None, None),
            (Some(0), Some(0), None),
            (Some(0), Some(4), None),
            (Some(3), None, Some(3)),
            (Some(3), Some(0), Some(3)),
            (Some(3), Some(4), Some(3)),
        ];
        for (user, raw, want) in cases {
            assert_eq!(
                resolved_stars(user, raw),
                want,
                "user {user:?}, raw {raw:?}"
            );
        }
    }

    #[test]
    fn stars_set_and_clear_to_zero_never_null() {
        let conn = db::open_in_memory().unwrap();
        let id = insert_track(&conn, "/m/a.mp3");

        let set = set_stars(&conn, &[id], 4, 100).unwrap();
        assert_eq!(set.len(), 1);
        assert_eq!(set[0].prior, None);
        assert_eq!(set[0].after.stars, Some(4));

        let cleared = set_stars(&conn, &[id], 0, 200).unwrap();
        assert_eq!(cleared[0].prior.as_ref().unwrap().stars, Some(4));
        let row = rating_of(&conn, id).unwrap().unwrap();
        assert_eq!(
            (row.stars, row.updated_at),
            (Some(0), 200),
            "a clear is kept as 0"
        );

        assert!(set_stars(&conn, &[id], 6, 300).is_err());
        assert_eq!(rating_of(&conn, id).unwrap().unwrap().stars, Some(0));
    }

    #[test]
    fn a_heart_stamps_and_clears_its_time() {
        let conn = db::open_in_memory().unwrap();
        let id = insert_track(&conn, "/m/a.mp3");
        set_stars(&conn, &[id], 2, 50).unwrap();

        set_favourite(&conn, &[id], true, 100).unwrap();
        let row = rating_of(&conn, id).unwrap().unwrap();
        assert_eq!(
            (row.favourite, row.favourite_at, row.stars),
            (true, Some(100), Some(2))
        );

        let again = set_favourite(&conn, &[id], true, 200).unwrap();
        assert_eq!(again[0].prior.as_ref(), Some(&again[0].after));
        assert_eq!(
            rating_of(&conn, id).unwrap().unwrap().favourite_at,
            Some(100),
            "a second heart keeps the first stamp"
        );

        set_favourite(&conn, &[id], false, 300).unwrap();
        let row = rating_of(&conn, id).unwrap().unwrap();
        assert_eq!(
            (row.favourite, row.favourite_at, row.stars),
            (false, None, Some(2))
        );
    }

    #[test]
    fn a_row_with_nothing_to_say_is_deleted() {
        let conn = db::open_in_memory().unwrap();
        let id = insert_track(&conn, "/m/a.mp3");

        set_favourite(&conn, &[id], true, 100).unwrap();
        let off = set_favourite(&conn, &[id], false, 200).unwrap();

        assert_eq!(row_count(&conn), 0);
        assert_eq!(off[0].after, empty_row(id, 200));
    }

    #[test]
    fn gone_unknown_negative_and_repeated_ids_are_skipped() {
        let conn = db::open_in_memory().unwrap();
        let present = insert_track(&conn, "/m/a.mp3");
        let gone = insert_track(&conn, "/m/b.mp3");
        conn.execute(
            "UPDATE tracks SET missing_at = 5 WHERE id = ?1",
            params![gone],
        )
        .unwrap();

        let ids = [present, gone, 999, -3, 0, present];
        let set = set_stars(&conn, &ids, 3, 100).unwrap();
        let hearted = set_favourite(&conn, &ids, true, 100).unwrap();

        for result in [&set, &hearted] {
            let touched: Vec<i64> = result.iter().map(|p| p.track_id).collect();
            assert_eq!(touched, vec![present]);
        }
        assert_eq!(row_count(&conn), 1);
    }

    // A row's stars and heart, without its stamp of last write.
    fn state(conn: &Connection, id: i64) -> Option<(Option<i64>, bool, Option<i64>)> {
        rating_of(conn, id)
            .unwrap()
            .map(|r| (r.stars, r.favourite, r.favourite_at))
    }

    #[test]
    fn priors_restore_the_exact_rows_including_deletion() {
        let conn = db::open_in_memory().unwrap();
        let rated = insert_track(&conn, "/m/a.mp3");
        let hearted = insert_track(&conn, "/m/b.mp3");
        let untouched = insert_track(&conn, "/m/c.mp3");
        set_stars(&conn, &[rated], 5, 10).unwrap();
        set_favourite(&conn, &[hearted], true, 20).unwrap();
        let ids = [rated, hearted, untouched];
        let before: Vec<_> = ids.iter().map(|&id| state(&conn, id)).collect();

        let mut priors = set_stars(&conn, &ids, 1, 100).unwrap();
        priors.extend(set_favourite(&conn, &ids, true, 200).unwrap());
        let written = restore_ratings(&conn, &priors, 300).unwrap();

        let after: Vec<_> = ids.iter().map(|&id| state(&conn, id)).collect();
        assert_eq!(after, before);
        assert_eq!(row_count(&conn), 2, "the untouched track has no row again");
        assert_eq!(written.len(), 6);
        assert_eq!(
            written[5],
            empty_row(untouched, 300),
            "a deleted row reads empty"
        );
    }

    #[test]
    fn the_first_prior_per_track_and_field_wins() {
        let conn = db::open_in_memory().unwrap();
        let id = insert_track(&conn, "/m/a.mp3");
        set_stars(&conn, &[id], 2, 10).unwrap();

        let mut priors = set_stars(&conn, &[id], 4, 20).unwrap();
        priors.extend(set_stars(&conn, &[id], 5, 30).unwrap());
        restore_ratings(&conn, &priors, 40).unwrap();

        assert_eq!(
            state(&conn, id),
            Some((Some(2), false, None)),
            "the oldest state is back"
        );
    }

    #[test]
    fn undoing_a_rating_keeps_a_later_heart() {
        let conn = db::open_in_memory().unwrap();
        let a = insert_track(&conn, "/m/a.mp3");
        let b = insert_track(&conn, "/m/b.mp3");

        let priors = set_stars(&conn, &[a, b], 4, 10).unwrap();
        set_favourite(&conn, &[a], true, 20).unwrap();
        restore_ratings(&conn, &priors, 30).unwrap();

        assert_eq!(
            state(&conn, a),
            Some((None, true, Some(20))),
            "the heart survives"
        );
        assert_eq!(state(&conn, b), None, "a row left empty is deleted");
    }

    #[test]
    fn undoing_a_heart_keeps_a_later_rating() {
        let conn = db::open_in_memory().unwrap();
        let a = insert_track(&conn, "/m/a.mp3");
        let b = insert_track(&conn, "/m/b.mp3");

        let priors = set_favourite(&conn, &[a, b], true, 10).unwrap();
        set_stars(&conn, &[a], 3, 20).unwrap();
        restore_ratings(&conn, &priors, 30).unwrap();

        assert_eq!(
            state(&conn, a),
            Some((Some(3), false, None)),
            "the rating survives"
        );
        assert_eq!(state(&conn, b), None, "a row left empty is deleted");
    }

    fn events(conn: &Connection) -> Vec<(i64, i64, String, Option<i64>)> {
        conn.prepare("SELECT track_id, at, kind, stars FROM rating_events ORDER BY id")
            .unwrap()
            .query_map([], |r| Ok((r.get(0)?, r.get(1)?, r.get(2)?, r.get(3)?)))
            .unwrap()
            .collect::<rusqlite::Result<_>>()
            .unwrap()
    }

    #[test]
    fn each_rating_change_and_its_undo_log_one_event() {
        let conn = db::open_in_memory().unwrap();
        let a = insert_track(&conn, "/m/a.mp3");
        let b = insert_track(&conn, "/m/b.mp3");
        conn.execute("UPDATE tracks SET raw_rating = 4 WHERE id = ?1", params![b])
            .unwrap();

        let hearts = set_favourite(&conn, &[a, b], true, 10).unwrap();
        set_favourite(&conn, &[a], true, 11).unwrap();
        let stars = set_stars(&conn, &[b], 2, 20).unwrap();
        set_stars(&conn, &[b], 2, 21).unwrap();
        // Unrated with no file rating: clearing it changes nothing shown.
        set_stars(&conn, &[a], 0, 25).unwrap();
        set_stars(&conn, &[b], 0, 30).unwrap();
        restore_ratings(&conn, &stars, 40).unwrap();
        restore_ratings(&conn, &hearts, 50).unwrap();

        let e =
            |id: i64, at: i64, kind: &str, stars: Option<i64>| (id, at, kind.to_string(), stars);
        assert_eq!(
            events(&conn),
            vec![
                e(a, 10, "heart", None),
                e(b, 10, "heart", None),
                e(b, 20, "stars", Some(2)),
                // A cleared rating shows none.
                e(b, 30, "stars", Some(0)),
                // The undo hands the track back to its file's four stars.
                e(b, 40, "stars", Some(4)),
                e(a, 50, "unheart", None),
                e(b, 50, "unheart", None),
            ],
            "an unchanged write logs nothing"
        );
    }

    #[test]
    fn a_rating_equal_to_the_file_logs_no_event() {
        let conn = db::open_in_memory().unwrap();
        let a = insert_track(&conn, "/m/a.mp3");
        conn.execute("UPDATE tracks SET raw_rating = 4 WHERE id = ?1", params![a])
            .unwrap();

        let set = set_stars(&conn, &[a], 4, 10).unwrap();
        assert_eq!(set[0].after.stars, Some(4), "the explicit rating is stored");
        restore_ratings(&conn, &set, 20).unwrap();
        set_stars(&conn, &[a], 3, 30).unwrap();

        assert_eq!(
            events(&conn),
            vec![(a, 30, "stars".to_string(), Some(3))],
            "only a change of the shown stars logs"
        );
    }

    #[test]
    fn restore_skips_a_track_no_longer_indexed() {
        let conn = db::open_in_memory().unwrap();
        let id = insert_track(&conn, "/m/a.mp3");
        let priors = set_stars(&conn, &[id], 4, 10).unwrap();
        conn.execute("DELETE FROM tracks WHERE id = ?1", params![id])
            .unwrap();

        assert!(restore_ratings(&conn, &priors, 20).unwrap().is_empty());
        assert_eq!(row_count(&conn), 0);
    }

    #[test]
    fn deleting_a_track_cascades_its_rating() {
        let conn = db::open_in_memory().unwrap();
        let id = insert_track(&conn, "/m/a.mp3");
        set_stars(&conn, &[id], 4, 10).unwrap();
        set_favourite(&conn, &[id], true, 10).unwrap();

        conn.execute("DELETE FROM tracks WHERE id = ?1", params![id])
            .unwrap();

        assert_eq!(row_count(&conn), 0);
    }

    #[test]
    fn track_rating_resolves_for_one_surface() {
        let conn = db::open_in_memory().unwrap();
        let from_file = insert_track(&conn, "/m/a.mp3");
        let user = insert_track(&conn, "/m/b.mp3");
        let gone = insert_track(&conn, "/m/c.mp3");
        conn.execute(
            "UPDATE tracks SET raw_rating = 4 WHERE id IN (?1, ?2)",
            params![from_file, user],
        )
        .unwrap();
        set_stars(&conn, &[user], 2, 10).unwrap();
        set_favourite(&conn, &[user, gone], true, 10).unwrap();
        conn.execute(
            "UPDATE tracks SET missing_at = 5 WHERE id = ?1",
            params![gone],
        )
        .unwrap();

        let read = |id| track_rating(&conn, id).unwrap();
        let shape = |r: TrackRating| (r.stars, r.from_file, r.favourite, r.unratable);
        assert_eq!(shape(read(from_file)), (4, true, false, None));
        assert_eq!(shape(read(user)), (2, false, true, None));
        assert_eq!(
            shape(read(gone)),
            (0, false, true, Some(Unratable::Missing))
        );
    }

    #[test]
    fn track_rating_says_missing_for_a_flagged_gone_row() {
        let conn = db::open_in_memory().unwrap();
        let id = insert_track(&conn, "/m/a.mp3");
        conn.execute(
            "UPDATE tracks SET missing_at = 5 WHERE id = ?1",
            params![id],
        )
        .unwrap();
        assert_eq!(
            track_rating(&conn, id).unwrap().unratable,
            Some(Unratable::Missing)
        );
    }

    #[test]
    fn track_rating_says_not_in_library_without_a_row_or_a_positive_id() {
        let conn = db::open_in_memory().unwrap();
        let id = insert_track(&conn, "/m/a.mp3");
        conn.execute("DELETE FROM tracks WHERE id = ?1", params![id])
            .unwrap();
        for absent in [id, 999, 0, -7] {
            assert_eq!(
                track_rating(&conn, absent).unwrap().unratable,
                Some(Unratable::NotInLibrary)
            );
        }
    }
}
