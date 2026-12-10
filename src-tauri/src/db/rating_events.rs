/*
 * The rating history: one `rating_events` row per heart, un-heart and star change the user makes. A
 * stars event carries the stars the track shows after the change, the file's own rating when the
 * user's is gone, and 0 for none. Only the user's writes and their undo log here, in the same
 * transaction as the row they change; a merge, a restore point and a tag read are not user actions and
 * log nothing.
 */

// -- Library Imports --
use rusqlite::{params, Connection, OptionalExtension};

// -- Local Imports --
use super::ratings::resolved_stars;
use crate::dto::{RatingField, RatingRow};

/// Logs what changed in `field` from `before` to `after`, at `at`. Nothing when what the track shows is
/// unchanged: a heart kept, or stars that resolve the same, as an explicit rating equal to the file's.
pub(super) fn append_event(
    conn: &Connection,
    field: RatingField,
    before: &RatingRow,
    after: &RatingRow,
    at: i64,
) -> rusqlite::Result<()> {
    let track_id = after.track_id;
    match field {
        RatingField::Favourite if before.favourite != after.favourite => {
            let kind = if after.favourite { "heart" } else { "unheart" };
            conn.prepare_cached(
                "INSERT INTO rating_events (track_id, at, kind) VALUES (?1, ?2, ?3)",
            )?
            .execute(params![track_id, at, kind])?;
        }
        RatingField::Stars if before.stars != after.stars => {
            let raw: Option<i64> = conn
                .query_row(
                    "SELECT raw_rating FROM tracks WHERE id = ?1",
                    params![track_id],
                    |r| r.get(0),
                )
                .optional()?
                .flatten();
            let shown = resolved_stars(after.stars, raw);
            if shown == resolved_stars(before.stars, raw) {
                return Ok(());
            }
            let shown = shown.unwrap_or(0);
            conn.prepare_cached(
                "INSERT INTO rating_events (track_id, at, kind, stars) VALUES (?1, ?2, 'stars', ?3)",
            )?
            .execute(params![track_id, at, shown])?;
        }
        _ => {}
    }
    Ok(())
}
