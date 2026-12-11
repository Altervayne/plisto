/*
 * Cover bindings across targets: an album, a playlist, a set of tracks or a folder, each bound to one
 * manifest cover or to none. A library cover may stand over the user's own bound cover, which is kept in
 * `cover_kept_art` so it can be shown again; any other bind or clear drops that row in the same
 * transaction. `library_covers` names the library cover a rendered manifest row was drawn from.
 */

// -- Library Imports --
use rusqlite::{params, Connection, OptionalExtension};

// -- Local Imports --
use super::{
    remove_album_cover, remove_folder_cover, remove_playlist_cover, set_album_cover,
    set_folder_cover, set_playlist_cover,
};
use crate::dto::CoverTarget;
use crate::normalize::normalize_path_key;

/// The longest library cover id accepted, in bytes.
const MAX_LIBRARY_ID_BYTES: usize = 64;

/// What a library cover was rendered from.
pub struct LibraryCoverMeta {
    pub library_id: String,
    pub seed: String,
    pub title: String,
    pub draw_version: i64,
}

/// A target's current binding: the bound cover and its stored source kind, and the kept-art cover
/// when the binding is a library cover.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct CoverBinding {
    pub cover_id: i64,
    pub source_kind: String,
    pub kept_art_id: Option<i64>,
}

/// A library cover id is 1 to 64 bytes of lowercase letters, digits and hyphens.
pub fn valid_library_id(id: &str) -> bool {
    (1..=MAX_LIBRARY_ID_BYTES).contains(&id.len())
        && id
            .bytes()
            .all(|b| b.is_ascii_lowercase() || b.is_ascii_digit() || b == b'-')
}

/// Records what the manifest row `cover_id` was rendered from. A row already described keeps its
/// first record, since identical bytes come from an identical render.
pub fn insert_library_cover(
    conn: &Connection,
    cover_id: i64,
    meta: &LibraryCoverMeta,
    created_at: i64,
) -> rusqlite::Result<()> {
    conn.execute(
        "INSERT INTO library_covers (cover_id, library_id, seed, title, draw_version, created_at)
         VALUES (?1, ?2, ?3, ?4, ?5, ?6)
         ON CONFLICT(cover_id) DO NOTHING",
        params![
            cover_id,
            meta.library_id,
            meta.seed,
            meta.title,
            meta.draw_version,
            created_at
        ],
    )?;
    Ok(())
}

/// The library cover id a manifest row was rendered from, None for any other row.
pub fn library_cover_id(conn: &Connection, cover_id: i64) -> rusqlite::Result<Option<String>> {
    conn.query_row(
        "SELECT library_id FROM library_covers WHERE cover_id = ?1",
        params![cover_id],
        |r| r.get(0),
    )
    .optional()
}

/// Binds `cover_id` to every item of `target`, or clears the binding with None, in one transaction.
/// `kept_art_id` is the user's own cover to keep behind a library cover; it is refused with any other
/// binding, and every bind without it drops the target's kept row. An album or playlist has its
/// `updated_at` bumped. Errors on an unknown target or cover.
pub fn set_cover_binding(
    conn: &mut Connection,
    target: &CoverTarget,
    cover_id: Option<i64>,
    kept_art_id: Option<i64>,
    now: i64,
) -> Result<(), String> {
    let tx = conn.transaction().map_err(|e| e.to_string())?;
    check_binding(&tx, cover_id, kept_art_id)?;
    check_target(&tx, target)?;
    write_binding(&tx, target, cover_id, now).map_err(|e| e.to_string())?;
    if let Some(kept) = kept_art_id {
        write_kept_art(&tx, target, kept, now).map_err(|e| e.to_string())?;
    }
    tx.commit().map_err(|e| e.to_string())
}

/// The binding of `target`, None when nothing is bound. For a set of tracks, the first track's.
pub fn cover_binding(
    conn: &Connection,
    target: &CoverTarget,
) -> rusqlite::Result<Option<CoverBinding>> {
    let bound: Option<Option<i64>> = match target {
        CoverTarget::Album { id } => conn
            .query_row(
                "SELECT cover_id FROM albums WHERE id = ?1",
                params![id],
                |r| r.get(0),
            )
            .optional()?,
        CoverTarget::Playlist { id } => conn
            .query_row(
                "SELECT cover_id FROM playlists WHERE id = ?1",
                params![id],
                |r| r.get(0),
            )
            .optional()?,
        CoverTarget::Tracks { ids } => match ids.first() {
            Some(id) => Some(
                conn.query_row(
                    "SELECT cover_id FROM track_covers WHERE track_id = ?1",
                    params![id],
                    |r| r.get(0),
                )
                .optional()?,
            ),
            None => None,
        },
        CoverTarget::Folder { path } => Some(
            conn.query_row(
                "SELECT cover_id FROM folder_covers WHERE folder_path = ?1",
                params![normalize_path_key(path)],
                |r| r.get(0),
            )
            .optional()?,
        ),
    };
    let Some(cover_id) = bound.flatten() else {
        return Ok(None);
    };
    let Some(source_kind) = source_kind(conn, cover_id)? else {
        return Ok(None);
    };
    let kept_art_id = if source_kind == "library" {
        kept_art_of(conn, target)?
    } else {
        None
    };
    Ok(Some(CoverBinding {
        cover_id,
        source_kind,
        kept_art_id,
    }))
}

/// Drops the kept-art row whose `column` (`album_id`, `playlist_id`, `track_id` or `folder_path`)
/// holds `value`. Every bind and clear of a target calls this before a kept row is written again.
pub(super) fn drop_kept_art(
    conn: &Connection,
    column: &str,
    value: &dyn rusqlite::ToSql,
) -> rusqlite::Result<()> {
    conn.execute(
        &format!("DELETE FROM cover_kept_art WHERE {column} = ?1"),
        params![value],
    )?;
    Ok(())
}

/// Moves a folder's kept-art row from the folded key `from` to `to`, replacing any row already at `to`,
/// as a folder cover moves with its folder.
pub(super) fn move_folder_kept_art(
    conn: &Connection,
    from: &str,
    to: &str,
) -> rusqlite::Result<()> {
    conn.execute(
        "DELETE FROM cover_kept_art WHERE folder_path = ?1",
        params![to],
    )?;
    conn.execute(
        "UPDATE cover_kept_art SET folder_path = ?1 WHERE folder_path = ?2",
        params![to, from],
    )?;
    Ok(())
}

// Refuses an unknown cover, and a kept cover unless a library cover is bound over a non-library one.
fn check_binding(
    conn: &Connection,
    cover_id: Option<i64>,
    kept_art_id: Option<i64>,
) -> Result<(), String> {
    let kind = |id: i64| -> Result<String, String> {
        source_kind(conn, id)
            .map_err(|e| e.to_string())?
            .ok_or_else(|| "cover not found".to_string())
    };
    let bound = cover_id.map(kind).transpose()?;
    if let Some(kept) = kept_art_id {
        if bound.as_deref() != Some("library") {
            return Err("only a library cover keeps art behind it".to_string());
        }
        if kind(kept)? == "library" {
            return Err("kept art must be the user's own cover".to_string());
        }
    }
    Ok(())
}

// Refuses a target with no item, or with an item that does not exist.
fn check_target(conn: &Connection, target: &CoverTarget) -> Result<(), String> {
    let exists = |sql: &str, id: i64| -> Result<bool, String> {
        conn.query_row(sql, params![id], |_| Ok(()))
            .optional()
            .map(|row| row.is_some())
            .map_err(|e| e.to_string())
    };
    let found = match target {
        CoverTarget::Album { id } => exists("SELECT 1 FROM albums WHERE id = ?1", *id)?,
        CoverTarget::Playlist { id } => exists("SELECT 1 FROM playlists WHERE id = ?1", *id)?,
        CoverTarget::Tracks { ids } => {
            let mut all = !ids.is_empty();
            for id in ids {
                all = all && exists("SELECT 1 FROM tracks WHERE id = ?1", *id)?;
            }
            all
        }
        CoverTarget::Folder { path } => !path.trim().is_empty(),
    };
    if found {
        Ok(())
    } else {
        Err("cover target not found".to_string())
    }
}

// Writes the binding through the per-target writers, each of which drops the kept-art row.
fn write_binding(
    conn: &Connection,
    target: &CoverTarget,
    cover_id: Option<i64>,
    now: i64,
) -> rusqlite::Result<()> {
    match (target, cover_id) {
        (CoverTarget::Album { id }, Some(cover)) => set_album_cover(conn, *id, cover, now),
        (CoverTarget::Album { id }, None) => remove_album_cover(conn, *id, now),
        (CoverTarget::Playlist { id }, Some(cover)) => set_playlist_cover(conn, *id, cover, now),
        (CoverTarget::Playlist { id }, None) => remove_playlist_cover(conn, *id, now),
        (CoverTarget::Tracks { ids }, cover) => {
            for id in ids {
                drop_kept_art(conn, "track_id", id)?;
                match cover {
                    Some(cover) => conn.execute(
                        "INSERT INTO track_covers (track_id, cover_id, created_at)
                         VALUES (?1, ?2, ?3)
                         ON CONFLICT(track_id) DO UPDATE SET
                            cover_id = excluded.cover_id,
                            created_at = excluded.created_at",
                        params![id, cover, now],
                    )?,
                    None => {
                        conn.execute("DELETE FROM track_covers WHERE track_id = ?1", params![id])?
                    }
                };
            }
            Ok(())
        }
        (CoverTarget::Folder { path }, Some(cover)) => {
            set_folder_cover(conn, &normalize_path_key(path), cover, now)
        }
        (CoverTarget::Folder { path }, None) => {
            remove_folder_cover(conn, &normalize_path_key(path))
        }
    }
}

// Keeps `cover_id` behind the library cover of each item of `target`, replacing any kept row.
fn write_kept_art(
    conn: &Connection,
    target: &CoverTarget,
    cover_id: i64,
    now: i64,
) -> rusqlite::Result<()> {
    let upsert = |column: &str, value: &dyn rusqlite::ToSql| {
        conn.execute(
            &format!(
                "INSERT INTO cover_kept_art ({column}, cover_id, kept_at) VALUES (?1, ?2, ?3)
                 ON CONFLICT({column}) DO UPDATE SET
                    cover_id = excluded.cover_id,
                    kept_at = excluded.kept_at"
            ),
            params![value, cover_id, now],
        )
        .map(|_| ())
    };
    match target {
        CoverTarget::Album { id } => upsert("album_id", id),
        CoverTarget::Playlist { id } => upsert("playlist_id", id),
        CoverTarget::Tracks { ids } => ids.iter().try_for_each(|id| upsert("track_id", id)),
        CoverTarget::Folder { path } => upsert("folder_path", &normalize_path_key(path)),
    }
}

// The kept-art cover of `target`, for a set of tracks the first track's.
fn kept_art_of(conn: &Connection, target: &CoverTarget) -> rusqlite::Result<Option<i64>> {
    let (column, value): (&str, Box<dyn rusqlite::ToSql>) = match target {
        CoverTarget::Album { id } => ("album_id", Box::new(*id)),
        CoverTarget::Playlist { id } => ("playlist_id", Box::new(*id)),
        CoverTarget::Tracks { ids } => match ids.first() {
            Some(id) => ("track_id", Box::new(*id)),
            None => return Ok(None),
        },
        CoverTarget::Folder { path } => ("folder_path", Box::new(normalize_path_key(path))),
    };
    conn.query_row(
        &format!("SELECT cover_id FROM cover_kept_art WHERE {column} = ?1"),
        params![value],
        |r| r.get(0),
    )
    .optional()
}

// The stored source kind of a manifest row, None when the row is absent.
fn source_kind(conn: &Connection, cover_id: i64) -> rusqlite::Result<Option<String>> {
    conn.query_row(
        "SELECT source_kind FROM covers WHERE id = ?1",
        params![cover_id],
        |r| r.get(0),
    )
    .optional()
}

#[cfg(test)]
mod tests;
