/*
 * The album notes store: one `album_notes` row per album the user wrote a note on, kept apart from the
 * `albums` row so the organization load, the export and its ledger never read the text. A note lives in
 * the app only and never reaches a file. The body is stored trimmed; a blank one is no row.
 */

// -- Library Imports --
use rusqlite::{params, Connection, OptionalExtension};

// -- Type Imports --
use crate::dto::AlbumNote;

/// The longest note, in characters.
pub const MAX_NOTE_CHARS: usize = 500;

/// The album's note, None when it has none.
pub fn album_note(conn: &Connection, album_id: i64) -> rusqlite::Result<Option<AlbumNote>> {
    conn.query_row(
        "SELECT album_id, body, updated_at FROM album_notes WHERE album_id = ?1",
        params![album_id],
        |r| {
            Ok(AlbumNote {
                album_id: r.get(0)?,
                body: r.get(1)?,
                updated_at: r.get(2)?,
            })
        },
    )
    .optional()
}

/// Writes the album's note, trimmed and stamped `now`, and returns it as stored. A None, empty or
/// whitespace body clears the note and returns None. Errors on an unknown album or a body past
/// `MAX_NOTE_CHARS` after the trim, leaving the stored note as it was.
pub fn set_album_note(
    conn: &Connection,
    album_id: i64,
    body: Option<&str>,
    now: i64,
) -> Result<Option<AlbumNote>, String> {
    let known: bool = conn
        .query_row(
            "SELECT EXISTS (SELECT 1 FROM albums WHERE id = ?1)",
            params![album_id],
            |r| r.get(0),
        )
        .map_err(|e| e.to_string())?;
    if !known {
        return Err(format!("album {album_id} does not exist"));
    }
    let body = body.map(str::trim).unwrap_or("");
    if body.is_empty() {
        clear_album_note(conn, album_id).map_err(|e| e.to_string())?;
        return Ok(None);
    }
    if body.chars().count() > MAX_NOTE_CHARS {
        return Err(format!("a note is at most {MAX_NOTE_CHARS} characters"));
    }
    conn.execute(
        "INSERT INTO album_notes (album_id, body, updated_at) VALUES (?1, ?2, ?3)
         ON CONFLICT (album_id) DO UPDATE SET body = excluded.body, updated_at = excluded.updated_at",
        params![album_id, body, now],
    )
    .map_err(|e| e.to_string())?;
    Ok(Some(AlbumNote {
        album_id,
        body: body.to_string(),
        updated_at: now,
    }))
}

/// Deletes the album's note. An album with none is a no-op.
pub fn clear_album_note(conn: &Connection, album_id: i64) -> rusqlite::Result<()> {
    conn.execute(
        "DELETE FROM album_notes WHERE album_id = ?1",
        params![album_id],
    )?;
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::db;

    fn library() -> Connection {
        let conn = db::open_in_memory().unwrap();
        conn.execute_batch(
            "INSERT INTO albums (id, title, created_at, updated_at) VALUES (1, 'Record', 1, 1), (2, 'Other', 1, 1);",
        )
        .unwrap();
        conn
    }

    #[test]
    fn a_note_is_stored_trimmed_and_read_back() {
        let conn = library();
        let saved = set_album_note(&conn, 1, Some("  Rainy Sunday.\nSide B.  "), 10).unwrap();
        let expected = AlbumNote {
            album_id: 1,
            body: "Rainy Sunday.\nSide B.".to_string(),
            updated_at: 10,
        };
        assert_eq!(saved.as_ref(), Some(&expected));
        assert_eq!(album_note(&conn, 1).unwrap(), Some(expected));
        assert_eq!(album_note(&conn, 2).unwrap(), None);
    }

    #[test]
    fn a_second_save_replaces_the_note() {
        let conn = library();
        set_album_note(&conn, 1, Some("First"), 10).unwrap();
        set_album_note(&conn, 1, Some("Second"), 20).unwrap();
        let note = album_note(&conn, 1).unwrap().unwrap();
        assert_eq!((note.body.as_str(), note.updated_at), ("Second", 20));
    }

    #[test]
    fn a_blank_or_whitespace_body_deletes_the_note() {
        let conn = library();
        for blank in [None, Some(""), Some("  \n\t ")] {
            set_album_note(&conn, 1, Some("Kept"), 10).unwrap();
            assert_eq!(set_album_note(&conn, 1, blank, 20).unwrap(), None);
            assert_eq!(album_note(&conn, 1).unwrap(), None, "{blank:?} clears");
        }
        clear_album_note(&conn, 2).unwrap();
    }

    #[test]
    fn five_hundred_characters_pass_and_more_are_refused() {
        let conn = library();
        let full = "\u{e9}".repeat(MAX_NOTE_CHARS);
        assert!(set_album_note(&conn, 1, Some(&full), 10).unwrap().is_some());

        let long = "x".repeat(MAX_NOTE_CHARS + 1);
        assert!(set_album_note(&conn, 1, Some(&long), 20).is_err());
        assert_eq!(
            album_note(&conn, 1).unwrap().map(|n| n.body),
            Some(full),
            "a refused save leaves the note as it was"
        );
        let padded = format!("  {}  ", "x".repeat(MAX_NOTE_CHARS));
        assert!(
            set_album_note(&conn, 2, Some(&padded), 30).is_ok(),
            "the trim comes first"
        );
    }

    #[test]
    fn an_unknown_album_is_refused() {
        let conn = library();
        assert!(set_album_note(&conn, 99, Some("Note"), 10).is_err());
        assert!(set_album_note(&conn, 99, None, 10).is_err());
    }

    #[test]
    fn deleting_an_album_deletes_its_note() {
        let mut conn = library();
        set_album_note(&conn, 1, Some("Gone"), 10).unwrap();
        set_album_note(&conn, 2, Some("Stays"), 10).unwrap();
        db::delete_album(&mut conn, 1).unwrap();
        assert_eq!(album_note(&conn, 1).unwrap(), None);
        assert!(album_note(&conn, 2).unwrap().is_some());
    }
}
