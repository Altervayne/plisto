/*
 * The dismissed album-twin set: pairs of plain albums the user said are not the same album, stored once
 * as (lower id, higher id). A dismissal names plain albums only; a single or an unknown id never enters
 * a pair. Both album FKs cascade, so a deleted album takes its pairs with it, and a merge records the
 * rows it is about to lose so its undo can put them back.
 */

// -- Library Imports --
use std::collections::BTreeMap;

use rusqlite::{params, Connection, OptionalExtension};

// -- Local Imports --
use super::ALBUM_KIND;
use crate::dto::{AlbumPair, AlbumTwinDismissal};

/// Every pair among `album_ids`, lower id first, each once; self pairs and repeats drop out.
pub(super) fn album_pairs(album_ids: &[i64]) -> Vec<AlbumPair> {
    let mut ids = album_ids.to_vec();
    ids.sort_unstable();
    ids.dedup();
    let mut pairs = Vec::with_capacity(ids.len() * ids.len().saturating_sub(1) / 2);
    for (i, &album_lo) in ids.iter().enumerate() {
        for &album_hi in &ids[i + 1..] {
            pairs.push(AlbumPair { album_lo, album_hi });
        }
    }
    pairs
}

/// Marks every pair among the plain albums of `album_ids` as not twins, in one transaction. Singles
/// and unknown ids are skipped, and a pair already dismissed keeps its original stamp.
pub fn dismiss_album_twins(
    conn: &mut Connection,
    album_ids: &[i64],
    now: i64,
) -> rusqlite::Result<()> {
    let tx = conn.transaction()?;
    let mut plain = Vec::with_capacity(album_ids.len());
    {
        let mut kind = tx.prepare("SELECT kind FROM albums WHERE id = ?1")?;
        for &id in album_ids {
            let found: Option<String> = kind.query_row(params![id], |r| r.get(0)).optional()?;
            if found.as_deref() == Some(ALBUM_KIND) {
                plain.push(id);
            }
        }
        let mut insert = tx.prepare(
            "INSERT OR IGNORE INTO album_twin_dismissals (album_lo, album_hi, dismissed_at)
             VALUES (?1, ?2, ?3)",
        )?;
        for pair in album_pairs(&plain) {
            insert.execute(params![pair.album_lo, pair.album_hi, now])?;
        }
    }
    tx.commit()
}

/// Clears every dismissed pair among `album_ids`, in one transaction.
pub fn undismiss_album_twins(conn: &mut Connection, album_ids: &[i64]) -> rusqlite::Result<()> {
    let tx = conn.transaction()?;
    {
        let mut delete =
            tx.prepare("DELETE FROM album_twin_dismissals WHERE album_lo = ?1 AND album_hi = ?2")?;
        for pair in album_pairs(album_ids) {
            delete.execute(params![pair.album_lo, pair.album_hi])?;
        }
    }
    tx.commit()
}

/// Every dismissed pair, ordered by lower then higher id.
pub fn list_album_twin_dismissals(conn: &Connection) -> rusqlite::Result<Vec<AlbumPair>> {
    let mut stmt = conn.prepare(
        "SELECT album_lo, album_hi FROM album_twin_dismissals ORDER BY album_lo, album_hi",
    )?;
    let rows = stmt
        .query_map([], |r| {
            Ok(AlbumPair {
                album_lo: r.get(0)?,
                album_hi: r.get(1)?,
            })
        })?
        .collect::<rusqlite::Result<Vec<_>>>()?;
    Ok(rows)
}

/// Every whole row naming any of `album_ids` on either side, each once, ordered by lower then higher
/// id: the rows deleting those albums would cascade away.
#[allow(dead_code)]
pub(super) fn dismissal_rows_touching(
    conn: &Connection,
    album_ids: &[i64],
) -> rusqlite::Result<Vec<AlbumTwinDismissal>> {
    let mut stmt = conn.prepare(
        "SELECT album_lo, album_hi, dismissed_at FROM album_twin_dismissals
         WHERE album_lo = ?1 OR album_hi = ?1",
    )?;
    let mut rows = BTreeMap::new();
    for &id in album_ids {
        let found = stmt.query_map(params![id], |r| {
            Ok(AlbumTwinDismissal {
                album_lo: r.get(0)?,
                album_hi: r.get(1)?,
                dismissed_at: r.get(2)?,
            })
        })?;
        for row in found {
            let row = row?;
            rows.insert((row.album_lo, row.album_hi), row);
        }
    }
    Ok(rows.into_values().collect())
}

/// Puts back each row whose two albums both exist, with its own stamp. A row already present is
/// left as it is, and one naming a missing album is skipped.
#[allow(dead_code)]
pub(super) fn reinsert_dismissals(
    conn: &Connection,
    rows: &[AlbumTwinDismissal],
) -> rusqlite::Result<()> {
    let mut insert = conn.prepare(
        "INSERT OR IGNORE INTO album_twin_dismissals (album_lo, album_hi, dismissed_at)
         SELECT ?1, ?2, ?3
         WHERE EXISTS (SELECT 1 FROM albums WHERE id = ?1)
           AND EXISTS (SELECT 1 FROM albums WHERE id = ?2)",
    )?;
    for row in rows {
        insert.execute(params![row.album_lo, row.album_hi, row.dismissed_at])?;
    }
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::db;
    use crate::db::SINGLE_KIND;

    fn insert_album(conn: &Connection, kind: &str) -> i64 {
        conn.execute(
            "INSERT INTO albums (title, kind, created_at, updated_at) VALUES ('Record', ?1, 1, 1)",
            params![kind],
        )
        .unwrap();
        conn.last_insert_rowid()
    }

    fn pair(album_lo: i64, album_hi: i64) -> AlbumPair {
        AlbumPair { album_lo, album_hi }
    }

    fn row(album_lo: i64, album_hi: i64, dismissed_at: i64) -> AlbumTwinDismissal {
        AlbumTwinDismissal {
            album_lo,
            album_hi,
            dismissed_at,
        }
    }

    fn stamp(conn: &Connection, album_lo: i64, album_hi: i64) -> i64 {
        conn.query_row(
            "SELECT dismissed_at FROM album_twin_dismissals WHERE album_lo = ?1 AND album_hi = ?2",
            params![album_lo, album_hi],
            |r| r.get(0),
        )
        .unwrap()
    }

    #[test]
    fn pairs_are_canonical_whatever_the_input_order() {
        assert_eq!(album_pairs(&[3, 1]), vec![pair(1, 3)]);
        assert_eq!(album_pairs(&[5, 5]), vec![]);
        assert_eq!(album_pairs(&[7]), vec![]);
        assert_eq!(
            album_pairs(&[3, 1, 2, 3, 1]),
            vec![pair(1, 2), pair(1, 3), pair(2, 3)]
        );
    }

    #[test]
    fn dismiss_and_undismiss_round_trip_and_a_repeat_keeps_the_first_stamp() {
        let mut conn = db::open_in_memory().unwrap();
        let a = insert_album(&conn, ALBUM_KIND);
        let b = insert_album(&conn, ALBUM_KIND);

        dismiss_album_twins(&mut conn, &[b, a], 10).unwrap();
        dismiss_album_twins(&mut conn, &[a, b], 20).unwrap();
        assert_eq!(list_album_twin_dismissals(&conn).unwrap(), vec![pair(a, b)]);
        assert_eq!(stamp(&conn, a, b), 10, "a repeat keeps the first stamp");

        undismiss_album_twins(&mut conn, &[b, a]).unwrap();
        assert_eq!(list_album_twin_dismissals(&conn).unwrap(), vec![]);
    }

    #[test]
    fn three_albums_write_three_pairs() {
        let mut conn = db::open_in_memory().unwrap();
        let a = insert_album(&conn, ALBUM_KIND);
        let b = insert_album(&conn, ALBUM_KIND);
        let c = insert_album(&conn, ALBUM_KIND);

        dismiss_album_twins(&mut conn, &[c, a, b, a], 10).unwrap();

        assert_eq!(
            list_album_twin_dismissals(&conn).unwrap(),
            vec![pair(a, b), pair(a, c), pair(b, c)]
        );
    }

    #[test]
    fn a_single_or_an_unknown_id_is_skipped() {
        let mut conn = db::open_in_memory().unwrap();
        let a = insert_album(&conn, ALBUM_KIND);
        let b = insert_album(&conn, ALBUM_KIND);
        let single = insert_album(&conn, SINGLE_KIND);

        dismiss_album_twins(&mut conn, &[a, single, b, 999], 10).unwrap();
        assert_eq!(list_album_twin_dismissals(&conn).unwrap(), vec![pair(a, b)]);

        dismiss_album_twins(&mut conn, &[a, 999], 10).unwrap();
        dismiss_album_twins(&mut conn, &[single, b], 10).unwrap();
        assert_eq!(list_album_twin_dismissals(&conn).unwrap(), vec![pair(a, b)]);
    }

    #[test]
    fn deleting_an_album_cascades_its_pairs() {
        let mut conn = db::open_in_memory().unwrap();
        let a = insert_album(&conn, ALBUM_KIND);
        let b = insert_album(&conn, ALBUM_KIND);
        let c = insert_album(&conn, ALBUM_KIND);
        dismiss_album_twins(&mut conn, &[a, b, c], 10).unwrap();

        conn.execute("DELETE FROM albums WHERE id = ?1", params![b])
            .unwrap();

        assert_eq!(list_album_twin_dismissals(&conn).unwrap(), vec![pair(a, c)]);
    }

    #[test]
    fn rows_touching_an_album_come_back_once_with_their_stamps() {
        let mut conn = db::open_in_memory().unwrap();
        let a = insert_album(&conn, ALBUM_KIND);
        let b = insert_album(&conn, ALBUM_KIND);
        let c = insert_album(&conn, ALBUM_KIND);
        let d = insert_album(&conn, ALBUM_KIND);
        dismiss_album_twins(&mut conn, &[a, b], 10).unwrap();
        dismiss_album_twins(&mut conn, &[b, c], 20).unwrap();
        dismiss_album_twins(&mut conn, &[c, d], 30).unwrap();

        assert_eq!(
            dismissal_rows_touching(&conn, &[b, a, b]).unwrap(),
            vec![row(a, b, 10), row(b, c, 20)]
        );
        assert_eq!(dismissal_rows_touching(&conn, &[999]).unwrap(), vec![]);
    }

    #[test]
    fn reinserted_rows_keep_their_stamps_and_skip_a_missing_album() {
        let mut conn = db::open_in_memory().unwrap();
        let a = insert_album(&conn, ALBUM_KIND);
        let b = insert_album(&conn, ALBUM_KIND);
        let c = insert_album(&conn, ALBUM_KIND);
        dismiss_album_twins(&mut conn, &[a, c], 5).unwrap();
        let rows = vec![row(a, b, 10), row(a, c, 20), row(b, 999, 30)];

        reinsert_dismissals(&conn, &rows).unwrap();

        assert_eq!(
            list_album_twin_dismissals(&conn).unwrap(),
            vec![pair(a, b), pair(a, c)]
        );
        assert_eq!(stamp(&conn, a, b), 10);
        assert_eq!(
            stamp(&conn, a, c),
            5,
            "a row already present is left as it is"
        );
    }
}
