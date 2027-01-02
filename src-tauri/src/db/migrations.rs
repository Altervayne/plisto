/*
 * The schema migration runner, keyed on PRAGMA user_version. Each step bumps the version once
 * its statements land, so migrate() is idempotent: an already-current DB runs nothing. Steps are
 * additive - columns and tables are added - save for the deliberate retirement of a dead column
 * once nothing reads it (v8), the per-disc renumbering repair (v14) and the `playlist_tracks` and
 * `file_write_batches` rebuilds (v22, v24), which all still preserve every row. So a running index
 * survives an upgrade with its rows intact.
 */

// -- Library Imports --
use std::path::Path;
use std::time::Instant;

use rusqlite::{Connection, Transaction, TransactionBehavior};

// The latest schema version. user_version below this triggers the migrations up to it.
const LATEST_VERSION: i64 = 32;

// Version 1: the sole `tracks` table plus a single-row `meta` holding the active workspace.
// No tag-column indexes; UNIQUE(source_path) is the only one and doubles as the upsert key.
const MIGRATION_V1: &str = "
CREATE TABLE tracks (
    id               INTEGER PRIMARY KEY,
    source_path      TEXT NOT NULL UNIQUE,
    filename         TEXT NOT NULL,
    ext              TEXT NOT NULL,
    size_bytes       INTEGER NOT NULL,
    mtime            INTEGER NOT NULL,
    duration_secs    REAL,
    raw_title        TEXT,
    raw_artist       TEXT,
    raw_album        TEXT,
    raw_album_artist TEXT,
    raw_track_no     INTEGER,
    raw_disc_no      INTEGER,
    raw_year         INTEGER,
    raw_genre        TEXT,
    scanned_at       INTEGER NOT NULL
);

CREATE TABLE meta (
    id             INTEGER PRIMARY KEY CHECK (id = 1),
    workspace_root TEXT
);

INSERT INTO meta (id, workspace_root) VALUES (1, NULL);
";

// Version 2: album art. `has_embedded_cover` is tri-state and deliberately has no default -
// NULL marks a row the scan has not yet examined for art, and the widened re-read drains it to
// 0/1. `covers` is the content-addressed manifest keyed on the blake3 hash of the raw art
// bytes; thumbnail files derive from that hash, so no path column is kept. `folder_covers`
// holds the user's per-folder choice, written only on an explicit import.
const MIGRATION_V2: &str = "
ALTER TABLE tracks ADD COLUMN has_embedded_cover INTEGER;

CREATE TABLE covers (
    id           INTEGER PRIMARY KEY,
    content_hash TEXT NOT NULL UNIQUE,
    source_kind  TEXT NOT NULL,
    origin_path  TEXT,
    width        INTEGER NOT NULL,
    height       INTEGER NOT NULL,
    byte_len     INTEGER NOT NULL,
    created_at   INTEGER NOT NULL
);

CREATE TABLE folder_covers (
    folder_path TEXT PRIMARY KEY,
    cover_id    INTEGER NOT NULL REFERENCES covers(id),
    set_at      INTEGER NOT NULL
);
";

// Version 3: albums and single-membership assignment. `missing_at` on tracks is NULL for a
// present file and a timestamp for a file gone since that scan; the ADD COLUMN NULL default is
// the true state of every existing row, so no drain is needed. `albums` metadata is all
// nullable (NULL = unset, resolved to a display default, never an empty string), with the cover
// reusing the content-hash `covers` manifest. `album_tracks` carries the per-track ordering and
// non-destructive overrides; UNIQUE(track_id) enforces that a track belongs to at most one
// album, and both foreign keys CASCADE so deleting an album drops its membership, not the tracks.
const MIGRATION_V3: &str = "
ALTER TABLE tracks ADD COLUMN missing_at INTEGER;

CREATE TABLE albums (
    id           INTEGER PRIMARY KEY,
    title        TEXT,
    album_artist TEXT,
    year         INTEGER,
    genre        TEXT,
    cover_id     INTEGER REFERENCES covers(id),
    created_at   INTEGER NOT NULL,
    updated_at   INTEGER NOT NULL
);

CREATE TABLE album_tracks (
    album_id        INTEGER NOT NULL REFERENCES albums(id) ON DELETE CASCADE,
    track_id        INTEGER NOT NULL REFERENCES tracks(id) ON DELETE CASCADE,
    track_no        INTEGER,
    disc_no         INTEGER,
    title_override  TEXT,
    artist_override TEXT,
    PRIMARY KEY (album_id, track_id),
    UNIQUE (track_id)
);
";

// Version 4: real-case display path and a key-value settings store. `source_path` is the
// case-folded dedup key and loses the path's real casing; `display_path` keeps it so folder
// names and full paths render correctly while identity stays on the folded key. It is NULL
// until a scan captures it, and the next scan drains legacy rows from the walk's real path -
// no tag re-read. `settings` is a small kv store for client prefs, so every future pref is a
// new key rather than a new migration.
const MIGRATION_V4: &str = "
ALTER TABLE tracks ADD COLUMN display_path TEXT;

CREATE TABLE settings (
    key   TEXT PRIMARY KEY,
    value TEXT NOT NULL
);
";

// Version 5: the album `kind`. A Single is an album-of-one with kind='single', a plain album is
// kind='album'; the two share every album column, override, and cover binding. DEFAULT 'album' is
// the true state of every existing row - each was a plain album before singles existed - so the
// ADD COLUMN backfills the whole table in place with no drain.
const MIGRATION_V5: &str = "
ALTER TABLE albums ADD COLUMN kind TEXT NOT NULL DEFAULT 'album';
";

// Version 6: the library of roots. `roots` holds each scanned folder; `root_key` is the folded
// identity (UNIQUE, so a re-add is idempotent) and `path` the real-case walk anchor and display,
// mirroring the source_path/display_path split. `tracks.root_id` stamps each track's origin once
// at index time, CASCADE so removing a root drops its tracks; the index keeps the per-root
// presence sweep to one predicate. The one prior workspace seeds the first root (root_key left
// NULL for the ASCII-safe Rust-side fill on load), and every existing track backfills to it - the
// true prior state, since a single workspace held them all. A NULL workspace seeds no root, which
// is the fresh-install onboarding state.
const MIGRATION_V6: &str = "
CREATE TABLE roots (
    id       INTEGER PRIMARY KEY,
    root_key TEXT UNIQUE,
    path     TEXT NOT NULL,
    added_at INTEGER NOT NULL
);

ALTER TABLE tracks ADD COLUMN root_id INTEGER REFERENCES roots(id) ON DELETE CASCADE;

CREATE INDEX idx_tracks_root ON tracks(root_id);

INSERT INTO roots (path, added_at)
SELECT workspace_root, strftime('%s', 'now') FROM meta
WHERE id = 1 AND workspace_root IS NOT NULL;

UPDATE tracks SET root_id = (SELECT id FROM roots LIMIT 1);
";

// Version 7: the per-track edit layer and a managed genre vocabulary. All three tables are new and
// nothing existing is touched - `albums.genre` and the `album_tracks` overrides stay in place and
// keep serving the read path until a later step retires them. `track_edits` is 1:1 with `tracks`,
// keyed on track_id alone and independent of album membership, so a loose track can carry edits and
// an edit survives an album move; an ABSENT row means a pristine track that falls through to its raw
// scan values, and every value column is nullable so a present row still means "no edit" per unset
// field. `genres.name` is the real-case display form and `name_key` the folded identity and UNIQUE
// dedup key - left NULL-free but filled by the Rust-side seed, never SQL lower(), which is ASCII-only
// and would break fold-parity on accented names (the same reason root_key is filled on load).
// `track_genres.position` is the deterministic 1..N display and export order, mirroring
// album_tracks.track_no. All three CASCADE from tracks(id)/genres(id) so deleting a root, track, or
// genre cleans up with no orphans (PRAGMA foreign_keys is already ON). The in-migration backfill
// carries the real user overrides forward into track_edits so no edit is lost; it needs no
// case-folding, so it is safe in raw SQL. album_tracks.disc_no is deliberately NOT migrated: every
// stored value is the hard-coded default 1, never a user edit, and materializing it would pollute
// the "a track_edits row means a real edit" meaning - disc resolves from track_edits.disc_no ??
// raw_disc_no later, so existing members keep their raw disc through that fallback. The album-level
// `albums.genre` values are seeded into the vocabulary Rust-side on load, not here, because folding
// each to its identity key needs the real Unicode case-fold that SQL lower() cannot do.
const MIGRATION_V7: &str = "
CREATE TABLE track_edits (
    track_id     INTEGER PRIMARY KEY REFERENCES tracks(id) ON DELETE CASCADE,
    title        TEXT,
    artist       TEXT,
    album        TEXT,
    album_artist TEXT,
    year         INTEGER,
    disc_no      INTEGER,
    updated_at   INTEGER NOT NULL
);

CREATE TABLE genres (
    id         INTEGER PRIMARY KEY,
    name       TEXT NOT NULL,
    name_key   TEXT NOT NULL UNIQUE,
    created_at INTEGER NOT NULL
);

CREATE TABLE track_genres (
    track_id  INTEGER NOT NULL REFERENCES tracks(id) ON DELETE CASCADE,
    genre_id  INTEGER NOT NULL REFERENCES genres(id) ON DELETE CASCADE,
    position  INTEGER NOT NULL,
    PRIMARY KEY (track_id, genre_id)
);

INSERT INTO track_edits (track_id, title, artist, updated_at)
SELECT track_id, title_override, artist_override, strftime('%s', 'now')
FROM album_tracks
WHERE title_override IS NOT NULL OR artist_override IS NOT NULL;
";

// Version 8: retires the now-dead album_tracks override columns. Since v7 all three have been written
// never and read never - the real title/artist overrides were backfilled into track_edits, and disc_no
// only ever held the hard-coded default 1 (disc resolves through track_edits.disc_no ?? raw_disc_no), so
// dropping them loses nothing. The membership row keeps album_id, track_id, and track_no. None of the
// three sit in the primary key, the UNIQUE, or any FK or index, so a plain DROP COLUMN is safe - the one
// deliberate exception to this file's otherwise additive history.
const MIGRATION_V8: &str = "
ALTER TABLE album_tracks DROP COLUMN title_override;
ALTER TABLE album_tracks DROP COLUMN artist_override;
ALTER TABLE album_tracks DROP COLUMN disc_no;
";

// Version 9: playlists, the one multi-membership container. A playlist is an ordered list of tracks
// where the SAME track may sit more than once, so a membership's identity is its slot - the
// `playlist_tracks.id` synthetic row - not its track_id. That is the deliberate break from albums and
// genres, which stay single-membership: there is no UNIQUE(track_id) and no UNIQUE(playlist_id,
// track_id) here, and `position` is a plain 1..N order that tolerates duplicates and gaps. Both
// foreign keys CASCADE, so deleting a playlist drops its slots and deleting a track (or its root)
// drops the slots that pointed at it while the playlist row stays. `name` is nullable like
// albums.title - NULL means unset, resolved to a display default in the frontend, never an empty
// string. The index keys the per-playlist ordered read to one predicate.
const MIGRATION_V9: &str = "
CREATE TABLE playlists (
    id         INTEGER PRIMARY KEY,
    name       TEXT,
    created_at INTEGER NOT NULL,
    updated_at INTEGER NOT NULL
);

CREATE TABLE playlist_tracks (
    id          INTEGER PRIMARY KEY,
    playlist_id INTEGER NOT NULL REFERENCES playlists(id) ON DELETE CASCADE,
    track_id    INTEGER NOT NULL REFERENCES tracks(id)    ON DELETE CASCADE,
    position    INTEGER NOT NULL
);

CREATE INDEX idx_playlist_tracks_playlist ON playlist_tracks(playlist_id, position);
";

// Version 10: playlist metadata. Two additive columns on `playlists`, both NULL for every existing
// row - the true prior state, since no playlist carried either before. `description` is free text,
// NULL meaning unset (resolved to a display default in the frontend, never an empty string).
// `cover_id` is the playlist's bound cover, reusing the content-hash `covers` manifest exactly as
// `albums.cover_id` does - a plain REFERENCES with no ON DELETE, matching the album binding, so the
// column carries the same shape the album cover already does. The ADD COLUMN keeps its implicit NULL
// default, which the REFERENCES clause requires. A playlist cover is only ever the one the user set:
// there is no member-track fallback the way an album's cover falls back to a member's art.
const MIGRATION_V10: &str = "
ALTER TABLE playlists ADD COLUMN description TEXT;
ALTER TABLE playlists ADD COLUMN cover_id INTEGER REFERENCES covers(id);
";

// Version 11: the per-membership keep-own-cover flag. One additive column on `album_tracks`, DEFAULT
// 0 for every existing row - the true prior state, since every member took the container cover before
// the flag existed. A 1 opts one membership out: the export embeds that track's own embedded or
// adjacent art instead of the album's, falling back to the container cover when the track has none.
// The ADD COLUMN backfills the whole table in place with no drain, the same shape albums.kind took.
const MIGRATION_V11: &str = "
ALTER TABLE album_tracks ADD COLUMN keep_own_cover INTEGER NOT NULL DEFAULT 0;
";

// Version 12: the per-track assigned cover. `track_covers` binds one imported cover to one track,
// keyed on the track alone (PRIMARY KEY) so a track carries at most one and a re-assign replaces it,
// mirroring `folder_covers`' one-choice-per-key shape. The `cover_id` reuses the content-hash
// `covers` manifest exactly as the folder, album and playlist bindings do. A new table only, so every
// existing row is untouched: a track with no assigned cover simply has no row and resolves through the
// folder/keep-own logic as before. The track FK CASCADEs so dropping a track (or its root) clears its
// binding; the cover FK is a plain REFERENCES, matching the other cover bindings.
const MIGRATION_V12: &str = "
CREATE TABLE track_covers (
    track_id   INTEGER PRIMARY KEY REFERENCES tracks(id) ON DELETE CASCADE,
    cover_id   INTEGER NOT NULL REFERENCES covers(id),
    created_at INTEGER NOT NULL
);
";

// Version 13: the play-event log. `plays` is an append-only stream, one row per counted listen, never
// updated: `played_at` is the unix second the listen was recorded and `completed` splits a full play to
// the end (1) from one that only passed the halfway mark (0) - the weight the most-played score leans
// on. The track FK CASCADEs so dropping a track (or its root) clears its history, and the two plays
// indexes key the recently-played read (MAX played_at per track) and the windowed count. A new table
// only, so every existing row is untouched. `idx_track_genres_genre` rides along here: the
// `(track_id, genre_id)` primary key does not left-prefix `genre_id`, so a genre-first lookup had no
// index, and later genre filtering wants one.
const MIGRATION_V13: &str = "
CREATE TABLE plays (
    id        INTEGER PRIMARY KEY,
    track_id  INTEGER NOT NULL REFERENCES tracks(id) ON DELETE CASCADE,
    played_at INTEGER NOT NULL,
    completed INTEGER NOT NULL
);
CREATE INDEX idx_plays_track     ON plays(track_id);
CREATE INDEX idx_plays_played_at ON plays(played_at);
CREATE INDEX idx_track_genres_genre ON track_genres(genre_id);
";

// Version 14: repairs membership numbering to per-disc positions. `track_no` is a track's position
// within its disc, but older rows can carry album-wide numbering, so a second disc may start at 4 or a
// disc may hold gaps. Each album's members renumber 1..k per resolved disc (the edit over the raw
// scan, unset reading as disc 1), in the order the album drawer lists them: disc, then track_no with a
// null first, then track id. The stored numbers then match what the drawer shows. Only
// `album_tracks.track_no` is written, and only where it differs, so a correct album is left alone and
// a re-run changes nothing.
const MIGRATION_V14: &str = "
WITH ranked AS (
    SELECT at.track_id,
           ROW_NUMBER() OVER (
               PARTITION BY at.album_id, COALESCE(te.disc_no, t.raw_disc_no, 1)
               ORDER BY COALESCE(at.track_no, 0), at.track_id
           ) AS position
    FROM album_tracks at
    JOIN tracks t ON t.id = at.track_id
    LEFT JOIN track_edits te ON te.track_id = at.track_id
)
UPDATE album_tracks
SET track_no = ranked.position
FROM ranked
WHERE ranked.track_id = album_tracks.track_id
  AND album_tracks.track_no IS NOT ranked.position;
";

// Version 15: the export record. `export_ledger` holds, per destination, the fingerprint of every file
// an export landed there, keyed on the folded destination and the file's path relative to it, so a
// changed-only export writes just the files whose fingerprint moved or that carry no row. No foreign
// key ties it to the library: a row describes a file sitting on the destination, which stays there
// whatever the library does. A new table only, so every existing row is untouched and the record
// starts empty.
const MIGRATION_V15: &str = "
CREATE TABLE export_ledger (
    dest_key    TEXT NOT NULL,
    rel_path    TEXT NOT NULL,
    fingerprint TEXT NOT NULL,
    exported_at INTEGER NOT NULL,
    PRIMARY KEY (dest_key, rel_path)
) WITHOUT ROWID;
";

// Version 16: dismissed duplicate pairs. `duplicate_dismissals` holds each pair of tracks the user said
// are not duplicates, stored once as (lower id, higher id) so a pair has a single row whichever way it
// was named; the CHECK rules out a reversed or self pair. Both track FKs CASCADE, so dropping either
// track drops its pairs, and the `track_hi` index covers the lookup the primary key does not
// left-prefix. A new table only, so every existing row is untouched and the set starts empty.
const MIGRATION_V16: &str = "
CREATE TABLE duplicate_dismissals (
    track_lo     INTEGER NOT NULL REFERENCES tracks(id) ON DELETE CASCADE,
    track_hi     INTEGER NOT NULL REFERENCES tracks(id) ON DELETE CASCADE,
    dismissed_at INTEGER NOT NULL,
    PRIMARY KEY (track_lo, track_hi),
    CHECK (track_lo < track_hi)
) WITHOUT ROWID;
CREATE INDEX idx_duplicate_dismissals_hi ON duplicate_dismissals(track_hi);
";

// Version 17: re-examine MP4-family art. Earlier scans read embedded art through lofty's generic tag,
// which drops the MP4 `covr` atom, so every .m4a/.m4b/.mp4 row recorded no cover. Clearing the cached
// `has_embedded_cover` on those rows makes the next scan re-read them. That column is the only thing
// touched: no other column changes and no row is removed.
const MIGRATION_V17: &str = "
UPDATE tracks SET has_embedded_cover = NULL WHERE lower(ext) IN ('m4a', 'm4b', 'mp4');
";

// Version 18: loudness data. `rg_*` hold the ReplayGain values a scan reads from a file's tags (gains in
// dB, peaks as linear amplitude); `gain_tags_read` is NULL until a file's tags were examined for them.
// `loudness_*` hold a measured integrated loudness and sample peak, valid only for the file stamp in
// `loudness_size`/`loudness_mtime`; a stamp with a NULL `loudness_lufs` marks a file tried with no
// result. Every column is nullable with no default, so existing rows are untouched and read as unknown.
const MIGRATION_V18: &str = "
ALTER TABLE tracks ADD COLUMN rg_track_gain REAL;
ALTER TABLE tracks ADD COLUMN rg_track_peak REAL;
ALTER TABLE tracks ADD COLUMN rg_album_gain REAL;
ALTER TABLE tracks ADD COLUMN rg_album_peak REAL;
ALTER TABLE tracks ADD COLUMN gain_tags_read INTEGER;
ALTER TABLE tracks ADD COLUMN loudness_lufs REAL;
ALTER TABLE tracks ADD COLUMN loudness_peak REAL;
ALTER TABLE tracks ADD COLUMN loudness_size INTEGER;
ALTER TABLE tracks ADD COLUMN loudness_mtime INTEGER;
";

// Version 19: the embedded art key. `art_hash` is the blake3 hex of the file's cover picture, the key its
// cached thumbnails sit under, and `art_width`/`art_height` its pixel size, so a warm cover read needs
// no file read. A scan writes them on every read; a row read before this version fills them on its
// first cover read instead, never through a forced rescan. Every column is nullable with no default, so
// existing rows are untouched and read as unknown.
const MIGRATION_V19: &str = "
ALTER TABLE tracks ADD COLUMN art_hash TEXT;
ALTER TABLE tracks ADD COLUMN art_width INTEGER;
ALTER TABLE tracks ADD COLUMN art_height INTEGER;
";

// Version 20: per-album and per-track visualizer defaults. `albums.visualizer` is a nullable column, so
// existing albums read as having no default. `track_visualizers` holds a per-track default keyed on
// the track alone, one row per track, mirroring `track_covers`. The kind is stored as the string the
// frontend sends and is not checked here, so a kind retired later leaves a harmless row. The track FK
// CASCADEs so dropping a track (or its root) clears its default. A new column and table only, so every
// existing row is untouched.
const MIGRATION_V20: &str = "
ALTER TABLE albums ADD COLUMN visualizer TEXT;
CREATE TABLE track_visualizers (
    track_id   INTEGER PRIMARY KEY REFERENCES tracks(id) ON DELETE CASCADE,
    kind       TEXT NOT NULL,
    updated_at INTEGER NOT NULL
);
";

// Version 21: the unreadable-file record. One row per path a scan could not read: `tags` (the file was
// indexed but its tags could not be parsed), `stat` (its size and mtime could not be read) or `folder`
// (a directory could not be listed). `path_key` is the canonical key and the row's identity; `track_id`
// links a `tags` row to its track. Kind and reason are stored as plain strings and not checked, so a
// code retired later leaves a harmless row. Both FKs CASCADE, so removing a root or purging a track
// clears its rows. A new table and indexes only, so every existing row is untouched.
const MIGRATION_V21: &str = "
CREATE TABLE scan_issues (
    id         INTEGER PRIMARY KEY,
    path_key   TEXT NOT NULL UNIQUE,
    path       TEXT NOT NULL,
    root_id    INTEGER NOT NULL REFERENCES roots(id) ON DELETE CASCADE,
    track_id   INTEGER REFERENCES tracks(id) ON DELETE CASCADE,
    kind       TEXT NOT NULL,
    reason     TEXT NOT NULL,
    detail     TEXT NOT NULL,
    first_seen INTEGER NOT NULL,
    last_seen  INTEGER NOT NULL
);
CREATE INDEX idx_scan_issues_root ON scan_issues(root_id);
CREATE INDEX idx_scan_issues_track ON scan_issues(track_id);
";

// Version 22: a playlist slot holds either a track or a whole album. Exactly one of `track_id` and
// `album_id` is set, and `keep_order` marks an album entry whose tracks play as one unbroken block. The
// album FK CASCADEs like the other two. SQLite cannot drop NOT NULL from `track_id`, so the table is
// rebuilt: every row is copied with its id kept, since merge receipts name slots by id, and becomes a
// track slot with `album_id` NULL and `keep_order` 0, the true prior state. The copy is checked
// against the old table before the old table is dropped. See `migrate_v22` for the transaction.
const MIGRATION_V22_COPY: &str = "
CREATE TABLE playlist_tracks_v22 (
    id          INTEGER PRIMARY KEY,
    playlist_id INTEGER NOT NULL REFERENCES playlists(id) ON DELETE CASCADE,
    track_id    INTEGER REFERENCES tracks(id) ON DELETE CASCADE,
    album_id    INTEGER REFERENCES albums(id) ON DELETE CASCADE,
    keep_order  INTEGER NOT NULL DEFAULT 0 CHECK (keep_order IN (0, 1)),
    position    INTEGER NOT NULL,
    CHECK ((track_id IS NULL) <> (album_id IS NULL))
);
INSERT INTO playlist_tracks_v22 (id, playlist_id, track_id, album_id, keep_order, position)
SELECT id, playlist_id, track_id, NULL, 0, position FROM playlist_tracks;
";

// Every old row with an identical copy in the new table.
const MIGRATION_V22_MATCHED: &str = "
SELECT COUNT(*) FROM playlist_tracks o
JOIN playlist_tracks_v22 n
  ON n.id = o.id AND n.playlist_id = o.playlist_id AND n.track_id = o.track_id
 AND n.position = o.position
";

// The track and album indexes keep the delete cascades from scanning the whole table.
const MIGRATION_V22_SWAP: &str = "
DROP TABLE playlist_tracks;
ALTER TABLE playlist_tracks_v22 RENAME TO playlist_tracks;
CREATE INDEX idx_playlist_tracks_playlist ON playlist_tracks(playlist_id, position);
CREATE INDEX idx_playlist_tracks_album ON playlist_tracks(album_id);
CREATE INDEX idx_playlist_tracks_track ON playlist_tracks(track_id);
";

// Version 23: writes to the user's music files. `tracks.raw_genres` holds every genre value the file
// carries as a JSON array, exactly as read; NULL marks a row not yet re-read, which the scan drains.
// `file_write_batches` is one stamp run or trim. `file_write_journal` holds one row per file in flight
// for crash recovery. `file_write_undo` is what an undo and the kept-backups list read; it outlives its
// track (SET NULL) and its root: `root_path` is the snapshot a removed root leaves behind, and
// `root_id` is cleared by the root removal. A column and new tables only, so every existing row is untouched.
const MIGRATION_V23: &str = "
ALTER TABLE tracks ADD COLUMN raw_genres TEXT;

CREATE TABLE file_write_batches (
    id            INTEGER PRIMARY KEY,
    kind          TEXT NOT NULL CHECK (kind IN ('stamp','trim')),
    label         TEXT,
    started_at    INTEGER NOT NULL,
    finished_at   INTEGER,
    files_written INTEGER NOT NULL DEFAULT 0,
    undone_at     INTEGER
);
CREATE TABLE file_write_journal (
    op_id          TEXT PRIMARY KEY,
    batch_id       INTEGER NOT NULL REFERENCES file_write_batches(id),
    kind           TEXT NOT NULL,
    root_id        INTEGER NOT NULL,
    rel_path       TEXT NOT NULL,
    rel_key        TEXT NOT NULL,
    temp_name      TEXT NOT NULL,
    backup_name    TEXT NOT NULL,
    pre_size       INTEGER NOT NULL,
    pre_mtime      INTEGER NOT NULL,
    phase          TEXT NOT NULL,
    undo_json      TEXT,
    target_undo_id INTEGER,
    created_at     INTEGER NOT NULL,
    UNIQUE (root_id, rel_key)
);
CREATE TABLE file_write_undo (
    id                 INTEGER PRIMARY KEY,
    batch_id           INTEGER NOT NULL REFERENCES file_write_batches(id) ON DELETE CASCADE,
    kind               TEXT NOT NULL,
    track_id           INTEGER REFERENCES tracks(id) ON DELETE SET NULL,
    root_id            INTEGER,
    root_path          TEXT NOT NULL,
    rel_path           TEXT NOT NULL,
    title              TEXT NOT NULL,
    prior_json         TEXT,
    written_json       TEXT,
    cleared_edits_json TEXT,
    backup_name        TEXT,
    backup_size        INTEGER,
    post_size          INTEGER NOT NULL,
    post_mtime         INTEGER NOT NULL,
    expires_at         INTEGER,
    undone_at          INTEGER,
    sweep_json         TEXT,
    pre_duration_ms    INTEGER,
    post_duration_ms   INTEGER
);
CREATE INDEX file_write_undo_batch ON file_write_undo(batch_id);
";

// Version 24: the lyrics index. `lyrics_tags` is the best kind the file's own tags hold (`none`, `plain`,
// `synced`, `words`); NULL marks a row not yet examined, which the scan drains. `lyrics_sidecar` is the
// kind of the `.lrc` beside the file, NULL with no sidecar, and its size and mtime let a scan re-read a
// changed sidecar alone. SQLite cannot alter a CHECK, so `file_write_batches` is rebuilt to accept
// `lyrics`: every row is copied with its id kept, since the journal and undo rows name batches by id, and
// the copy is checked against the old table before the old table is dropped. See `migrate_v24`.
const MIGRATION_V24_COLUMNS: &str = "
ALTER TABLE tracks ADD COLUMN lyrics_tags TEXT;
ALTER TABLE tracks ADD COLUMN lyrics_sidecar TEXT;
ALTER TABLE tracks ADD COLUMN lyrics_sidecar_size INTEGER;
ALTER TABLE tracks ADD COLUMN lyrics_sidecar_mtime INTEGER;
";

const MIGRATION_V24_COPY: &str = "
CREATE TABLE file_write_batches_v24 (
    id            INTEGER PRIMARY KEY,
    kind          TEXT NOT NULL CHECK (kind IN ('stamp','trim','lyrics')),
    label         TEXT,
    started_at    INTEGER NOT NULL,
    finished_at   INTEGER,
    files_written INTEGER NOT NULL DEFAULT 0,
    undone_at     INTEGER
);
INSERT INTO file_write_batches_v24 (id, kind, label, started_at, finished_at, files_written, undone_at)
SELECT id, kind, label, started_at, finished_at, files_written, undone_at FROM file_write_batches;
";

// Every old row with an identical copy in the new table. IS compares the nullable columns.
const MIGRATION_V24_MATCHED: &str = "
SELECT COUNT(*) FROM file_write_batches o
JOIN file_write_batches_v24 n
  ON n.id = o.id AND n.kind = o.kind AND n.label IS o.label AND n.started_at = o.started_at
 AND n.finished_at IS o.finished_at AND n.files_written = o.files_written
 AND n.undone_at IS o.undone_at
";

// With foreign keys off, the drop leaves the journal and undo rows alone, and the rename gives their
// references back a table of the same name.
const MIGRATION_V24_SWAP: &str = "
DROP TABLE file_write_batches;
ALTER TABLE file_write_batches_v24 RENAME TO file_write_batches;
";

// Version 25: ratings and the first-seen stamp. `tracks.raw_rating` is the file's own rating in whole stars:
// 0 for examined and unrated, NULL for not yet examined. `tracks.added_at` is the scan time (unix seconds)
// the track was first indexed; rows from before this version stay NULL, since no stored stamp says when
// they arrived. `track_ratings` holds the user's rating, one row per track: `stars` NULL follows the file
// and 0 is a rating the user cleared, and a heart always carries its stamp. The track FK CASCADEs, so a
// purge clears the row. Columns and a new table only, so every existing row is untouched.
const MIGRATION_V25: &str = "
ALTER TABLE tracks ADD COLUMN raw_rating INTEGER CHECK (raw_rating BETWEEN 0 AND 5);
ALTER TABLE tracks ADD COLUMN added_at INTEGER;
CREATE TABLE track_ratings (
    track_id     INTEGER PRIMARY KEY REFERENCES tracks(id) ON DELETE CASCADE,
    stars        INTEGER CHECK (stars BETWEEN 0 AND 5),
    favourite    INTEGER NOT NULL DEFAULT 0 CHECK (favourite IN (0, 1)),
    favourite_at INTEGER,
    updated_at   INTEGER NOT NULL,
    CHECK ((favourite = 1) = (favourite_at IS NOT NULL))
);
";

// Version 26: dismissed album twins. `album_twin_dismissals` holds each pair of albums the user said are
// not the same album, stored once as (lower id, higher id) like `duplicate_dismissals`; the CHECK rules
// out a reversed or self pair. Both album FKs CASCADE, so deleting either album drops its pairs, and the
// `album_hi` index covers the lookup the primary key does not left-prefix. A new table only, so every
// existing row is untouched and the set starts empty.
const MIGRATION_V26: &str = "
CREATE TABLE album_twin_dismissals (
    album_lo     INTEGER NOT NULL REFERENCES albums(id) ON DELETE CASCADE,
    album_hi     INTEGER NOT NULL REFERENCES albums(id) ON DELETE CASCADE,
    dismissed_at INTEGER NOT NULL,
    PRIMARY KEY (album_lo, album_hi),
    CHECK (album_lo < album_hi)
) WITHOUT ROWID;
CREATE INDEX idx_album_twin_dismissals_hi ON album_twin_dismissals(album_hi);
";

// Version 27: pinned Home boxes. `home_pins` is one box, named and tied to the app mode it was made in;
// AUTOINCREMENT keeps a deleted box's id from coming back, since a saved Home layout names a box by its
// id. `home_pin_items` holds the box's tracks and albums, exactly one of the two per row, ordered by
// position; its ids never come back either, since an undo names the items it removes by id. Every FK CASCADEs. Each item once per box is left to the writers rather than a UNIQUE index,
// so a merge that points two items at one keeper still succeeds. `idx_plays_track_at` replaces
// `idx_plays_track`: it left-prefixes the old index and covers the per-track MAX(played_at) read. New
// tables and an index swap only, so every existing row is untouched.
const MIGRATION_V27: &str = "
CREATE TABLE home_pins (
    id         INTEGER PRIMARY KEY AUTOINCREMENT,
    label      TEXT NOT NULL CHECK (length(label) BETWEEN 1 AND 40),
    mode       TEXT NOT NULL CHECK (mode IN ('player', 'organizer', 'both')),
    created_at INTEGER NOT NULL,
    updated_at INTEGER NOT NULL
);
CREATE TABLE home_pin_items (
    id       INTEGER PRIMARY KEY AUTOINCREMENT,
    pin_id   INTEGER NOT NULL REFERENCES home_pins(id) ON DELETE CASCADE,
    track_id INTEGER REFERENCES tracks(id) ON DELETE CASCADE,
    album_id INTEGER REFERENCES albums(id) ON DELETE CASCADE,
    position INTEGER NOT NULL,
    CHECK ((track_id IS NULL) <> (album_id IS NULL))
);
CREATE INDEX idx_home_pin_items_pin   ON home_pin_items(pin_id, position);
CREATE INDEX idx_home_pin_items_track ON home_pin_items(track_id);
CREATE INDEX idx_home_pin_items_album ON home_pin_items(album_id);
CREATE INDEX idx_plays_track_at ON plays(track_id, played_at);
DROP INDEX IF EXISTS idx_plays_track;
";

// Version 28: an index on `file_write_undo(track_id)`, so the per-track undo lookups and the
// ON DELETE SET NULL cascade from `tracks` stop scanning the table. An index only; every row is untouched.
const MIGRATION_V28: &str = "
CREATE INDEX IF NOT EXISTS file_write_undo_track ON file_write_undo(track_id);
";

// Version 29: listening detail for the year review. Eight `plays` columns, all NULL on the rows already
// logged, since nothing stored says when those listens began or how long they sounded: `started_at` is the
// unix second the listen first sounded, `listened_secs` the seconds heard (pauses and seeks excluded),
// `tz_offset_min` the local offset from UTC when it was recorded, `source_kind` and `source_id` where the
// play came from (no CHECK on the kind, so a new kind needs no rebuild), `shuffled` whether shuffle was on,
// `visualizer_kind` the scene on screen for most of the listened time (NULL when none showed) and
// `karaoke_secs` the seconds the karaoke view showed. `skips` logs a listen ended by hand before its half
// mark, kept apart so every count over `plays` stays as it is. `play_resets` stamps each whole-log
// reset. `rating_events` logs each heart, un-heart and star change, a stars event carrying the stars
// shown after it (0 for none). The only backfill is one heart event per current heart at its own stamp,
// which is exactly what the stored row says. Track FKs CASCADE. Every existing row is untouched.
const MIGRATION_V29: &str = "
ALTER TABLE plays ADD COLUMN started_at      INTEGER;
ALTER TABLE plays ADD COLUMN listened_secs   INTEGER;
ALTER TABLE plays ADD COLUMN tz_offset_min   INTEGER;
ALTER TABLE plays ADD COLUMN source_kind     TEXT;
ALTER TABLE plays ADD COLUMN source_id       INTEGER;
ALTER TABLE plays ADD COLUMN shuffled        INTEGER CHECK (shuffled IN (0, 1));
ALTER TABLE plays ADD COLUMN visualizer_kind TEXT;
ALTER TABLE plays ADD COLUMN karaoke_secs    INTEGER;

CREATE TABLE play_resets (
    id       INTEGER PRIMARY KEY,
    reset_at INTEGER NOT NULL
);

CREATE TABLE skips (
    id            INTEGER PRIMARY KEY,
    track_id      INTEGER NOT NULL REFERENCES tracks(id) ON DELETE CASCADE,
    started_at    INTEGER NOT NULL,
    ended_at      INTEGER NOT NULL,
    listened_secs INTEGER NOT NULL,
    tz_offset_min INTEGER,
    source_kind   TEXT,
    source_id     INTEGER,
    shuffled      INTEGER CHECK (shuffled IN (0, 1))
);
CREATE INDEX idx_skips_ended_at ON skips(ended_at);
CREATE INDEX idx_skips_track    ON skips(track_id);

CREATE TABLE rating_events (
    id       INTEGER PRIMARY KEY,
    track_id INTEGER NOT NULL REFERENCES tracks(id) ON DELETE CASCADE,
    at       INTEGER NOT NULL,
    kind     TEXT NOT NULL CHECK (kind IN ('heart', 'unheart', 'stars')),
    stars    INTEGER CHECK (stars BETWEEN 0 AND 5),
    CHECK ((kind = 'stars') = (stars IS NOT NULL))
);
CREATE INDEX idx_rating_events_at    ON rating_events(at);
CREATE INDEX idx_rating_events_track ON rating_events(track_id);

INSERT INTO rating_events (track_id, at, kind)
SELECT track_id, favourite_at, 'heart' FROM track_ratings WHERE favourite = 1 ORDER BY track_id;
";

// Version 30: Plisto library covers. `library_covers` names the library cover, seed, title and draw
// version a `covers` row was rendered from, one row per rendered cover a user picked or kept.
// `cover_kept_art` holds the user's own bound cover that a library cover replaced, for exactly one album,
// playlist, track or folder, so it can be shown again; it is read only while that target is bound to a
// library cover. New tables only, so every existing row is untouched.
const MIGRATION_V30: &str = "
CREATE TABLE library_covers (
    cover_id     INTEGER PRIMARY KEY REFERENCES covers(id) ON DELETE CASCADE,
    library_id   TEXT NOT NULL CHECK (length(library_id) BETWEEN 1 AND 64),
    seed         TEXT NOT NULL,
    title        TEXT NOT NULL,
    draw_version INTEGER NOT NULL,
    created_at   INTEGER NOT NULL
);

CREATE TABLE cover_kept_art (
    id          INTEGER PRIMARY KEY,
    album_id    INTEGER UNIQUE REFERENCES albums(id) ON DELETE CASCADE,
    playlist_id INTEGER UNIQUE REFERENCES playlists(id) ON DELETE CASCADE,
    track_id    INTEGER UNIQUE REFERENCES tracks(id) ON DELETE CASCADE,
    folder_path TEXT UNIQUE,
    cover_id    INTEGER NOT NULL REFERENCES covers(id),
    kept_at     INTEGER NOT NULL,
    CHECK ((album_id IS NOT NULL) + (playlist_id IS NOT NULL)
         + (track_id IS NOT NULL) + (folder_path IS NOT NULL) = 1)
);
";

// Version 31: album notes. `album_notes` holds the user's own note on one album, kept off the `albums`
// row so nothing that reads albums for organization or export sees the text. A blank note is no row.
// A new table only, so every existing row is untouched.
const MIGRATION_V31: &str = "
CREATE TABLE album_notes (
    album_id   INTEGER PRIMARY KEY REFERENCES albums(id) ON DELETE CASCADE,
    body       TEXT NOT NULL CHECK (length(body) BETWEEN 1 AND 500),
    updated_at INTEGER NOT NULL
) WITHOUT ROWID;
";

// Version 32: `idx_plays_track_at` gains `completed`, so the per-track play counts read the index alone.
// An index swap only; every row is untouched.
const MIGRATION_V32: &str = "
DROP INDEX IF EXISTS idx_plays_track_at;
CREATE INDEX idx_plays_track_at ON plays(track_id, played_at, completed);
";

// The whole-database copy written beside the file before a schema bump.
const PRE_MIGRATION_BACKUP: &str = "plisto.pre-migration-backup.sqlite";

// A copy name the bump copy supersedes; deleted after a bump copy is written.
const PRE_V22_BACKUP: &str = "plisto.pre-v22-backup.sqlite";

/// What the pre-bump copy did.
#[derive(Debug, Clone, PartialEq, Eq)]
pub enum CopyOutcome {
    /// No copy was attempted: in-memory, fresh or already current.
    None,
    Ok { ms: u64, bytes: u64 },
    Failed { ms: u64, error: String },
}

/// What `migrate` did: the version it started at, the one it ended at, and the pre-bump copy.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct MigrationReport {
    pub from: i64,
    pub to: i64,
    pub copy: CopyOutcome,
}

/// Brings the connection's schema up to the latest version, running only the steps it still
/// needs. Safe to call on every open: a current DB does no work and reports no copy. A file-backed
/// database that is behind and not fresh is copied once before the first step.
pub fn migrate(conn: &Connection) -> rusqlite::Result<MigrationReport> {
    let mut version: i64 = conn.pragma_query_value(None, "user_version", |row| row.get(0))?;
    let from = version;
    let copy = if version > 0 && version < LATEST_VERSION {
        backup_before_bump(conn)
    } else {
        CopyOutcome::None
    };

    while version < LATEST_VERSION {
        match version {
            0 => conn.execute_batch(MIGRATION_V1)?,
            1 => conn.execute_batch(MIGRATION_V2)?,
            2 => conn.execute_batch(MIGRATION_V3)?,
            3 => conn.execute_batch(MIGRATION_V4)?,
            4 => conn.execute_batch(MIGRATION_V5)?,
            5 => conn.execute_batch(MIGRATION_V6)?,
            6 => conn.execute_batch(MIGRATION_V7)?,
            7 => conn.execute_batch(MIGRATION_V8)?,
            8 => conn.execute_batch(MIGRATION_V9)?,
            9 => conn.execute_batch(MIGRATION_V10)?,
            10 => conn.execute_batch(MIGRATION_V11)?,
            11 => conn.execute_batch(MIGRATION_V12)?,
            12 => conn.execute_batch(MIGRATION_V13)?,
            13 => conn.execute_batch(MIGRATION_V14)?,
            14 => conn.execute_batch(MIGRATION_V15)?,
            15 => conn.execute_batch(MIGRATION_V16)?,
            16 => conn.execute_batch(MIGRATION_V17)?,
            17 => conn.execute_batch(MIGRATION_V18)?,
            18 => conn.execute_batch(MIGRATION_V19)?,
            19 => conn.execute_batch(MIGRATION_V20)?,
            20 => conn.execute_batch(MIGRATION_V21)?,
            21 => migrate_v22(conn)?,
            22 => migrate_v23(conn)?,
            23 => migrate_v24(conn)?,
            24 => migrate_v25(conn)?,
            25 => migrate_v26(conn)?,
            26 => migrate_v27(conn)?,
            27 => migrate_v28(conn)?,
            28 => migrate_v29(conn)?,
            29 => migrate_v30(conn)?,
            30 => migrate_v31(conn)?,
            31 => migrate_v32(conn)?,
            _ => unreachable!("no migration defined for user_version {version}"),
        }
        version += 1;
        conn.pragma_update(None, "user_version", version)?;
    }

    Ok(MigrationReport {
        from,
        to: version,
        copy,
    })
}

/// Rebuilds `playlist_tracks` in one transaction with foreign keys off, as SQLite's table rebuild
/// requires. Any error rolls the whole step back, the version with it, and leaves foreign keys as they
/// were.
fn migrate_v22(conn: &Connection) -> rusqlite::Result<()> {
    let prior: bool = conn.pragma_query_value(None, "foreign_keys", |r| r.get(0))?;
    // Declared before the transaction so it drops after the commit or rollback: the pragma is a no-op
    // while a transaction is open.
    let _restore = ForeignKeysRestore { conn, prior };
    conn.pragma_update(None, "foreign_keys", false)?;

    let tx = Transaction::new_unchecked(conn, TransactionBehavior::Immediate)?;
    let count = |sql: &str| -> rusqlite::Result<i64> { tx.query_row(sql, [], |r| r.get(0)) };
    let before = count("SELECT COUNT(*) FROM playlist_tracks")?;
    tx.execute_batch(MIGRATION_V22_COPY)?;
    let copied = count("SELECT COUNT(*) FROM playlist_tracks_v22")?;
    let matched = count(MIGRATION_V22_MATCHED)?;
    if copied != before || matched != before {
        return Err(rusqlite::Error::SqliteFailure(
            rusqlite::ffi::Error::new(rusqlite::ffi::SQLITE_ABORT),
            Some(format!(
                "playlist_tracks copy mismatch: {before} rows, {copied} copied, {matched} identical"
            )),
        ));
    }
    tx.execute_batch(MIGRATION_V22_SWAP)?;

    // A hit is a row copied verbatim that already pointed nowhere before the rebuild, so it is
    // reported and kept.
    let dangling = tx
        .prepare("PRAGMA foreign_key_check(playlist_tracks)")?
        .query_map([], |_| Ok(()))?
        .count();
    if dangling > 0 {
        eprintln!("migration v22: {dangling} playlist slots fail the foreign key check");
    }

    tx.pragma_update(None, "user_version", 22)?;
    tx.commit()
}

/// Adds the file-write tables and `raw_genres` in one transaction, so a failed step leaves the v22
/// schema whole and the version unbumped.
fn migrate_v23(conn: &Connection) -> rusqlite::Result<()> {
    let tx = Transaction::new_unchecked(conn, TransactionBehavior::Immediate)?;
    tx.execute_batch(MIGRATION_V23)?;
    tx.pragma_update(None, "user_version", 23)?;
    tx.commit()
}

/// Adds the lyrics columns and rebuilds `file_write_batches` in one transaction with foreign keys off, as
/// SQLite's table rebuild requires. Any error rolls the whole step back, the version with it, and leaves
/// foreign keys as they were.
fn migrate_v24(conn: &Connection) -> rusqlite::Result<()> {
    let prior: bool = conn.pragma_query_value(None, "foreign_keys", |r| r.get(0))?;
    // Declared before the transaction so it drops after the commit or rollback.
    let _restore = ForeignKeysRestore { conn, prior };
    conn.pragma_update(None, "foreign_keys", false)?;

    let tx = Transaction::new_unchecked(conn, TransactionBehavior::Immediate)?;
    tx.execute_batch(MIGRATION_V24_COLUMNS)?;
    let count = |sql: &str| -> rusqlite::Result<i64> { tx.query_row(sql, [], |r| r.get(0)) };
    let before = count("SELECT COUNT(*) FROM file_write_batches")?;
    tx.execute_batch(MIGRATION_V24_COPY)?;
    let copied = count("SELECT COUNT(*) FROM file_write_batches_v24")?;
    let matched = count(MIGRATION_V24_MATCHED)?;
    if copied != before || matched != before {
        return Err(rusqlite::Error::SqliteFailure(
            rusqlite::ffi::Error::new(rusqlite::ffi::SQLITE_ABORT),
            Some(format!(
                "file_write_batches copy mismatch: {before} rows, {copied} copied, {matched} identical"
            )),
        ));
    }
    tx.execute_batch(MIGRATION_V24_SWAP)?;

    // A hit is a row that already pointed nowhere before the rebuild, so it is reported and kept.
    for child in ["file_write_journal", "file_write_undo"] {
        let dangling = tx
            .prepare(&format!("PRAGMA foreign_key_check({child})"))?
            .query_map([], |_| Ok(()))?
            .count();
        if dangling > 0 {
            eprintln!("migration v24: {dangling} {child} rows fail the foreign key check");
        }
    }

    tx.pragma_update(None, "user_version", 24)?;
    tx.commit()
}

/// Adds the rating columns and `track_ratings` in one transaction, so a failed step leaves the v24
/// schema whole and the version unbumped.
fn migrate_v25(conn: &Connection) -> rusqlite::Result<()> {
    let tx = Transaction::new_unchecked(conn, TransactionBehavior::Immediate)?;
    tx.execute_batch(MIGRATION_V25)?;
    tx.pragma_update(None, "user_version", 25)?;
    tx.commit()
}

/// Adds `album_twin_dismissals` in one transaction, so a failed step leaves the v25 schema whole and the
/// version unbumped.
fn migrate_v26(conn: &Connection) -> rusqlite::Result<()> {
    let tx = Transaction::new_unchecked(conn, TransactionBehavior::Immediate)?;
    tx.execute_batch(MIGRATION_V26)?;
    tx.pragma_update(None, "user_version", 26)?;
    tx.commit()
}

/// Adds the pinned box tables and swaps the plays index in one transaction, so a failed step leaves the
/// v26 schema whole and the version unbumped.
fn migrate_v27(conn: &Connection) -> rusqlite::Result<()> {
    let tx = Transaction::new_unchecked(conn, TransactionBehavior::Immediate)?;
    tx.execute_batch(MIGRATION_V27)?;
    tx.pragma_update(None, "user_version", 27)?;
    tx.commit()
}

/// Adds the `file_write_undo(track_id)` index in one transaction, so a failed step leaves the v27 schema
/// whole and the version unbumped.
fn migrate_v28(conn: &Connection) -> rusqlite::Result<()> {
    let tx = Transaction::new_unchecked(conn, TransactionBehavior::Immediate)?;
    tx.execute_batch(MIGRATION_V28)?;
    tx.pragma_update(None, "user_version", 28)?;
    tx.commit()
}

/// Adds the listening columns and tables and backfills the heart events in one transaction, so a failed
/// step leaves the v28 schema whole and the version unbumped.
fn migrate_v29(conn: &Connection) -> rusqlite::Result<()> {
    let tx = Transaction::new_unchecked(conn, TransactionBehavior::Immediate)?;
    tx.execute_batch(MIGRATION_V29)?;
    tx.pragma_update(None, "user_version", 29)?;
    tx.commit()
}

/// Adds the library cover tables in one transaction, so a failed step leaves the v29 schema whole and
/// the version unbumped.
fn migrate_v30(conn: &Connection) -> rusqlite::Result<()> {
    let tx = Transaction::new_unchecked(conn, TransactionBehavior::Immediate)?;
    tx.execute_batch(MIGRATION_V30)?;
    tx.pragma_update(None, "user_version", 30)?;
    tx.commit()
}

/// Adds `album_notes` in one transaction, so a failed step leaves the v30 schema whole and the version
/// unbumped.
fn migrate_v31(conn: &Connection) -> rusqlite::Result<()> {
    let tx = Transaction::new_unchecked(conn, TransactionBehavior::Immediate)?;
    tx.execute_batch(MIGRATION_V31)?;
    tx.pragma_update(None, "user_version", 31)?;
    tx.commit()
}

/// Swaps the plays index in one transaction, so a failed step leaves the v31 schema whole and the version
/// unbumped.
fn migrate_v32(conn: &Connection) -> rusqlite::Result<()> {
    let tx = Transaction::new_unchecked(conn, TransactionBehavior::Immediate)?;
    tx.execute_batch(MIGRATION_V32)?;
    tx.pragma_update(None, "user_version", 32)?;
    tx.commit()
}

/// Copies a file-backed database beside itself, replacing the previous copy, and drops the superseded
/// pre-v22 file once the new copy is written. A failure is reported, its partial copy removed, and the
/// upgrade goes on: a copy that failed on every launch would keep the app from opening, and the
/// steps run in transactions of their own.
fn backup_before_bump(conn: &Connection) -> CopyOutcome {
    let Some(path) = conn.path().filter(|p| !p.is_empty()) else {
        return CopyOutcome::None;
    };
    let dest = Path::new(path).with_file_name(PRE_MIGRATION_BACKUP);
    let started = Instant::now();
    let result = super::backup_to(conn, &dest);
    let ms = started.elapsed().as_millis() as u64;
    match result {
        Ok(()) => {
            let _ = std::fs::remove_file(dest.with_file_name(PRE_V22_BACKUP));
            let bytes = std::fs::metadata(&dest).map_or(0, |m| m.len());
            CopyOutcome::Ok { ms, bytes }
        }
        Err(e) => {
            eprintln!("migration: no copy written to {}: {e}", dest.display());
            // `backup_to` stages through this sibling; a failed rename leaves a full copy behind.
            let _ = std::fs::remove_file(dest.with_extension("tmp"));
            CopyOutcome::Failed {
                ms,
                error: e.to_string(),
            }
        }
    }
}

/// Sets `foreign_keys` back to its prior value when dropped, on success, error and panic alike.
struct ForeignKeysRestore<'a> {
    conn: &'a Connection,
    prior: bool,
}

impl Drop for ForeignKeysRestore<'_> {
    fn drop(&mut self) {
        let _ = self.conn.pragma_update(None, "foreign_keys", self.prior);
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    /// A v1 DB with a row upgrades to the latest version without losing data: the row survives
    /// and its new `has_embedded_cover` reads NULL, the drain sentinel.
    #[test]
    fn v1_db_with_rows_migrates_additively() {
        let conn = Connection::open_in_memory().unwrap();
        conn.execute_batch(MIGRATION_V1).unwrap();
        conn.pragma_update(None, "user_version", 1).unwrap();
        conn.execute_batch(
            "INSERT INTO tracks (source_path, filename, ext, size_bytes, mtime, scanned_at)
             VALUES ('/music/a.mp3', 'a.mp3', 'mp3', 10, 20, 30);",
        )
        .unwrap();

        migrate(&conn).unwrap();

        let version: i64 = conn
            .pragma_query_value(None, "user_version", |r| r.get(0))
            .unwrap();
        assert_eq!(version, LATEST_VERSION);

        let (filename, art): (String, Option<i64>) = conn
            .query_row("SELECT filename, has_embedded_cover FROM tracks", [], |r| {
                Ok((r.get(0)?, r.get(1)?))
            })
            .unwrap();
        assert_eq!(filename, "a.mp3", "the existing row survives the upgrade");
        assert_eq!(art, None, "the new column is NULL, the drain sentinel");
    }

    /// A v2 DB with a row upgrades to v3 additively: the row survives and its new `missing_at`
    /// reads NULL, which already means present.
    #[test]
    fn v2_db_with_rows_migrates_additively() {
        let conn = Connection::open_in_memory().unwrap();
        conn.execute_batch(MIGRATION_V1).unwrap();
        conn.execute_batch(MIGRATION_V2).unwrap();
        conn.pragma_update(None, "user_version", 2).unwrap();
        conn.execute_batch(
            "INSERT INTO tracks (source_path, filename, ext, size_bytes, mtime, scanned_at)
             VALUES ('/music/a.mp3', 'a.mp3', 'mp3', 10, 20, 30);",
        )
        .unwrap();

        migrate(&conn).unwrap();

        let version: i64 = conn
            .pragma_query_value(None, "user_version", |r| r.get(0))
            .unwrap();
        assert_eq!(version, LATEST_VERSION);

        let (filename, missing): (String, Option<i64>) = conn
            .query_row("SELECT filename, missing_at FROM tracks", [], |r| {
                Ok((r.get(0)?, r.get(1)?))
            })
            .unwrap();
        assert_eq!(filename, "a.mp3", "the existing row survives the upgrade");
        assert_eq!(
            missing, None,
            "missing_at defaults to NULL, meaning present"
        );

        for table in ["albums", "album_tracks"] {
            let found: i64 = conn
                .query_row(
                    "SELECT COUNT(*) FROM sqlite_master WHERE type = 'table' AND name = ?1",
                    [table],
                    |r| r.get(0),
                )
                .unwrap();
            assert_eq!(found, 1, "table {table} should exist after v3");
        }
    }

    /// A v3 DB with a row upgrades to v4 additively: the row survives and its new `display_path`
    /// reads NULL until a scan captures it, and the empty `settings` store is created.
    #[test]
    fn v3_db_with_rows_migrates_additively() {
        let conn = Connection::open_in_memory().unwrap();
        conn.execute_batch(MIGRATION_V1).unwrap();
        conn.execute_batch(MIGRATION_V2).unwrap();
        conn.execute_batch(MIGRATION_V3).unwrap();
        conn.pragma_update(None, "user_version", 3).unwrap();
        conn.execute_batch(
            "INSERT INTO tracks (source_path, filename, ext, size_bytes, mtime, scanned_at)
             VALUES ('/music/a.mp3', 'a.mp3', 'mp3', 10, 20, 30);",
        )
        .unwrap();

        migrate(&conn).unwrap();

        let version: i64 = conn
            .pragma_query_value(None, "user_version", |r| r.get(0))
            .unwrap();
        assert_eq!(version, LATEST_VERSION);

        let (filename, display): (String, Option<String>) = conn
            .query_row("SELECT filename, display_path FROM tracks", [], |r| {
                Ok((r.get(0)?, r.get(1)?))
            })
            .unwrap();
        assert_eq!(filename, "a.mp3", "the existing row survives the upgrade");
        assert_eq!(
            display, None,
            "display_path is NULL until a scan captures it"
        );

        let settings: i64 = conn
            .query_row(
                "SELECT COUNT(*) FROM sqlite_master WHERE type = 'table' AND name = 'settings'",
                [],
                |r| r.get(0),
            )
            .unwrap();
        assert_eq!(settings, 1, "the settings store exists after v4");
    }

    /// A v4 DB with an album upgrades to v5 additively: the album row survives and its new `kind`
    /// backfills to 'album', since every pre-single album is a plain album.
    #[test]
    fn v4_db_with_rows_migrates_additively() {
        let conn = Connection::open_in_memory().unwrap();
        conn.execute_batch(MIGRATION_V1).unwrap();
        conn.execute_batch(MIGRATION_V2).unwrap();
        conn.execute_batch(MIGRATION_V3).unwrap();
        conn.execute_batch(MIGRATION_V4).unwrap();
        conn.pragma_update(None, "user_version", 4).unwrap();
        conn.execute_batch(
            "INSERT INTO albums (id, title, created_at, updated_at) VALUES (1, 'T', 0, 0);",
        )
        .unwrap();

        migrate(&conn).unwrap();

        let version: i64 = conn
            .pragma_query_value(None, "user_version", |r| r.get(0))
            .unwrap();
        assert_eq!(version, LATEST_VERSION);

        let (title, kind): (String, String) = conn
            .query_row("SELECT title, kind FROM albums", [], |r| {
                Ok((r.get(0)?, r.get(1)?))
            })
            .unwrap();
        assert_eq!(title, "T", "the existing album survives the upgrade");
        assert_eq!(kind, "album", "the new column backfills to 'album'");
    }

    /// A v5 DB with a workspace and a track upgrades to v6 additively: the one workspace seeds a
    /// root (its `root_key` left NULL for the Rust-side fill), and the existing track backfills to
    /// that root's id, the true prior state of a single-workspace index.
    #[test]
    fn v5_db_with_rows_migrates_additively() {
        let conn = Connection::open_in_memory().unwrap();
        conn.execute_batch(MIGRATION_V1).unwrap();
        conn.execute_batch(MIGRATION_V2).unwrap();
        conn.execute_batch(MIGRATION_V3).unwrap();
        conn.execute_batch(MIGRATION_V4).unwrap();
        conn.execute_batch(MIGRATION_V5).unwrap();
        conn.pragma_update(None, "user_version", 5).unwrap();
        conn.execute_batch(
            "UPDATE meta SET workspace_root = '/music' WHERE id = 1;
             INSERT INTO tracks (source_path, filename, ext, size_bytes, mtime, scanned_at)
             VALUES ('/music/a.mp3', 'a.mp3', 'mp3', 10, 20, 30);",
        )
        .unwrap();

        migrate(&conn).unwrap();

        let version: i64 = conn
            .pragma_query_value(None, "user_version", |r| r.get(0))
            .unwrap();
        assert_eq!(version, LATEST_VERSION);

        let (root_id, path, key): (i64, String, Option<String>) = conn
            .query_row("SELECT id, path, root_key FROM roots", [], |r| {
                Ok((r.get(0)?, r.get(1)?, r.get(2)?))
            })
            .unwrap();
        assert_eq!(path, "/music", "the workspace seeds the first root");
        assert_eq!(
            key, None,
            "root_key is filled Rust-side, not in the migration"
        );

        let stamped: Option<i64> = conn
            .query_row("SELECT root_id FROM tracks", [], |r| r.get(0))
            .unwrap();
        assert_eq!(
            stamped,
            Some(root_id),
            "the existing track backfills to the seeded root"
        );
    }

    /// A v6 DB with an album_tracks override upgrades to v7 additively: the three per-track edit
    /// tables exist and the stored `title_override` is carried into `track_edits`.
    #[test]
    fn v6_db_with_rows_migrates_additively() {
        let conn = Connection::open_in_memory().unwrap();
        conn.execute_batch(MIGRATION_V1).unwrap();
        conn.execute_batch(MIGRATION_V2).unwrap();
        conn.execute_batch(MIGRATION_V3).unwrap();
        conn.execute_batch(MIGRATION_V4).unwrap();
        conn.execute_batch(MIGRATION_V5).unwrap();
        conn.execute_batch(MIGRATION_V6).unwrap();
        conn.pragma_update(None, "user_version", 6).unwrap();
        conn.execute_batch(
            "INSERT INTO tracks (id, source_path, filename, ext, size_bytes, mtime, scanned_at)
             VALUES (1, '/music/a.mp3', 'a.mp3', 'mp3', 10, 20, 30);
             INSERT INTO albums (id, created_at, updated_at) VALUES (1, 0, 0);
             INSERT INTO album_tracks (album_id, track_id, track_no, disc_no, title_override)
             VALUES (1, 1, 1, 1, 'Edited Title');",
        )
        .unwrap();

        migrate(&conn).unwrap();

        let version: i64 = conn
            .pragma_query_value(None, "user_version", |r| r.get(0))
            .unwrap();
        assert_eq!(version, LATEST_VERSION);

        for table in ["track_edits", "genres", "track_genres"] {
            let found: i64 = conn
                .query_row(
                    "SELECT COUNT(*) FROM sqlite_master WHERE type = 'table' AND name = ?1",
                    [table],
                    |r| r.get(0),
                )
                .unwrap();
            assert_eq!(found, 1, "table {table} should exist after v7");
        }

        let title: Option<String> = conn
            .query_row(
                "SELECT title FROM track_edits WHERE track_id = 1",
                [],
                |r| r.get(0),
            )
            .unwrap();
        assert_eq!(
            title.as_deref(),
            Some("Edited Title"),
            "the stored override carried into track_edits"
        );
    }

    /// A v7 DB upgrades to v8 by dropping the dead album_tracks override columns: the membership row
    /// survives with its track_no, and title_override/artist_override/disc_no are gone from the table.
    #[test]
    fn v7_db_drops_dead_album_track_columns() {
        let conn = Connection::open_in_memory().unwrap();
        conn.execute_batch(MIGRATION_V1).unwrap();
        conn.execute_batch(MIGRATION_V2).unwrap();
        conn.execute_batch(MIGRATION_V3).unwrap();
        conn.execute_batch(MIGRATION_V4).unwrap();
        conn.execute_batch(MIGRATION_V5).unwrap();
        conn.execute_batch(MIGRATION_V6).unwrap();
        conn.execute_batch(MIGRATION_V7).unwrap();
        conn.pragma_update(None, "user_version", 7).unwrap();
        conn.execute_batch(
            "INSERT INTO tracks (id, source_path, filename, ext, size_bytes, mtime, scanned_at)
             VALUES (1, '/music/a.mp3', 'a.mp3', 'mp3', 10, 20, 30);
             INSERT INTO albums (id, created_at, updated_at) VALUES (1, 0, 0);
             INSERT INTO album_tracks (album_id, track_id, track_no, disc_no, title_override)
             VALUES (1, 1, 5, 1, 'Stale Override');",
        )
        .unwrap();

        migrate(&conn).unwrap();

        let version: i64 = conn
            .pragma_query_value(None, "user_version", |r| r.get(0))
            .unwrap();
        assert_eq!(version, LATEST_VERSION);

        // The membership row survives the drop; v14 then renumbers its lone disc from 1.
        let track_no: i64 = conn
            .query_row(
                "SELECT track_no FROM album_tracks WHERE track_id = 1",
                [],
                |r| r.get(0),
            )
            .unwrap();
        assert_eq!(track_no, 1, "the membership row survives, numbered on its disc");

        // The three retired columns are gone.
        for col in ["title_override", "artist_override", "disc_no"] {
            let present: i64 = conn
                .query_row(
                    "SELECT COUNT(*) FROM pragma_table_info('album_tracks') WHERE name = ?1",
                    [col],
                    |r| r.get(0),
                )
                .unwrap();
            assert_eq!(present, 0, "column {col} should be dropped after v8");
        }
    }

    /// A v8 DB upgrades to v9 with the playlist tables: a track indexed at v8 survives, the same
    /// track sits in one playlist twice as two distinct slots (duplicates are intentional), deleting
    /// the track cascades its slots while the playlist stays, and deleting the playlist cascades the
    /// rest. The playlist rows are inserted after the migrate, since the tables do not exist at v8.
    #[test]
    fn v8_db_migrates_to_playlists_allowing_duplicate_slots() {
        let conn = Connection::open_in_memory().unwrap();
        conn.execute_batch("PRAGMA foreign_keys = ON;").unwrap();
        conn.execute_batch(MIGRATION_V1).unwrap();
        conn.execute_batch(MIGRATION_V2).unwrap();
        conn.execute_batch(MIGRATION_V3).unwrap();
        conn.execute_batch(MIGRATION_V4).unwrap();
        conn.execute_batch(MIGRATION_V5).unwrap();
        conn.execute_batch(MIGRATION_V6).unwrap();
        conn.execute_batch(MIGRATION_V7).unwrap();
        conn.execute_batch(MIGRATION_V8).unwrap();
        conn.pragma_update(None, "user_version", 8).unwrap();
        conn.execute_batch(
            "INSERT INTO tracks (id, source_path, filename, ext, size_bytes, mtime, scanned_at)
             VALUES (1, '/music/a.mp3', 'a.mp3', 'mp3', 10, 20, 30);",
        )
        .unwrap();

        migrate(&conn).unwrap();

        let version: i64 = conn
            .pragma_query_value(None, "user_version", |r| r.get(0))
            .unwrap();
        assert_eq!(version, LATEST_VERSION);

        for table in ["playlists", "playlist_tracks"] {
            let found: i64 = conn
                .query_row(
                    "SELECT COUNT(*) FROM sqlite_master WHERE type = 'table' AND name = ?1",
                    [table],
                    |r| r.get(0),
                )
                .unwrap();
            assert_eq!(found, 1, "table {table} should exist after v9");
        }

        // The same track sits in one playlist twice: two rows keyed on distinct slot ids.
        conn.execute_batch(
            "INSERT INTO playlists (id, created_at, updated_at) VALUES (1, 0, 0);
             INSERT INTO playlist_tracks (playlist_id, track_id, position) VALUES (1, 1, 1);
             INSERT INTO playlist_tracks (playlist_id, track_id, position) VALUES (1, 1, 2);",
        )
        .unwrap();
        let slots: i64 = conn
            .query_row(
                "SELECT COUNT(*) FROM playlist_tracks WHERE playlist_id = 1 AND track_id = 1",
                [],
                |r| r.get(0),
            )
            .unwrap();
        assert_eq!(slots, 2, "the same track sits twice as two distinct slots");

        // Deleting the track cascades its slots but leaves the playlist row.
        conn.execute("DELETE FROM tracks WHERE id = 1", []).unwrap();
        let after_track: i64 = conn
            .query_row("SELECT COUNT(*) FROM playlist_tracks", [], |r| r.get(0))
            .unwrap();
        assert_eq!(after_track, 0, "deleting a track cascades its slots");
        let playlists: i64 = conn
            .query_row("SELECT COUNT(*) FROM playlists", [], |r| r.get(0))
            .unwrap();
        assert_eq!(playlists, 1, "the playlist row survives a track delete");

        // A fresh slot, then deleting the playlist cascades it away.
        conn.execute_batch(
            "INSERT INTO tracks (id, source_path, filename, ext, size_bytes, mtime, scanned_at)
             VALUES (2, '/music/b.mp3', 'b.mp3', 'mp3', 10, 20, 30);
             INSERT INTO playlist_tracks (playlist_id, track_id, position) VALUES (1, 2, 1);",
        )
        .unwrap();
        conn.execute("DELETE FROM playlists WHERE id = 1", [])
            .unwrap();
        let after_playlist: i64 = conn
            .query_row("SELECT COUNT(*) FROM playlist_tracks", [], |r| r.get(0))
            .unwrap();
        assert_eq!(after_playlist, 0, "deleting a playlist cascades its slots");
    }

    /// A v9 DB with a playlist upgrades to v10 additively: the playlist row survives and its new
    /// `description` and `cover_id` both read NULL, unset until the user sets them.
    #[test]
    fn v9_db_with_rows_migrates_additively() {
        let conn = Connection::open_in_memory().unwrap();
        conn.execute_batch(MIGRATION_V1).unwrap();
        conn.execute_batch(MIGRATION_V2).unwrap();
        conn.execute_batch(MIGRATION_V3).unwrap();
        conn.execute_batch(MIGRATION_V4).unwrap();
        conn.execute_batch(MIGRATION_V5).unwrap();
        conn.execute_batch(MIGRATION_V6).unwrap();
        conn.execute_batch(MIGRATION_V7).unwrap();
        conn.execute_batch(MIGRATION_V8).unwrap();
        conn.execute_batch(MIGRATION_V9).unwrap();
        conn.pragma_update(None, "user_version", 9).unwrap();
        conn.execute_batch(
            "INSERT INTO playlists (id, name, created_at, updated_at) VALUES (1, 'Mix', 0, 0);",
        )
        .unwrap();

        migrate(&conn).unwrap();

        let version: i64 = conn
            .pragma_query_value(None, "user_version", |r| r.get(0))
            .unwrap();
        assert_eq!(version, LATEST_VERSION);

        let (name, description, cover): (String, Option<String>, Option<i64>) = conn
            .query_row(
                "SELECT name, description, cover_id FROM playlists",
                [],
                |r| Ok((r.get(0)?, r.get(1)?, r.get(2)?)),
            )
            .unwrap();
        assert_eq!(name, "Mix", "the existing playlist survives the upgrade");
        assert_eq!(description, None, "description defaults to NULL, unset");
        assert_eq!(cover, None, "cover_id defaults to NULL, unset");
    }

    /// A v10 DB with an album membership upgrades to v11 additively: the membership row survives and
    /// its new `keep_own_cover` backfills to 0, the container-cover default every member had before.
    #[test]
    fn v10_db_with_rows_migrates_additively() {
        let conn = Connection::open_in_memory().unwrap();
        conn.execute_batch(MIGRATION_V1).unwrap();
        conn.execute_batch(MIGRATION_V2).unwrap();
        conn.execute_batch(MIGRATION_V3).unwrap();
        conn.execute_batch(MIGRATION_V4).unwrap();
        conn.execute_batch(MIGRATION_V5).unwrap();
        conn.execute_batch(MIGRATION_V6).unwrap();
        conn.execute_batch(MIGRATION_V7).unwrap();
        conn.execute_batch(MIGRATION_V8).unwrap();
        conn.execute_batch(MIGRATION_V9).unwrap();
        conn.execute_batch(MIGRATION_V10).unwrap();
        conn.pragma_update(None, "user_version", 10).unwrap();
        conn.execute_batch(
            "INSERT INTO tracks (id, source_path, filename, ext, size_bytes, mtime, scanned_at)
             VALUES (1, '/music/a.mp3', 'a.mp3', 'mp3', 10, 20, 30);
             INSERT INTO albums (id, created_at, updated_at) VALUES (1, 0, 0);
             INSERT INTO album_tracks (album_id, track_id, track_no) VALUES (1, 1, 1);",
        )
        .unwrap();

        migrate(&conn).unwrap();

        let version: i64 = conn
            .pragma_query_value(None, "user_version", |r| r.get(0))
            .unwrap();
        assert_eq!(version, LATEST_VERSION);

        let (track_no, keep): (i64, i64) = conn
            .query_row(
                "SELECT track_no, keep_own_cover FROM album_tracks WHERE track_id = 1",
                [],
                |r| Ok((r.get(0)?, r.get(1)?)),
            )
            .unwrap();
        assert_eq!(track_no, 1, "the membership row survives the upgrade");
        assert_eq!(keep, 0, "keep_own_cover defaults to 0, the container cover");
    }

    /// A v11 DB with a track upgrades to v12 additively: the track row survives, the new
    /// `track_covers` table exists, and the track carries no binding until the user assigns one.
    #[test]
    fn v11_db_with_rows_migrates_additively() {
        let conn = Connection::open_in_memory().unwrap();
        conn.execute_batch(MIGRATION_V1).unwrap();
        conn.execute_batch(MIGRATION_V2).unwrap();
        conn.execute_batch(MIGRATION_V3).unwrap();
        conn.execute_batch(MIGRATION_V4).unwrap();
        conn.execute_batch(MIGRATION_V5).unwrap();
        conn.execute_batch(MIGRATION_V6).unwrap();
        conn.execute_batch(MIGRATION_V7).unwrap();
        conn.execute_batch(MIGRATION_V8).unwrap();
        conn.execute_batch(MIGRATION_V9).unwrap();
        conn.execute_batch(MIGRATION_V10).unwrap();
        conn.execute_batch(MIGRATION_V11).unwrap();
        conn.pragma_update(None, "user_version", 11).unwrap();
        conn.execute_batch(
            "INSERT INTO tracks (id, source_path, filename, ext, size_bytes, mtime, scanned_at)
             VALUES (1, '/music/a.mp3', 'a.mp3', 'mp3', 10, 20, 30);",
        )
        .unwrap();

        migrate(&conn).unwrap();

        let version: i64 = conn
            .pragma_query_value(None, "user_version", |r| r.get(0))
            .unwrap();
        assert_eq!(version, LATEST_VERSION);

        let filename: String = conn
            .query_row("SELECT filename FROM tracks WHERE id = 1", [], |r| r.get(0))
            .unwrap();
        assert_eq!(filename, "a.mp3", "the existing row survives the upgrade");

        let found: i64 = conn
            .query_row(
                "SELECT COUNT(*) FROM sqlite_master WHERE type = 'table' AND name = 'track_covers'",
                [],
                |r| r.get(0),
            )
            .unwrap();
        assert_eq!(found, 1, "the track_covers table exists after v12");

        let bindings: i64 = conn
            .query_row("SELECT COUNT(*) FROM track_covers", [], |r| r.get(0))
            .unwrap();
        assert_eq!(bindings, 0, "no track carries an assigned cover yet");
    }

    /// A v12 DB with a track upgrades to v13 additively: the track row survives, the new `plays` table
    /// exists, it starts empty, and a play cascades away with its track.
    #[test]
    fn v12_db_with_rows_migrates_additively() {
        let conn = Connection::open_in_memory().unwrap();
        conn.execute_batch("PRAGMA foreign_keys = ON;").unwrap();
        conn.execute_batch(MIGRATION_V1).unwrap();
        conn.execute_batch(MIGRATION_V2).unwrap();
        conn.execute_batch(MIGRATION_V3).unwrap();
        conn.execute_batch(MIGRATION_V4).unwrap();
        conn.execute_batch(MIGRATION_V5).unwrap();
        conn.execute_batch(MIGRATION_V6).unwrap();
        conn.execute_batch(MIGRATION_V7).unwrap();
        conn.execute_batch(MIGRATION_V8).unwrap();
        conn.execute_batch(MIGRATION_V9).unwrap();
        conn.execute_batch(MIGRATION_V10).unwrap();
        conn.execute_batch(MIGRATION_V11).unwrap();
        conn.execute_batch(MIGRATION_V12).unwrap();
        conn.pragma_update(None, "user_version", 12).unwrap();
        conn.execute_batch(
            "INSERT INTO tracks (id, source_path, filename, ext, size_bytes, mtime, scanned_at)
             VALUES (1, '/music/a.mp3', 'a.mp3', 'mp3', 10, 20, 30);",
        )
        .unwrap();

        migrate(&conn).unwrap();

        let version: i64 = conn
            .pragma_query_value(None, "user_version", |r| r.get(0))
            .unwrap();
        assert_eq!(version, LATEST_VERSION);

        let filename: String = conn
            .query_row("SELECT filename FROM tracks WHERE id = 1", [], |r| r.get(0))
            .unwrap();
        assert_eq!(filename, "a.mp3", "the existing row survives the upgrade");

        let found: i64 = conn
            .query_row(
                "SELECT COUNT(*) FROM sqlite_master WHERE type = 'table' AND name = 'plays'",
                [],
                |r| r.get(0),
            )
            .unwrap();
        assert_eq!(found, 1, "the plays table exists after v13");

        let empty: i64 = conn
            .query_row("SELECT COUNT(*) FROM plays", [], |r| r.get(0))
            .unwrap();
        assert_eq!(empty, 0, "no play is recorded yet");

        // A recorded play cascades away when its track is deleted.
        conn.execute(
            "INSERT INTO plays (track_id, played_at, completed) VALUES (1, 100, 1)",
            [],
        )
        .unwrap();
        conn.execute("DELETE FROM tracks WHERE id = 1", []).unwrap();
        let after: i64 = conn
            .query_row("SELECT COUNT(*) FROM plays", [], |r| r.get(0))
            .unwrap();
        assert_eq!(after, 0, "deleting a track cascades its plays");
    }

    // A v13 DB, one step short of the per-disc renumbering repair.
    fn v13_db() -> Connection {
        let conn = Connection::open_in_memory().unwrap();
        conn.execute_batch("PRAGMA foreign_keys = ON;").unwrap();
        for step in [
            MIGRATION_V1,
            MIGRATION_V2,
            MIGRATION_V3,
            MIGRATION_V4,
            MIGRATION_V5,
            MIGRATION_V6,
            MIGRATION_V7,
            MIGRATION_V8,
            MIGRATION_V9,
            MIGRATION_V10,
            MIGRATION_V11,
            MIGRATION_V12,
            MIGRATION_V13,
        ] {
            conn.execute_batch(step).unwrap();
        }
        conn.pragma_update(None, "user_version", 13).unwrap();
        conn
    }

    // Inserts a track with the given raw disc tag.
    fn insert_track(conn: &Connection, id: i64, disc: Option<i64>) {
        conn.execute(
            "INSERT INTO tracks (id, source_path, filename, ext, size_bytes, mtime, scanned_at, raw_disc_no)
             VALUES (?1, '/music/' || ?1 || '.mp3', 'a.mp3', 'mp3', 10, 20, 30, ?2)",
            rusqlite::params![id, disc],
        )
        .unwrap();
    }

    // Every membership as (album_id, track_id, track_no), ordered for comparison.
    fn numbering(conn: &Connection) -> Vec<(i64, i64, Option<i64>)> {
        let mut stmt = conn
            .prepare(
                "SELECT album_id, track_id, track_no FROM album_tracks ORDER BY album_id, track_id",
            )
            .unwrap();
        stmt.query_map([], |r| Ok((r.get(0)?, r.get(1)?, r.get(2)?)))
            .unwrap()
            .collect::<rusqlite::Result<Vec<_>>>()
            .unwrap()
    }

    /// A v13 album numbered across its discs renumbers per disc: disc 1 keeps 1..3 and disc 2 restarts
    /// at 1. A disc edit wins over the raw tag, and no edit or album row is written.
    #[test]
    fn v13_renumbers_album_wide_numbering_per_disc() {
        let conn = v13_db();
        for (id, disc) in [(1, 1), (2, 1), (3, 1), (4, 2), (5, 1)] {
            insert_track(&conn, id, Some(disc));
        }
        conn.execute_batch(
            "INSERT INTO track_edits (track_id, disc_no, updated_at) VALUES (5, 2, 0);
             INSERT INTO albums (id, created_at, updated_at) VALUES (1, 0, 7);
             INSERT INTO album_tracks (album_id, track_id, track_no)
             VALUES (1, 1, 1), (1, 2, 2), (1, 3, 3), (1, 4, 4), (1, 5, 5);",
        )
        .unwrap();

        migrate(&conn).unwrap();

        assert_eq!(
            numbering(&conn),
            vec![
                (1, 1, Some(1)),
                (1, 2, Some(2)),
                (1, 3, Some(3)),
                (1, 4, Some(1)),
                (1, 5, Some(2)),
            ],
        );
        let (edit_disc, edits): (i64, i64) = conn
            .query_row(
                "SELECT disc_no, (SELECT COUNT(*) FROM track_edits) FROM track_edits WHERE track_id = 5",
                [],
                |r| Ok((r.get(0)?, r.get(1)?)),
            )
            .unwrap();
        assert_eq!((edit_disc, edits), (2, 1), "the edit layer is untouched");
        let updated_at: i64 = conn
            .query_row("SELECT updated_at FROM albums WHERE id = 1", [], |r| {
                r.get(0)
            })
            .unwrap();
        assert_eq!(updated_at, 7, "the album row is untouched");
    }

    /// A null track_no numbers first on its disc, where the drawer lists it, and a gapped disc closes
    /// up to 1..k in its existing order.
    #[test]
    fn v13_numbers_a_null_first_and_closes_gaps() {
        let conn = v13_db();
        for id in 1..=6 {
            insert_track(&conn, id, None);
        }
        conn.execute_batch(
            "INSERT INTO albums (id, created_at, updated_at) VALUES (1, 0, 0), (2, 0, 0);
             INSERT INTO album_tracks (album_id, track_id, track_no)
             VALUES (1, 1, 1), (1, 2, NULL), (1, 3, 2),
                    (2, 4, 7), (2, 5, 1), (2, 6, 3);",
        )
        .unwrap();

        migrate(&conn).unwrap();

        assert_eq!(
            numbering(&conn),
            vec![
                (1, 1, Some(2)),
                (1, 2, Some(1)),
                (1, 3, Some(3)),
                (2, 4, Some(3)),
                (2, 5, Some(1)),
                (2, 6, Some(2)),
            ],
        );
    }

    /// An album already numbered per disc and a single keep their rows, and re-running the repair
    /// changes nothing.
    #[test]
    fn v13_leaves_correct_numbering_alone_and_is_idempotent() {
        let conn = v13_db();
        for (id, disc) in [(1, Some(1)), (2, Some(1)), (3, Some(2)), (4, None)] {
            insert_track(&conn, id, disc);
        }
        conn.execute_batch(
            "INSERT INTO albums (id, kind, created_at, updated_at)
             VALUES (1, 'album', 0, 0), (2, 'single', 0, 0);
             INSERT INTO album_tracks (album_id, track_id, track_no)
             VALUES (1, 1, 1), (1, 2, 2), (1, 3, 1), (2, 4, 1);",
        )
        .unwrap();
        let before = numbering(&conn);

        migrate(&conn).unwrap();
        assert_eq!(numbering(&conn), before);

        conn.execute_batch(MIGRATION_V14).unwrap();
        assert_eq!(numbering(&conn), before);
    }

    /// A v14 DB with rows upgrades to v15 additively: every existing row survives and the new
    /// `export_ledger` table exists empty.
    #[test]
    fn v14_db_with_rows_migrates_additively() {
        let conn = v13_db();
        conn.execute_batch(MIGRATION_V14).unwrap();
        conn.pragma_update(None, "user_version", 14).unwrap();
        insert_track(&conn, 1, Some(1));
        insert_track(&conn, 2, None);
        conn.execute_batch(
            "INSERT INTO albums (id, created_at, updated_at) VALUES (1, 0, 0);
             INSERT INTO album_tracks (album_id, track_id, track_no) VALUES (1, 1, 1), (1, 2, 2);
             INSERT INTO plays (track_id, played_at, completed) VALUES (1, 100, 1);",
        )
        .unwrap();
        let before = numbering(&conn);

        migrate(&conn).unwrap();

        let version: i64 = conn
            .pragma_query_value(None, "user_version", |r| r.get(0))
            .unwrap();
        assert_eq!(version, LATEST_VERSION);

        let counts: (i64, i64, i64) = conn
            .query_row(
                "SELECT (SELECT COUNT(*) FROM tracks), (SELECT COUNT(*) FROM albums),
                        (SELECT COUNT(*) FROM plays)",
                [],
                |r| Ok((r.get(0)?, r.get(1)?, r.get(2)?)),
            )
            .unwrap();
        assert_eq!(counts, (2, 1, 1), "every existing row survives the upgrade");
        assert_eq!(numbering(&conn), before, "the membership is untouched");

        let ledger: i64 = conn
            .query_row("SELECT COUNT(*) FROM export_ledger", [], |r| r.get(0))
            .unwrap();
        assert_eq!(ledger, 0, "the export record starts empty");
    }

    /// A v15 DB with rows upgrades to v16 additively: every existing row survives and the new
    /// `duplicate_dismissals` table exists empty.
    #[test]
    fn v15_db_with_rows_migrates_additively() {
        let conn = v13_db();
        conn.execute_batch(MIGRATION_V14).unwrap();
        conn.execute_batch(MIGRATION_V15).unwrap();
        conn.pragma_update(None, "user_version", 15).unwrap();
        insert_track(&conn, 1, Some(1));
        insert_track(&conn, 2, None);
        conn.execute_batch(
            "INSERT INTO albums (id, created_at, updated_at) VALUES (1, 0, 0);
             INSERT INTO album_tracks (album_id, track_id, track_no) VALUES (1, 1, 1), (1, 2, 2);
             INSERT INTO plays (track_id, played_at, completed) VALUES (1, 100, 1);
             INSERT INTO playlists (id, created_at, updated_at) VALUES (1, 0, 0);
             INSERT INTO playlist_tracks (playlist_id, track_id, position) VALUES (1, 2, 1);
             INSERT INTO export_ledger (dest_key, rel_path, fingerprint, exported_at)
                 VALUES ('d', 'a.mp3', 'f', 1);",
        )
        .unwrap();
        let before = numbering(&conn);

        migrate(&conn).unwrap();

        let version: i64 = conn
            .pragma_query_value(None, "user_version", |r| r.get(0))
            .unwrap();
        assert_eq!(version, LATEST_VERSION);

        let counts: (i64, i64, i64, i64, i64) = conn
            .query_row(
                "SELECT (SELECT COUNT(*) FROM tracks), (SELECT COUNT(*) FROM albums),
                        (SELECT COUNT(*) FROM plays), (SELECT COUNT(*) FROM playlist_tracks),
                        (SELECT COUNT(*) FROM export_ledger)",
                [],
                |r| Ok((r.get(0)?, r.get(1)?, r.get(2)?, r.get(3)?, r.get(4)?)),
            )
            .unwrap();
        assert_eq!(
            counts,
            (2, 1, 1, 1, 1),
            "every existing row survives the upgrade"
        );
        assert_eq!(numbering(&conn), before, "the membership is untouched");

        let dismissals: i64 = conn
            .query_row("SELECT COUNT(*) FROM duplicate_dismissals", [], |r| {
                r.get(0)
            })
            .unwrap();
        assert_eq!(dismissals, 0, "the dismissal set starts empty");

        let reversed = conn.execute(
            "INSERT INTO duplicate_dismissals (track_lo, track_hi, dismissed_at) VALUES (2, 1, 0)",
            [],
        );
        assert!(reversed.is_err(), "a reversed pair is rejected");
    }

    /// A v17 DB with rows upgrades to v18 additively: every row survives and the nine loudness
    /// columns read NULL.
    #[test]
    fn v17_db_with_rows_migrates_additively() {
        let conn = v13_db();
        for step in [MIGRATION_V14, MIGRATION_V15, MIGRATION_V16, MIGRATION_V17] {
            conn.execute_batch(step).unwrap();
        }
        conn.pragma_update(None, "user_version", 17).unwrap();
        insert_track(&conn, 1, Some(1));
        insert_track(&conn, 2, None);

        migrate(&conn).unwrap();

        let version: i64 = conn
            .pragma_query_value(None, "user_version", |r| r.get(0))
            .unwrap();
        assert_eq!(version, LATEST_VERSION);

        let rows: i64 = conn
            .query_row("SELECT COUNT(*) FROM tracks", [], |r| r.get(0))
            .unwrap();
        assert_eq!(rows, 2, "every existing row survives the upgrade");

        let unknown: i64 = conn
            .query_row(
                "SELECT COUNT(*) FROM tracks
                 WHERE rg_track_gain IS NULL AND rg_track_peak IS NULL AND rg_album_gain IS NULL
                   AND rg_album_peak IS NULL AND gain_tags_read IS NULL AND loudness_lufs IS NULL
                   AND loudness_peak IS NULL AND loudness_size IS NULL AND loudness_mtime IS NULL",
                [],
                |r| r.get(0),
            )
            .unwrap();
        assert_eq!(unknown, 2, "every new column starts NULL");
    }

    /// A v18 DB with rows upgrades to v19 additively: every row survives with its other columns intact
    /// and the three art-key columns read NULL, unknown.
    #[test]
    fn v18_db_with_rows_migrates_additively() {
        let conn = v13_db();
        for step in [
            MIGRATION_V14,
            MIGRATION_V15,
            MIGRATION_V16,
            MIGRATION_V17,
            MIGRATION_V18,
        ] {
            conn.execute_batch(step).unwrap();
        }
        conn.pragma_update(None, "user_version", 18).unwrap();
        insert_track(&conn, 1, Some(1));
        insert_track(&conn, 2, None);
        conn.execute(
            "UPDATE tracks SET has_embedded_cover = 1, gain_tags_read = 1 WHERE id = 1",
            [],
        )
        .unwrap();

        migrate(&conn).unwrap();

        let version: i64 = conn
            .pragma_query_value(None, "user_version", |r| r.get(0))
            .unwrap();
        assert_eq!(version, LATEST_VERSION);

        let kept: (i64, Option<i64>, Option<i64>, i64, i64) = conn
            .query_row(
                "SELECT COUNT(*), MAX(has_embedded_cover), MAX(gain_tags_read), MAX(size_bytes),
                        MAX(mtime)
                 FROM tracks",
                [],
                |r| Ok((r.get(0)?, r.get(1)?, r.get(2)?, r.get(3)?, r.get(4)?)),
            )
            .unwrap();
        assert_eq!(
            kept,
            (2, Some(1), Some(1), 10, 20),
            "every row survives with its other columns intact"
        );

        let unknown: i64 = conn
            .query_row(
                "SELECT COUNT(*) FROM tracks
                 WHERE art_hash IS NULL AND art_width IS NULL AND art_height IS NULL",
                [],
                |r| r.get(0),
            )
            .unwrap();
        assert_eq!(unknown, 2, "every art-key column starts NULL");
    }

    /// A v19 DB with rows upgrades to v20 additively: every row survives, `albums.visualizer` reads
    /// NULL, and `track_visualizers` exists empty.
    #[test]
    fn v19_db_with_rows_migrates_additively() {
        let conn = v13_db();
        for step in [
            MIGRATION_V14,
            MIGRATION_V15,
            MIGRATION_V16,
            MIGRATION_V17,
            MIGRATION_V18,
            MIGRATION_V19,
        ] {
            conn.execute_batch(step).unwrap();
        }
        conn.pragma_update(None, "user_version", 19).unwrap();
        insert_track(&conn, 1, Some(1));
        insert_track(&conn, 2, None);
        conn.execute(
            "INSERT INTO albums (title, created_at, updated_at) VALUES ('Keep', 1, 2)",
            [],
        )
        .unwrap();

        migrate(&conn).unwrap();

        let version: i64 = conn
            .pragma_query_value(None, "user_version", |r| r.get(0))
            .unwrap();
        assert_eq!(version, LATEST_VERSION);

        let tracks: i64 = conn
            .query_row("SELECT COUNT(*) FROM tracks", [], |r| r.get(0))
            .unwrap();
        assert_eq!(tracks, 2, "every track survives");

        let album: (String, Option<String>) = conn
            .query_row("SELECT title, visualizer FROM albums", [], |r| {
                Ok((r.get(0)?, r.get(1)?))
            })
            .unwrap();
        assert_eq!(
            album,
            ("Keep".to_string(), None),
            "the album survives with no default"
        );

        let found: i64 = conn
            .query_row(
                "SELECT COUNT(*) FROM sqlite_master WHERE type = 'table' AND name = 'track_visualizers'",
                [],
                |r| r.get(0),
            )
            .unwrap();
        assert_eq!(found, 1, "the track_visualizers table exists after v20");
        let rows: i64 = conn
            .query_row("SELECT COUNT(*) FROM track_visualizers", [], |r| r.get(0))
            .unwrap();
        assert_eq!(rows, 0, "no track carries a default until one is set");
    }

    /// A v20 DB with rows upgrades to v21 additively: every row survives and `scan_issues` exists
    /// empty, with both its indexes.
    #[test]
    fn v20_db_with_rows_migrates_additively() {
        let conn = v13_db();
        for step in [
            MIGRATION_V14,
            MIGRATION_V15,
            MIGRATION_V16,
            MIGRATION_V17,
            MIGRATION_V18,
            MIGRATION_V19,
            MIGRATION_V20,
        ] {
            conn.execute_batch(step).unwrap();
        }
        conn.pragma_update(None, "user_version", 20).unwrap();
        conn.execute(
            "INSERT INTO roots (root_key, path, added_at) VALUES ('/music', '/Music', 1)",
            [],
        )
        .unwrap();
        insert_track(&conn, 1, Some(1));
        insert_track(&conn, 2, None);
        conn.execute(
            "INSERT INTO albums (title, created_at, updated_at, visualizer) VALUES ('Keep', 1, 2, 'ridge')",
            [],
        )
        .unwrap();

        migrate(&conn).unwrap();

        let version: i64 = conn
            .pragma_query_value(None, "user_version", |r| r.get(0))
            .unwrap();
        assert_eq!(version, LATEST_VERSION);

        let count = |sql: &str| -> i64 { conn.query_row(sql, [], |r| r.get(0)).unwrap() };
        assert_eq!(count("SELECT COUNT(*) FROM tracks"), 2, "every track survives");
        assert_eq!(count("SELECT COUNT(*) FROM roots"), 1, "the root survives");
        let album: (String, Option<String>) = conn
            .query_row("SELECT title, visualizer FROM albums", [], |r| {
                Ok((r.get(0)?, r.get(1)?))
            })
            .unwrap();
        assert_eq!(album, ("Keep".to_string(), Some("ridge".to_string())));

        assert_eq!(
            count("SELECT COUNT(*) FROM scan_issues"),
            0,
            "no issue is recorded until a scan finds one"
        );
        assert_eq!(
            count(
                "SELECT COUNT(*) FROM sqlite_master
                 WHERE type = 'index' AND name IN ('idx_scan_issues_root', 'idx_scan_issues_track')"
            ),
            2
        );
    }

    // ---- v22 playlist_tracks rebuild ----

    // Brings a blank connection to v21 with foreign keys on, the state of a library before v22.
    fn to_v21(conn: &Connection) {
        conn.execute_batch("PRAGMA foreign_keys = ON;").unwrap();
        for step in [
            MIGRATION_V1,
            MIGRATION_V2,
            MIGRATION_V3,
            MIGRATION_V4,
            MIGRATION_V5,
            MIGRATION_V6,
            MIGRATION_V7,
            MIGRATION_V8,
            MIGRATION_V9,
            MIGRATION_V10,
            MIGRATION_V11,
            MIGRATION_V12,
            MIGRATION_V13,
            MIGRATION_V14,
            MIGRATION_V15,
            MIGRATION_V16,
            MIGRATION_V17,
            MIGRATION_V18,
            MIGRATION_V19,
            MIGRATION_V20,
            MIGRATION_V21,
        ] {
            conn.execute_batch(step).unwrap();
        }
        conn.pragma_update(None, "user_version", 21).unwrap();
    }

    fn v21_db() -> Connection {
        let conn = Connection::open_in_memory().unwrap();
        to_v21(&conn);
        conn
    }

    // Two playlists over four tracks: track 1 held twice in one playlist and once in the other,
    // positions with a gap and a repeat, track 3 a member of album 1, track 4 missing on disk, plus
    // plays. Slot ids are sparse, topping out at 9.
    fn seed_playlists(conn: &Connection) {
        for id in 1..=4 {
            insert_track(conn, id, None);
        }
        conn.execute_batch(
            "UPDATE tracks SET missing_at = 50 WHERE id = 4;
             INSERT INTO albums (id, title, created_at, updated_at) VALUES (1, 'Keep', 0, 0);
             INSERT INTO album_tracks (album_id, track_id, track_no) VALUES (1, 3, 1);
             INSERT INTO playlists (id, name, created_at, updated_at)
             VALUES (1, 'One', 0, 0), (2, 'Two', 0, 0);
             INSERT INTO playlist_tracks (id, playlist_id, track_id, position)
             VALUES (1, 1, 1, 1), (2, 1, 2, 3), (3, 1, 1, 3), (5, 1, 3, 7),
                    (7, 2, 1, 2), (9, 2, 4, 1);
             INSERT INTO plays (track_id, played_at, completed) VALUES (1, 100, 1), (2, 200, 0);",
        )
        .unwrap();
    }

    // Every slot as (id, playlist_id, track_id, position), ordered by id.
    fn slot_dump(conn: &Connection) -> Vec<(i64, i64, i64, i64)> {
        let mut stmt = conn
            .prepare("SELECT id, playlist_id, track_id, position FROM playlist_tracks ORDER BY id")
            .unwrap();
        stmt.query_map([], |r| Ok((r.get(0)?, r.get(1)?, r.get(2)?, r.get(3)?)))
            .unwrap()
            .collect::<rusqlite::Result<Vec<_>>>()
            .unwrap()
    }

    fn user_version(conn: &Connection) -> i64 {
        conn.pragma_query_value(None, "user_version", |r| r.get(0))
            .unwrap()
    }

    fn foreign_keys(conn: &Connection) -> i64 {
        conn.pragma_query_value(None, "foreign_keys", |r| r.get(0))
            .unwrap()
    }

    fn count(conn: &Connection, sql: &str) -> i64 {
        conn.query_row(sql, [], |r| r.get(0)).unwrap()
    }

    // A fresh, empty directory of its own under the system temp directory.
    fn fresh_temp_dir(tag: &str) -> std::path::PathBuf {
        let dir = std::env::temp_dir().join(format!("plisto_v22_{tag}_{}", std::process::id()));
        let _ = std::fs::remove_dir_all(&dir);
        std::fs::create_dir_all(&dir).unwrap();
        dir
    }

    /// A v21 library with playlists rebuilds to v22 with every slot identical, the new columns at
    /// their prior state, the three indexes and a sound database. A second run changes nothing.
    #[test]
    fn v21_db_with_playlists_rebuilds_with_nothing_lost() {
        let conn = v21_db();
        seed_playlists(&conn);
        let before = slot_dump(&conn);

        migrate(&conn).unwrap();

        assert_eq!(user_version(&conn), LATEST_VERSION);
        assert_eq!(slot_dump(&conn), before, "every slot keeps its id and values");
        assert_eq!(
            count(
                &conn,
                "SELECT COUNT(*) FROM playlist_tracks WHERE album_id IS NULL AND keep_order = 0"
            ),
            6,
            "every slot is a track slot"
        );
        let indexes: Vec<String> = conn
            .prepare(
                "SELECT name FROM sqlite_master
                 WHERE type = 'index' AND tbl_name = 'playlist_tracks' ORDER BY name",
            )
            .unwrap()
            .query_map([], |r| r.get(0))
            .unwrap()
            .collect::<rusqlite::Result<_>>()
            .unwrap();
        assert_eq!(
            indexes,
            vec![
                "idx_playlist_tracks_album",
                "idx_playlist_tracks_playlist",
                "idx_playlist_tracks_track",
            ]
        );
        assert_eq!(
            count(
                &conn,
                "SELECT COUNT(*) FROM sqlite_master WHERE name = 'playlist_tracks_v22'"
            ),
            0
        );
        let integrity: String = conn
            .query_row("PRAGMA integrity_check", [], |r| r.get(0))
            .unwrap();
        assert_eq!(integrity, "ok");
        assert_eq!(count(&conn, "SELECT COUNT(*) FROM pragma_foreign_key_check"), 0);
        assert_eq!(foreign_keys(&conn), 1);
        assert_eq!(count(&conn, "SELECT COUNT(*) FROM plays"), 2, "plays survive");
        assert_eq!(count(&conn, "SELECT COUNT(*) FROM playlists"), 2);

        conn.execute(
            "INSERT INTO playlist_tracks (playlist_id, track_id, position) VALUES (1, 2, 8)",
            [],
        )
        .unwrap();
        assert!(conn.last_insert_rowid() > 9, "a new slot id never reuses a copied one");
        conn.execute("DELETE FROM playlist_tracks WHERE id > 9", [])
            .unwrap();

        let schema = |c: &Connection| -> String {
            c.query_row(
                "SELECT group_concat(sql, ';') FROM (SELECT sql FROM sqlite_master ORDER BY name)",
                [],
                |r| r.get(0),
            )
            .unwrap()
        };
        let after_first = schema(&conn);
        migrate(&conn).unwrap();
        assert_eq!(user_version(&conn), LATEST_VERSION);
        assert_eq!(schema(&conn), after_first, "a second run changes no schema");
        assert_eq!(slot_dump(&conn), before, "a second run changes no slot");
    }

    /// Deleting a track, an album or a playlist drops the v22 slots that point at it.
    #[test]
    fn v22_cascades_still_hold() {
        let conn = v21_db();
        seed_playlists(&conn);
        migrate(&conn).unwrap();
        conn.execute(
            "INSERT INTO playlist_tracks (id, playlist_id, album_id, keep_order, position)
             VALUES (20, 2, 1, 1, 3)",
            [],
        )
        .unwrap();

        conn.execute("DELETE FROM tracks WHERE id = 1", []).unwrap();
        assert_eq!(
            count(&conn, "SELECT COUNT(*) FROM playlist_tracks WHERE id IN (1, 3, 7)"),
            0,
            "a track delete drops its slots"
        );

        conn.execute("DELETE FROM albums WHERE id = 1", []).unwrap();
        assert_eq!(
            count(&conn, "SELECT COUNT(*) FROM playlist_tracks WHERE id = 20"),
            0,
            "an album delete drops its entries"
        );
        assert_eq!(
            count(&conn, "SELECT COUNT(*) FROM playlist_tracks WHERE id = 5"),
            1,
            "a member track's slot outlives its album"
        );

        conn.execute("DELETE FROM playlists WHERE id = 1", [])
            .unwrap();
        assert_eq!(
            count(&conn, "SELECT COUNT(*) FROM playlist_tracks WHERE playlist_id = 1"),
            0,
            "a playlist delete drops its slots"
        );
        assert_eq!(count(&conn, "SELECT COUNT(*) FROM playlist_tracks"), 1);
    }

    /// A slot names exactly one of a track and an album, and `keep_order` is 0 or 1.
    #[test]
    fn v22_check_refuses_both_or_neither_id() {
        let conn = v21_db();
        seed_playlists(&conn);
        migrate(&conn).unwrap();
        let insert = |track: Option<i64>, album: Option<i64>, keep: i64| {
            conn.execute(
                "INSERT INTO playlist_tracks (playlist_id, track_id, album_id, keep_order, position)
                 VALUES (1, ?1, ?2, ?3, 9)",
                rusqlite::params![track, album, keep],
            )
        };

        assert!(insert(Some(1), Some(1), 0).is_err(), "both ids are refused");
        assert!(insert(None, None, 0).is_err(), "neither id is refused");
        assert!(insert(None, Some(1), 2).is_err(), "keep_order 2 is refused");
        assert!(insert(None, Some(1), 1).is_ok(), "an album entry is accepted");
        assert!(insert(Some(2), None, 0).is_ok(), "a track slot is accepted");
    }

    /// A rebuild that fails after the drop and rename rolls back whole: the v21 table, its rows and
    /// its index are back, the version stays 21 and foreign keys are on again.
    #[test]
    fn v22_failure_leaves_v21_intact() {
        let conn = v21_db();
        seed_playlists(&conn);
        // Takes the name the rebuild's album index needs, so its last index fails.
        conn.execute_batch("CREATE INDEX idx_playlist_tracks_album ON tracks(id);")
            .unwrap();
        let before = slot_dump(&conn);

        let err = migrate(&conn).unwrap_err();
        assert!(
            err.to_string().contains("idx_playlist_tracks_album"),
            "the album index fails: {err}"
        );

        assert_eq!(user_version(&conn), 21);
        let columns: Vec<(String, i64)> = conn
            .prepare("SELECT name, \"notnull\" FROM pragma_table_info('playlist_tracks') ORDER BY cid")
            .unwrap()
            .query_map([], |r| Ok((r.get(0)?, r.get(1)?)))
            .unwrap()
            .collect::<rusqlite::Result<_>>()
            .unwrap();
        assert_eq!(
            columns,
            vec![
                ("id".to_string(), 0),
                ("playlist_id".to_string(), 1),
                ("track_id".to_string(), 1),
                ("position".to_string(), 1),
            ],
            "the v21 table is back"
        );
        assert_eq!(slot_dump(&conn), before, "every slot is back");
        assert_eq!(
            count(
                &conn,
                "SELECT COUNT(*) FROM sqlite_master WHERE name = 'playlist_tracks_v22'"
            ),
            0
        );
        assert_eq!(
            count(
                &conn,
                "SELECT COUNT(*) FROM sqlite_master WHERE type = 'index'
                 AND name = 'idx_playlist_tracks_playlist' AND tbl_name = 'playlist_tracks'"
            ),
            1
        );
        assert_eq!(foreign_keys(&conn), 1);
    }

    // ---- v24 file_write_batches rebuild ----

    // A v23 library with foreign keys on: three batches with sparse ids, a journal row and two undo
    // rows naming them, over one track.
    fn v23_db_with_batches() -> Connection {
        let conn = v21_db();
        migrate_v22(&conn).unwrap();
        migrate_v23(&conn).unwrap();
        insert_track(&conn, 1, None);
        conn.execute_batch(
            "INSERT INTO file_write_batches (id, kind, label, started_at, finished_at, files_written, undone_at)
             VALUES (3, 'trim', NULL, 100, 110, 1, NULL),
                    (7, 'stamp', 'Album', 200, NULL, 0, NULL),
                    (12, 'trim', 'Cut', 300, 310, 2, 320);
             INSERT INTO file_write_journal (op_id, batch_id, kind, root_id, rel_path, rel_key, temp_name,
                                             backup_name, pre_size, pre_mtime, phase, created_at)
             VALUES ('op1', 7, 'stamp', 1, 'a.mp3', 'a.mp3', 't', 'b', 10, 20, 'staged', 200);
             INSERT INTO file_write_undo (id, batch_id, kind, track_id, root_id, root_path, rel_path, title,
                                          post_size, post_mtime)
             VALUES (4, 3, 'trim', 1, 1, '/music', 'a.mp3', 'A', 10, 20),
                    (9, 12, 'trim', 1, 1, '/music', 'a.mp3', 'A', 11, 21);",
        )
        .unwrap();
        conn
    }

    type BatchRow = (
        i64,
        String,
        Option<String>,
        i64,
        Option<i64>,
        i64,
        Option<i64>,
    );

    fn batch_dump(conn: &Connection) -> Vec<BatchRow> {
        conn.prepare(
            "SELECT id, kind, label, started_at, finished_at, files_written, undone_at
             FROM file_write_batches ORDER BY id",
        )
        .unwrap()
        .query_map([], |r| {
            Ok((
                r.get(0)?,
                r.get(1)?,
                r.get(2)?,
                r.get(3)?,
                r.get(4)?,
                r.get(5)?,
                r.get(6)?,
            ))
        })
        .unwrap()
        .collect::<rusqlite::Result<_>>()
        .unwrap()
    }

    // Every journal and undo row as (table, key, batch_id).
    fn batch_refs(conn: &Connection) -> Vec<(String, String, i64)> {
        conn.prepare(
            "SELECT 'journal', op_id, batch_id FROM file_write_journal
             UNION ALL SELECT 'undo', CAST(id AS TEXT), batch_id FROM file_write_undo
             ORDER BY 1, 2",
        )
        .unwrap()
        .query_map([], |r| Ok((r.get(0)?, r.get(1)?, r.get(2)?)))
        .unwrap()
        .collect::<rusqlite::Result<_>>()
        .unwrap()
    }

    /// A v23 library rebuilds `file_write_batches` with every id and value kept, the journal and undo
    /// rows still pointing at them, `lyrics` accepted, and the lyrics columns NULL on existing tracks.
    #[test]
    fn v23_db_with_batches_rebuilds_with_nothing_lost() {
        let conn = v23_db_with_batches();
        let batches = batch_dump(&conn);
        let refs = batch_refs(&conn);

        let report = migrate(&conn).unwrap();

        assert_eq!((report.from, report.to), (23, LATEST_VERSION));
        assert_eq!(batch_dump(&conn), batches, "every batch keeps its id and values");
        assert_eq!(batch_refs(&conn), refs, "journal and undo rows survive untouched");
        assert_eq!(count(&conn, "SELECT COUNT(*) FROM pragma_foreign_key_check"), 0);
        assert_eq!(foreign_keys(&conn), 1);
        let integrity: String = conn
            .query_row("PRAGMA integrity_check", [], |r| r.get(0))
            .unwrap();
        assert_eq!(integrity, "ok");
        assert_eq!(
            count(
                &conn,
                "SELECT COUNT(*) FROM sqlite_master WHERE name = 'file_write_batches_v24'"
            ),
            0
        );
        let lyrics: (Option<String>, Option<String>, Option<i64>, Option<i64>) = conn
            .query_row(
                "SELECT lyrics_tags, lyrics_sidecar, lyrics_sidecar_size, lyrics_sidecar_mtime
                 FROM tracks WHERE id = 1",
                [],
                |r| Ok((r.get(0)?, r.get(1)?, r.get(2)?, r.get(3)?)),
            )
            .unwrap();
        assert_eq!(lyrics, (None, None, None, None), "NULL is the re-read sentinel");

        conn.execute(
            "INSERT INTO file_write_batches (kind, started_at) VALUES ('lyrics', 400)",
            [],
        )
        .unwrap();
        assert!(conn.last_insert_rowid() > 12, "a new batch id never reuses a copied one");
        assert!(
            conn.execute(
                "INSERT INTO file_write_batches (kind, started_at) VALUES ('other', 400)",
                [],
            )
            .is_err(),
            "an unknown kind is still refused"
        );

        // The undo rows' cascade now runs from the rebuilt table.
        conn.execute("DELETE FROM file_write_batches WHERE id = 3", [])
            .unwrap();
        assert_eq!(count(&conn, "SELECT COUNT(*) FROM file_write_undo WHERE id = 4"), 0);
        assert!(
            conn.execute(
                "INSERT INTO file_write_undo (batch_id, kind, root_path, rel_path, title, post_size, post_mtime)
                 VALUES (99, 'trim', '/music', 'a.mp3', 'A', 1, 2)",
                [],
            )
            .is_err(),
            "an undo row must still name a batch"
        );
    }

    /// A rebuild that fails after the drop rolls back whole: the v23 table and its rows are back, the
    /// lyrics columns are gone, the version stays 23 and foreign keys are on again.
    #[test]
    fn v24_failure_leaves_v23_intact() {
        let conn = v23_db_with_batches();
        // A view over the table makes the rename fail once the old table is dropped.
        conn.execute_batch("CREATE VIEW batch_ids AS SELECT id FROM file_write_batches;")
            .unwrap();
        let batches = batch_dump(&conn);
        let refs = batch_refs(&conn);

        let err = migrate(&conn).unwrap_err();
        assert!(err.to_string().contains("batch_ids"), "the rename fails: {err}");

        assert_eq!(user_version(&conn), 23);
        assert_eq!(batch_dump(&conn), batches, "every batch is back");
        assert_eq!(batch_refs(&conn), refs);
        assert_eq!(
            count(
                &conn,
                "SELECT COUNT(*) FROM pragma_table_info('tracks') WHERE name LIKE 'lyrics_%'"
            ),
            0
        );
        assert!(
            conn.execute(
                "INSERT INTO file_write_batches (kind, started_at) VALUES ('lyrics', 400)",
                [],
            )
            .is_err(),
            "the v23 CHECK is back"
        );
        assert_eq!(foreign_keys(&conn), 1);
    }

    // ---- v25 ratings ----

    /// A v24 library gains the rating columns and an empty `track_ratings`: every track survives with
    /// `raw_rating` and `added_at` NULL, and the CHECKs refuse a sixth star and a heart without a stamp.
    #[test]
    fn v24_db_with_tracks_gains_ratings_with_nothing_lost() {
        let conn = v23_db_with_batches();
        migrate_v24(&conn).unwrap();
        insert_track(&conn, 2, Some(1));
        let track_dump = |conn: &Connection| -> Vec<(i64, String, Option<i64>)> {
            conn.prepare("SELECT id, source_path, raw_disc_no FROM tracks ORDER BY id")
                .unwrap()
                .query_map([], |r| Ok((r.get(0)?, r.get(1)?, r.get(2)?)))
                .unwrap()
                .collect::<rusqlite::Result<_>>()
                .unwrap()
        };
        let before = track_dump(&conn);

        let report = migrate(&conn).unwrap();

        assert_eq!((report.from, report.to), (24, LATEST_VERSION));
        assert_eq!(track_dump(&conn), before, "every track survives");
        assert_eq!(
            count(&conn, "SELECT COUNT(*) FROM tracks WHERE raw_rating IS NULL AND added_at IS NULL"),
            2
        );
        assert_eq!(count(&conn, "SELECT COUNT(*) FROM track_ratings"), 0);

        assert!(conn
            .execute("UPDATE tracks SET raw_rating = 6 WHERE id = 1", [])
            .is_err());
        conn.execute("UPDATE tracks SET raw_rating = 0 WHERE id = 1", [])
            .unwrap();
        let insert = |stars: Option<i64>, favourite: i64, at: Option<i64>| {
            conn.execute(
                "INSERT OR REPLACE INTO track_ratings (track_id, stars, favourite, favourite_at, updated_at)
                 VALUES (1, ?1, ?2, ?3, 5)",
                rusqlite::params![stars, favourite, at],
            )
        };
        assert!(insert(Some(6), 0, None).is_err(), "six stars are refused");
        assert!(insert(None, 1, None).is_err(), "a heart needs its stamp");
        assert!(insert(None, 0, Some(5)).is_err(), "a stamp needs its heart");
        insert(Some(0), 1, Some(5)).unwrap();

        conn.execute("DELETE FROM tracks WHERE id = 1", []).unwrap();
        assert_eq!(count(&conn, "SELECT COUNT(*) FROM track_ratings"), 0, "the row cascades");
    }

    // ---- v26 album twin dismissals ----

    /// A v25 library with albums gains an empty `album_twin_dismissals`: every album and membership
    /// survives, the CHECK refuses a reversed or self pair, the FK an unknown album, and deleting an
    /// album cascades its pairs.
    #[test]
    fn v25_db_with_albums_gains_twin_dismissals_with_nothing_lost() {
        let conn = v23_db_with_batches();
        migrate_v24(&conn).unwrap();
        migrate_v25(&conn).unwrap();
        insert_track(&conn, 2, Some(1));
        conn.execute_batch(
            "INSERT INTO albums (id, title, created_at, updated_at) VALUES
                (1, 'Record', 0, 0), (2, 'Record', 0, 0), (3, 'Other', 0, 0);
             INSERT INTO album_tracks (album_id, track_id, track_no) VALUES (1, 1, 1), (2, 2, 1);",
        )
        .unwrap();
        let album_dump = |conn: &Connection| -> Vec<(i64, Option<String>)> {
            conn.prepare("SELECT id, title FROM albums ORDER BY id")
                .unwrap()
                .query_map([], |r| Ok((r.get(0)?, r.get(1)?)))
                .unwrap()
                .collect::<rusqlite::Result<_>>()
                .unwrap()
        };
        let albums = album_dump(&conn);
        let members = numbering(&conn);

        let report = migrate(&conn).unwrap();

        assert_eq!((report.from, report.to), (25, LATEST_VERSION));
        assert_eq!(album_dump(&conn), albums, "every album survives");
        assert_eq!(numbering(&conn), members, "the membership is untouched");
        assert_eq!(count(&conn, "SELECT COUNT(*) FROM album_twin_dismissals"), 0);

        let insert = |lo: i64, hi: i64| {
            conn.execute(
                "INSERT INTO album_twin_dismissals (album_lo, album_hi, dismissed_at) VALUES (?1, ?2, 5)",
                rusqlite::params![lo, hi],
            )
        };
        assert!(insert(2, 1).is_err(), "a reversed pair is refused");
        assert!(insert(2, 2).is_err(), "a self pair is refused");
        assert!(insert(1, 9).is_err(), "an unknown album is refused");
        insert(1, 2).unwrap();
        insert(1, 3).unwrap();
        insert(2, 3).unwrap();

        conn.execute("DELETE FROM albums WHERE id = 2", []).unwrap();
        assert_eq!(
            count(&conn, "SELECT COUNT(*) FROM album_twin_dismissals WHERE album_lo = 1 AND album_hi = 3"),
            1
        );
        assert_eq!(
            count(&conn, "SELECT COUNT(*) FROM album_twin_dismissals"),
            1,
            "the deleted album's pairs cascade"
        );
    }

    // ---- v27 pinned boxes ----

    // Every row of the tables a v26 library already holds, in a fixed order, by the columns v26 knew.
    fn v26_dump(conn: &Connection) -> Vec<String> {
        let mut out = Vec::new();
        for (table, columns, key) in [
            ("tracks", "*", "id"),
            ("albums", "*", "id"),
            ("album_tracks", "*", "album_id, track_id"),
            ("playlists", "*", "id"),
            ("playlist_tracks", "*", "id"),
            ("plays", "id, track_id, played_at, completed", "id"),
        ] {
            let mut stmt = conn
                .prepare(&format!("SELECT {columns} FROM {table} ORDER BY {key}"))
                .unwrap();
            let columns = stmt.column_count();
            let rows = stmt
                .query_map([], |r| {
                    let values = (0..columns)
                        .map(|i| r.get::<_, rusqlite::types::Value>(i).map(|v| format!("{v:?}")))
                        .collect::<rusqlite::Result<Vec<_>>>()?;
                    Ok(format!("{table}: {}", values.join(", ")))
                })
                .unwrap()
                .collect::<rusqlite::Result<Vec<_>>>()
                .unwrap();
            out.extend(rows);
        }
        out
    }

    fn plays_indexes(conn: &Connection) -> Vec<String> {
        conn.prepare(
            "SELECT name FROM sqlite_master WHERE type = 'index' AND tbl_name = 'plays' ORDER BY name",
        )
        .unwrap()
        .query_map([], |r| r.get(0))
        .unwrap()
        .collect::<rusqlite::Result<_>>()
        .unwrap()
    }

    /// A v26 library with tracks, albums, playlists and plays gains empty pin tables: every row
    /// survives, both CHECKs refuse a bad row, and the plays index swap keeps every play.
    #[test]
    fn v26_db_with_rows_gains_pins_with_nothing_lost() {
        let conn = v23_db_with_batches();
        migrate_v24(&conn).unwrap();
        migrate_v25(&conn).unwrap();
        migrate_v26(&conn).unwrap();
        insert_track(&conn, 2, Some(1));
        insert_track(&conn, 3, None);
        conn.execute_batch(
            "INSERT INTO albums (id, title, created_at, updated_at) VALUES (1, 'Record', 0, 0);
             INSERT INTO album_tracks (album_id, track_id, track_no) VALUES (1, 1, 1), (1, 2, 2);
             INSERT INTO playlists (id, name, created_at, updated_at) VALUES (1, 'Mix', 0, 0);
             INSERT INTO playlist_tracks (playlist_id, track_id, album_id, position) VALUES
                (1, 3, NULL, 1), (1, NULL, 1, 2);
             INSERT INTO plays (track_id, played_at, completed) VALUES
                (1, 100, 1), (1, 200, 0), (2, 150, 1), (3, 300, 1);",
        )
        .unwrap();
        let before = v26_dump(&conn);
        assert!(plays_indexes(&conn).contains(&"idx_plays_track".to_string()));

        let report = migrate(&conn).unwrap();

        assert_eq!((report.from, report.to), (26, LATEST_VERSION));
        assert_eq!(v26_dump(&conn), before, "every row survives");
        assert_eq!(count(&conn, "SELECT COUNT(*) FROM home_pins"), 0);
        assert_eq!(count(&conn, "SELECT COUNT(*) FROM home_pin_items"), 0);
        assert_eq!(
            plays_indexes(&conn),
            vec!["idx_plays_played_at", "idx_plays_track_at"],
            "the new index replaces the one it left-prefixes"
        );
        let integrity: String = conn
            .query_row("PRAGMA integrity_check", [], |r| r.get(0))
            .unwrap();
        assert_eq!(integrity, "ok");

        let pin = |label: &str, mode: &str| {
            conn.execute(
                "INSERT INTO home_pins (label, mode, created_at, updated_at) VALUES (?1, ?2, 5, 5)",
                rusqlite::params![label, mode],
            )
        };
        assert!(pin("", "player").is_err(), "an empty label is refused");
        assert!(pin(&"a".repeat(41), "player").is_err(), "a 41-character label is refused");
        assert!(pin("Car", "radio").is_err(), "an unknown mode is refused");
        pin(&"\u{e9}".repeat(40), "both").unwrap();
        let pin_id = conn.last_insert_rowid();

        let item = |track: Option<i64>, album: Option<i64>| {
            conn.execute(
                "INSERT INTO home_pin_items (pin_id, track_id, album_id, position) VALUES (?1, ?2, ?3, 1)",
                rusqlite::params![pin_id, track, album],
            )
        };
        assert!(item(Some(1), Some(1)).is_err(), "both a track and an album is refused");
        assert!(item(None, None).is_err(), "neither is refused");
        assert!(item(Some(9), None).is_err(), "an unknown track is refused");
        item(Some(3), None).unwrap();
        item(None, Some(1)).unwrap();

        conn.execute("DELETE FROM tracks WHERE id = 3", []).unwrap();
        conn.execute("DELETE FROM albums WHERE id = 1", []).unwrap();
        assert_eq!(count(&conn, "SELECT COUNT(*) FROM home_pin_items"), 0, "both items cascade");
    }

    /// The v27 step timed on a throwaway file holding the 50k-track seed and 250k plays.
    #[test]
    fn v27_on_50k_tracks_and_250k_plays_is_timed() {
        let dir = fresh_temp_dir("v27_scale");
        let path = dir.join("plisto.sqlite");
        let mut conn = crate::db::open_db(&path).unwrap();
        crate::db::restore_points::seed_50k(&mut conn);
        {
            let tx = conn.transaction().unwrap();
            let mut play = tx
                .prepare("INSERT INTO plays (track_id, played_at, completed) VALUES (?1, ?2, ?3)")
                .unwrap();
            for n in 0..250_000i64 {
                play.execute(rusqlite::params![n * 7919 % 50_000 + 1, 1_700_000_000 + n * 60, n % 3 % 2])
                    .unwrap();
            }
            drop(play);
            tx.commit().unwrap();
        }
        // Step back to the v26 shape.
        conn.execute_batch(
            "DROP TABLE home_pin_items;
             DROP TABLE home_pins;
             DROP INDEX idx_plays_track_at;
             CREATE INDEX idx_plays_track ON plays(track_id);",
        )
        .unwrap();
        conn.pragma_update(None, "user_version", 26).unwrap();

        let started = Instant::now();
        migrate_v27(&conn).unwrap();
        let ms = started.elapsed().as_millis();
        eprintln!("migration v27 on 50k tracks and 250k plays: {ms} ms");

        assert_eq!(user_version(&conn), 27);
        assert_eq!(count(&conn, "SELECT COUNT(*) FROM plays"), 250_000);
        drop(conn);
        let _ = std::fs::remove_dir_all(&dir);
    }

    /// The v28 step adds the track index to a v27 database and leaves its rows alone.
    #[test]
    fn v28_adds_the_undo_track_index() {
        let conn = Connection::open_in_memory().unwrap();
        migrate(&conn).unwrap();
        conn.execute_batch("DROP INDEX file_write_undo_track;").unwrap();
        conn.pragma_update(None, "user_version", 27).unwrap();

        migrate_v28(&conn).unwrap();
        assert_eq!(user_version(&conn), 28);
        assert_eq!(
            count(
                &conn,
                "SELECT COUNT(*) FROM sqlite_master WHERE type = 'index' AND name = 'file_write_undo_track'"
            ),
            1
        );
    }

    // ---- v29 listening detail ----

    // A v28 library with foreign keys on: four tracks, three plays and four rating rows, two of them
    // hearted.
    fn v28_db_with_plays_and_ratings() -> Connection {
        let conn = v23_db_with_batches();
        for step in [
            migrate_v24,
            migrate_v25,
            migrate_v26,
            migrate_v27,
            migrate_v28,
        ] {
            step(&conn).unwrap();
        }
        for id in 2..=4 {
            insert_track(&conn, id, None);
        }
        conn.execute_batch(
            "INSERT INTO plays (id, track_id, played_at, completed) VALUES
                (5, 1, 100, 1), (6, 1, 200, 0), (9, 2, 150, 1);
             INSERT INTO track_ratings (track_id, stars, favourite, favourite_at, updated_at) VALUES
                (1, 4, 1, 1000, 1100), (2, NULL, 1, 900, 900), (3, 3, 0, NULL, 800), (4, 0, 0, NULL, 700);",
        )
        .unwrap();
        conn
    }

    // Every row a v28 library holds in the tables v29 touches or reads, by the columns v28 knew.
    fn v28_dump(conn: &Connection) -> Vec<String> {
        let mut out = Vec::new();
        for sql in [
            "SELECT * FROM tracks ORDER BY id",
            "SELECT id, track_id, played_at, completed FROM plays ORDER BY id",
            "SELECT * FROM track_ratings ORDER BY track_id",
        ] {
            let mut stmt = conn.prepare(sql).unwrap();
            let columns = stmt.column_count();
            let rows = stmt
                .query_map([], |r| {
                    let values = (0..columns)
                        .map(|i| {
                            r.get::<_, rusqlite::types::Value>(i)
                                .map(|v| format!("{v:?}"))
                        })
                        .collect::<rusqlite::Result<Vec<_>>>()?;
                    Ok(values.join(", "))
                })
                .unwrap()
                .collect::<rusqlite::Result<Vec<_>>>()
                .unwrap();
            out.extend(rows);
        }
        out
    }

    /// A v28 library keeps every track, play and rating row as it was. The new play columns read NULL on
    /// the old plays, the skip and reset logs start empty, and each current heart gets exactly one event
    /// at its own stamp: no event for a star rating, and none for a row without a heart.
    #[test]
    fn v28_db_keeps_every_play_and_rating_and_backfills_hearts_only() {
        let conn = v28_db_with_plays_and_ratings();
        let before = v28_dump(&conn);

        let report = migrate(&conn).unwrap();

        assert_eq!((report.from, report.to), (28, LATEST_VERSION));
        assert_eq!(
            v28_dump(&conn),
            before,
            "every track, play and rating survives"
        );
        assert_eq!(
            count(
                &conn,
                "SELECT COUNT(*) FROM plays WHERE started_at IS NULL AND listened_secs IS NULL
                   AND tz_offset_min IS NULL AND source_kind IS NULL AND source_id IS NULL
                   AND shuffled IS NULL AND visualizer_kind IS NULL AND karaoke_secs IS NULL"
            ),
            3,
            "no old play gets an invented value"
        );
        let events: Vec<(i64, i64, String, Option<i64>)> = conn
            .prepare("SELECT track_id, at, kind, stars FROM rating_events ORDER BY track_id")
            .unwrap()
            .query_map([], |r| Ok((r.get(0)?, r.get(1)?, r.get(2)?, r.get(3)?)))
            .unwrap()
            .collect::<rusqlite::Result<_>>()
            .unwrap();
        assert_eq!(
            events,
            vec![
                (1, 1000, "heart".to_string(), None),
                (2, 900, "heart".to_string(), None)
            ]
        );
        assert_eq!(count(&conn, "SELECT COUNT(*) FROM skips"), 0);
        assert_eq!(count(&conn, "SELECT COUNT(*) FROM play_resets"), 0);
        let integrity: String = conn
            .query_row("PRAGMA integrity_check", [], |r| r.get(0))
            .unwrap();
        assert_eq!(integrity, "ok");

        // A second run changes nothing.
        let again = migrate(&conn).unwrap();
        assert_eq!((again.from, again.to), (LATEST_VERSION, LATEST_VERSION));
        assert_eq!(count(&conn, "SELECT COUNT(*) FROM rating_events"), 2);
    }

    /// The v29 CHECKs refuse a bad event, a bad shuffle flag and an unknown track, and a track's skips
    /// and rating events cascade with it.
    #[test]
    fn v29_checks_and_cascades_hold() {
        let conn = v28_db_with_plays_and_ratings();
        migrate(&conn).unwrap();

        let event = |kind: &str, stars: Option<i64>| {
            conn.execute(
                "INSERT INTO rating_events (track_id, at, kind, stars) VALUES (3, 5, ?1, ?2)",
                rusqlite::params![kind, stars],
            )
        };
        assert!(event("love", None).is_err(), "an unknown kind is refused");
        assert!(event("heart", Some(3)).is_err(), "a heart carries no stars");
        assert!(
            event("stars", None).is_err(),
            "a stars event carries its value"
        );
        assert!(event("stars", Some(6)).is_err(), "six stars are refused");
        event("stars", Some(0)).unwrap();
        event("unheart", None).unwrap();

        assert!(conn
            .execute("UPDATE plays SET shuffled = 2 WHERE id = 5", [])
            .is_err());
        let skip = |track: i64| {
            conn.execute(
                "INSERT INTO skips (track_id, started_at, ended_at, listened_secs) VALUES (?1, 10, 20, 9)",
                rusqlite::params![track],
            )
        };
        assert!(skip(99).is_err(), "an unknown track is refused");
        skip(3).unwrap();
        skip(1).unwrap();

        conn.execute("DELETE FROM tracks WHERE id = 3", []).unwrap();
        assert_eq!(
            count(&conn, "SELECT COUNT(*) FROM skips"),
            1,
            "track 3's skip cascades"
        );
        assert_eq!(
            count(
                &conn,
                "SELECT COUNT(*) FROM rating_events WHERE track_id = 3"
            ),
            0,
            "track 3's events cascade"
        );
        assert_eq!(
            count(&conn, "SELECT COUNT(*) FROM rating_events"),
            2,
            "the hearts stay"
        );
    }

    /// A v29 step that fails rolls back whole: the version stays 28, no play column is added, no heart
    /// event is written and every row is as it was.
    #[test]
    fn v29_failure_leaves_v28_intact() {
        let conn = v28_db_with_plays_and_ratings();
        let before = v28_dump(&conn);
        // A table already holding the name makes the CREATE fail after the column adds ran.
        conn.execute_batch("CREATE TABLE rating_events (id INTEGER PRIMARY KEY);")
            .unwrap();

        assert!(migrate(&conn).is_err());

        assert_eq!(user_version(&conn), 28);
        assert_eq!(
            count(
                &conn,
                "SELECT COUNT(*) FROM pragma_table_info('plays') WHERE name = 'started_at'"
            ),
            0
        );
        assert_eq!(count(&conn, "SELECT COUNT(*) FROM rating_events"), 0);
        assert_eq!(v28_dump(&conn), before);
    }

    // ---- v30 library covers ----

    // A v29 library with foreign keys on and one cover bound to an album, a playlist, a track and a
    // folder.
    fn v29_db_with_bound_covers() -> Connection {
        let conn = v28_db_with_plays_and_ratings();
        migrate_v29(&conn).unwrap();
        conn.execute_batch(
            "INSERT INTO covers (id, content_hash, source_kind, origin_path, width, height, byte_len, created_at)
                VALUES (1, 'aa', 'imported', '/pics/a.jpg', 600, 600, 10, 1),
                       (2, 'bb', 'imported', NULL, 500, 500, 20, 2);
             INSERT INTO albums (id, title, cover_id, created_at, updated_at) VALUES (7, 'A', 1, 1, 1);
             INSERT INTO playlists (id, name, created_at, updated_at, cover_id) VALUES (8, 'P', 1, 1, 2);
             INSERT INTO track_covers (track_id, cover_id, created_at) VALUES (2, 1, 3);
             INSERT INTO folder_covers (folder_path, cover_id, set_at) VALUES ('/music/a', 2, 4);",
        )
        .unwrap();
        conn
    }

    // Every row of the tables a v30 library binds covers through.
    fn v29_dump(conn: &Connection) -> Vec<String> {
        let mut out = Vec::new();
        for sql in [
            "SELECT * FROM covers ORDER BY id",
            "SELECT * FROM albums ORDER BY id",
            "SELECT * FROM playlists ORDER BY id",
            "SELECT * FROM track_covers ORDER BY track_id",
            "SELECT * FROM folder_covers ORDER BY folder_path",
            "SELECT * FROM tracks ORDER BY id",
        ] {
            let mut stmt = conn.prepare(sql).unwrap();
            let columns = stmt.column_count();
            let rows = stmt
                .query_map([], |r| {
                    let values = (0..columns)
                        .map(|i| {
                            r.get::<_, rusqlite::types::Value>(i)
                                .map(|v| format!("{v:?}"))
                        })
                        .collect::<rusqlite::Result<Vec<_>>>()?;
                    Ok(values.join(", "))
                })
                .unwrap()
                .collect::<rusqlite::Result<Vec<_>>>()
                .unwrap();
            out.push(format!("{sql}: {rows:?}"));
        }
        out
    }

    /// A stocked v29 library gains the two empty library cover tables and keeps every binding as it was.
    #[test]
    fn v29_db_with_bound_covers_gains_library_tables_with_nothing_lost() {
        let conn = v29_db_with_bound_covers();
        let before = v29_dump(&conn);

        let report = migrate(&conn).unwrap();

        assert_eq!((report.from, report.to), (29, LATEST_VERSION));
        assert_eq!(v29_dump(&conn), before);
        assert_eq!(count(&conn, "SELECT COUNT(*) FROM library_covers"), 0);
        assert_eq!(count(&conn, "SELECT COUNT(*) FROM cover_kept_art"), 0);
        let integrity: String = conn
            .query_row("PRAGMA integrity_check", [], |r| r.get(0))
            .unwrap();
        assert_eq!(integrity, "ok");
    }

    /// A kept-art row names exactly one target, and it goes with its album, playlist or track. A library
    /// row goes with its manifest row and refuses an empty or overlong id.
    #[test]
    fn v30_checks_and_cascades_hold() {
        let conn = v29_db_with_bound_covers();
        migrate(&conn).unwrap();

        let keep = |album: Option<i64>, playlist: Option<i64>, track: Option<i64>, folder: Option<&str>| {
            conn.execute(
                "INSERT INTO cover_kept_art (album_id, playlist_id, track_id, folder_path, cover_id, kept_at)
                 VALUES (?1, ?2, ?3, ?4, 1, 9)",
                rusqlite::params![album, playlist, track, folder],
            )
        };
        assert!(keep(None, None, None, None).is_err(), "no target is refused");
        assert!(
            keep(Some(7), None, Some(2), None).is_err(),
            "two targets are refused"
        );
        assert!(
            keep(None, None, None, Some("/music/a")).is_ok(),
            "a folder alone passes"
        );
        keep(Some(7), None, None, None).unwrap();
        keep(None, Some(8), None, None).unwrap();
        keep(None, None, Some(2), None).unwrap();
        assert!(
            keep(Some(7), None, None, None).is_err(),
            "one row per album"
        );
        assert!(keep(None, None, Some(99), None).is_err(), "an unknown track is refused");

        conn.execute("DELETE FROM albums WHERE id = 7", []).unwrap();
        conn.execute("DELETE FROM playlists WHERE id = 8", []).unwrap();
        conn.execute("DELETE FROM tracks WHERE id = 2", []).unwrap();
        assert_eq!(
            count(&conn, "SELECT COUNT(*) FROM cover_kept_art"),
            1,
            "only the folder row stays"
        );

        let library = |cover: i64, id: &str| {
            conn.execute(
                "INSERT INTO library_covers (cover_id, library_id, seed, title, draw_version, created_at)
                 VALUES (?1, ?2, 'album:7', 'A', 1, 9)",
                rusqlite::params![cover, id],
            )
        };
        assert!(library(2, "").is_err(), "an empty id is refused");
        assert!(library(2, &"x".repeat(65)).is_err(), "a long id is refused");
        assert!(library(5, "session-pipes").is_err(), "an unknown cover is refused");
        library(2, "session-pipes").unwrap();
        conn.execute("DELETE FROM folder_covers", []).unwrap();
        conn.execute("DELETE FROM cover_kept_art", []).unwrap();
        conn.execute("UPDATE playlists SET cover_id = NULL", []).unwrap();
        conn.execute("DELETE FROM covers WHERE id = 2", []).unwrap();
        assert_eq!(count(&conn, "SELECT COUNT(*) FROM library_covers"), 0);
    }

    /// A v30 step that fails rolls back whole: the version stays 29 and no library table is left.
    #[test]
    fn v30_failure_leaves_v29_intact() {
        let conn = v29_db_with_bound_covers();
        let before = v29_dump(&conn);
        conn.execute_batch("CREATE TABLE cover_kept_art (id INTEGER PRIMARY KEY);")
            .unwrap();

        assert!(migrate(&conn).is_err());

        assert_eq!(user_version(&conn), 29);
        assert_eq!(
            count(
                &conn,
                "SELECT COUNT(*) FROM sqlite_master WHERE name = 'library_covers'"
            ),
            0
        );
        assert_eq!(v29_dump(&conn), before);
    }

    // ---- v31 album notes ----

    // Every row of the tables a v31 library ties notes to.
    fn v30_dump(conn: &Connection) -> Vec<String> {
        let mut out = v29_dump(conn);
        for sql in [
            "SELECT * FROM album_tracks ORDER BY album_id, track_id",
            "SELECT * FROM library_covers ORDER BY cover_id",
            "SELECT * FROM cover_kept_art ORDER BY id",
        ] {
            let mut stmt = conn.prepare(sql).unwrap();
            let columns = stmt.column_count();
            let rows = stmt
                .query_map([], |r| {
                    (0..columns)
                        .map(|i| r.get::<_, rusqlite::types::Value>(i).map(|v| format!("{v:?}")))
                        .collect::<rusqlite::Result<Vec<_>>>()
                })
                .unwrap()
                .collect::<rusqlite::Result<Vec<_>>>()
                .unwrap();
            out.push(format!("{sql}: {rows:?}"));
        }
        out
    }

    // A v30 library with a filed album, a library cover and a kept cover.
    fn v30_db_with_albums() -> Connection {
        let conn = v29_db_with_bound_covers();
        migrate_v30(&conn).unwrap();
        conn.execute_batch(
            "INSERT INTO album_tracks (album_id, track_id, track_no) VALUES (7, 2, 1);
             INSERT INTO library_covers (cover_id, library_id, seed, title, draw_version, created_at)
                VALUES (2, 'session-pipes', 'album:7', 'A', 1, 9);
             INSERT INTO cover_kept_art (album_id, cover_id, kept_at) VALUES (7, 1, 9);",
        )
        .unwrap();
        conn
    }

    /// A stocked v30 library gains the empty notes table and keeps every row as it was.
    #[test]
    fn v30_db_with_albums_gains_album_notes_with_nothing_lost() {
        let conn = v30_db_with_albums();
        let before = v30_dump(&conn);

        let report = migrate(&conn).unwrap();

        assert_eq!((report.from, report.to), (30, LATEST_VERSION));
        assert_eq!(v30_dump(&conn), before);
        assert_eq!(count(&conn, "SELECT COUNT(*) FROM album_notes"), 0);
        let integrity: String = conn
            .query_row("PRAGMA integrity_check", [], |r| r.get(0))
            .unwrap();
        assert_eq!(integrity, "ok");
    }

    /// A note is one per album, 1 to 500 characters, and goes with its album.
    #[test]
    fn v31_checks_and_cascades_hold() {
        let conn = v30_db_with_albums();
        migrate(&conn).unwrap();

        let note = |album: i64, body: &str| {
            conn.execute(
                "INSERT INTO album_notes (album_id, body, updated_at) VALUES (?1, ?2, 9)",
                rusqlite::params![album, body],
            )
        };
        assert!(note(7, "").is_err(), "an empty body is refused");
        assert!(note(7, &"x".repeat(501)).is_err(), "a long body is refused");
        assert!(note(99, "Late").is_err(), "an unknown album is refused");
        note(7, &"\u{e9}".repeat(500)).unwrap();
        assert!(note(7, "Again").is_err(), "one note per album");

        conn.execute("DELETE FROM cover_kept_art", []).unwrap();
        conn.execute("DELETE FROM album_tracks", []).unwrap();
        conn.execute("DELETE FROM albums WHERE id = 7", []).unwrap();
        assert_eq!(count(&conn, "SELECT COUNT(*) FROM album_notes"), 0);
    }

    /// A v31 step that fails rolls back whole: the version stays 30 and every row is kept.
    #[test]
    fn v31_failure_leaves_v30_intact() {
        let conn = v30_db_with_albums();
        let before = v30_dump(&conn);
        conn.execute_batch("CREATE TABLE album_notes (id INTEGER PRIMARY KEY);")
            .unwrap();

        assert!(migrate(&conn).is_err());

        assert_eq!(user_version(&conn), 30);
        assert_eq!(v30_dump(&conn), before);
    }

    /// The v32 step widens the plays index of a v31 database and keeps every play.
    #[test]
    fn v32_widens_the_plays_index() {
        let conn = Connection::open_in_memory().unwrap();
        migrate(&conn).unwrap();
        conn.execute_batch(
            "DROP INDEX idx_plays_track_at;
             CREATE INDEX idx_plays_track_at ON plays(track_id, played_at);",
        )
        .unwrap();
        insert_track(&conn, 1, None);
        conn.execute_batch(
            "INSERT INTO plays (track_id, played_at, completed) VALUES (1, 100, 1), (1, 200, 0);",
        )
        .unwrap();
        conn.pragma_update(None, "user_version", 31).unwrap();

        let report = migrate(&conn).unwrap();

        assert_eq!((report.from, report.to), (31, LATEST_VERSION));
        assert_eq!(
            count(&conn, "SELECT COUNT(*) FROM pragma_index_info('idx_plays_track_at')"),
            3
        );
        assert_eq!(count(&conn, "SELECT SUM(completed) * 1000 + SUM(played_at) FROM plays"), 1300);
    }

    /// A file-backed library behind the latest version gets a copy beside it holding the old rows.
    #[test]
    fn a_bump_copies_the_old_database() {
        let dir = fresh_temp_dir("backup");
        let conn = Connection::open(dir.join("plisto.sqlite")).unwrap();
        // WAL as the app runs it, so the backup must copy rows still in the WAL file.
        let mode: String = conn
            .query_row("PRAGMA journal_mode = WAL", [], |r| r.get(0))
            .unwrap();
        assert_eq!(mode, "wal");
        to_v21(&conn);
        seed_playlists(&conn);
        let before = slot_dump(&conn);

        let report = migrate(&conn).unwrap();
        assert_eq!(user_version(&conn), LATEST_VERSION);
        assert_eq!((report.from, report.to), (21, LATEST_VERSION));
        let CopyOutcome::Ok { bytes, .. } = report.copy else {
            panic!("expected a copy, got {:?}", report.copy);
        };
        assert_eq!(
            bytes,
            std::fs::metadata(dir.join(PRE_MIGRATION_BACKUP)).unwrap().len()
        );
        drop(conn);

        let backup = Connection::open(dir.join(PRE_MIGRATION_BACKUP)).unwrap();
        assert_eq!(user_version(&backup), 21);
        assert_eq!(slot_dump(&backup), before);
        assert_eq!(
            count(
                &backup,
                "SELECT COUNT(*) FROM pragma_table_info('playlist_tracks') WHERE name = 'album_id'"
            ),
            0,
            "the backup holds the v21 table"
        );
        drop(backup);
        let _ = std::fs::remove_dir_all(&dir);
    }

    /// A fresh database and one already current write no copy.
    #[test]
    fn no_copy_for_a_fresh_or_current_database() {
        let dir = fresh_temp_dir("nocopy");
        let conn = Connection::open(dir.join("plisto.sqlite")).unwrap();

        let fresh = migrate(&conn).unwrap();
        assert_eq!((fresh.from, fresh.to), (0, LATEST_VERSION));
        assert_eq!(fresh.copy, CopyOutcome::None);

        let current = migrate(&conn).unwrap();
        assert_eq!((current.from, current.to), (LATEST_VERSION, LATEST_VERSION));
        assert_eq!(current.copy, CopyOutcome::None);
        drop(conn);

        assert!(!dir.join(PRE_MIGRATION_BACKUP).exists());
        let _ = std::fs::remove_dir_all(&dir);
    }

    /// An in-memory database behind the latest version migrates without a copy.
    #[test]
    fn an_in_memory_bump_writes_no_copy() {
        let conn = Connection::open_in_memory().unwrap();
        to_v21(&conn);

        let report = migrate(&conn).unwrap();

        assert_eq!((report.from, report.to), (21, LATEST_VERSION));
        assert_eq!(report.copy, CopyOutcome::None);
    }

    /// A database newer than this build is left alone: no step runs and no copy is written.
    #[test]
    fn a_newer_database_writes_no_copy() {
        let dir = fresh_temp_dir("newer");
        let conn = Connection::open(dir.join("plisto.sqlite")).unwrap();
        let newer = LATEST_VERSION + 3;
        conn.pragma_update(None, "user_version", newer).unwrap();

        let report = migrate(&conn).unwrap();

        assert_eq!((report.from, report.to), (newer, newer));
        assert_eq!(report.copy, CopyOutcome::None);
        assert!(!dir.join(PRE_MIGRATION_BACKUP).exists());
        drop(conn);
        let _ = std::fs::remove_dir_all(&dir);
    }

    /// A copy that cannot be written does not stop the upgrade, leaves no partial file, and keeps
    /// the pre-v22 file.
    #[test]
    fn a_failed_copy_does_not_block_the_bump() {
        let dir = fresh_temp_dir("blocked");
        std::fs::create_dir(dir.join(PRE_MIGRATION_BACKUP)).unwrap();
        std::fs::write(dir.join(PRE_V22_BACKUP), b"old").unwrap();
        let conn = Connection::open(dir.join("plisto.sqlite")).unwrap();
        to_v21(&conn);
        seed_playlists(&conn);
        let before = slot_dump(&conn);

        let report = migrate(&conn).unwrap();

        assert!(matches!(report.copy, CopyOutcome::Failed { .. }));
        assert_eq!(user_version(&conn), LATEST_VERSION);
        assert_eq!(slot_dump(&conn), before);
        assert_eq!(foreign_keys(&conn), 1);
        assert!(
            dir.join(PRE_MIGRATION_BACKUP).is_dir(),
            "the copy path is still the directory"
        );
        assert!(
            !dir.join(PRE_MIGRATION_BACKUP).with_extension("tmp").exists(),
            "no partial copy is left beside the database"
        );
        assert!(dir.join(PRE_V22_BACKUP).exists(), "the pre-v22 file stays");
        drop(conn);
        let _ = std::fs::remove_dir_all(&dir);
    }

    /// A successful copy removes the superseded pre-v22 file.
    #[test]
    fn a_successful_copy_removes_the_pre_v22_file() {
        let dir = fresh_temp_dir("superseded");
        std::fs::write(dir.join(PRE_V22_BACKUP), b"old").unwrap();
        let conn = Connection::open(dir.join("plisto.sqlite")).unwrap();
        to_v21(&conn);

        let report = migrate(&conn).unwrap();

        assert!(matches!(report.copy, CopyOutcome::Ok { .. }));
        assert!(dir.join(PRE_MIGRATION_BACKUP).exists());
        assert!(!dir.join(PRE_V22_BACKUP).exists());
        drop(conn);
        let _ = std::fs::remove_dir_all(&dir);
    }

    /// A v16 DB upgrades to v17 by clearing only `has_embedded_cover` on MP4-family rows: every row
    /// survives, other formats keep their flag, and no other column of an MP4 row changes.
    #[test]
    fn v16_db_clears_the_art_flag_on_mp4_family_rows_only() {
        let conn = v13_db();
        for step in [MIGRATION_V14, MIGRATION_V15, MIGRATION_V16] {
            conn.execute_batch(step).unwrap();
        }
        conn.pragma_update(None, "user_version", 16).unwrap();
        for (id, ext, art) in [
            (1, "m4a", Some(0)),
            (2, "M4B", Some(0)),
            (3, "mp4", Some(1)),
            (4, "mp3", Some(0)),
            (5, "flac", Some(1)),
            (6, "m4a", None::<i64>),
        ] {
            conn.execute(
                "INSERT INTO tracks (id, source_path, filename, ext, size_bytes, mtime, scanned_at,
                                     raw_title, has_embedded_cover)
                 VALUES (?1, '/music/' || ?1, 'f.' || ?2, ?2, 10, 20, 30, 'Keep', ?3)",
                rusqlite::params![id, ext, art],
            )
            .unwrap();
        }

        migrate(&conn).unwrap();

        let version: i64 = conn
            .pragma_query_value(None, "user_version", |r| r.get(0))
            .unwrap();
        assert_eq!(version, LATEST_VERSION);

        let rows: Vec<(i64, Option<i64>, String, i64, i64)> = conn
            .prepare("SELECT id, has_embedded_cover, raw_title, size_bytes, mtime FROM tracks ORDER BY id")
            .unwrap()
            .query_map([], |r| {
                Ok((r.get(0)?, r.get(1)?, r.get(2)?, r.get(3)?, r.get(4)?))
            })
            .unwrap()
            .collect::<rusqlite::Result<_>>()
            .unwrap();
        let flags: Vec<Option<i64>> = rows.iter().map(|r| r.1).collect();
        assert_eq!(
            flags,
            vec![None, None, None, Some(0), Some(1), None],
            "only the MP4-family rows are cleared"
        );
        assert!(
            rows.iter().all(|r| r.2 == "Keep" && r.3 == 10 && r.4 == 20),
            "every row survives with its other columns intact"
        );
    }

    /// A fresh v5 DB with no workspace seeds no root on the v6 upgrade: the onboarding state.
    #[test]
    fn v6_seeds_no_root_without_a_workspace() {
        let conn = Connection::open_in_memory().unwrap();
        conn.execute_batch(MIGRATION_V1).unwrap();
        conn.execute_batch(MIGRATION_V2).unwrap();
        conn.execute_batch(MIGRATION_V3).unwrap();
        conn.execute_batch(MIGRATION_V4).unwrap();
        conn.execute_batch(MIGRATION_V5).unwrap();
        conn.pragma_update(None, "user_version", 5).unwrap();

        migrate(&conn).unwrap();

        let roots: i64 = conn
            .query_row("SELECT COUNT(*) FROM roots", [], |r| r.get(0))
            .unwrap();
        assert_eq!(roots, 0, "a NULL workspace seeds no root");
    }

    /// `album_tracks.UNIQUE(track_id)` enforces single membership: a second album cannot claim a
    /// track already assigned to one.
    #[test]
    fn album_tracks_rejects_a_second_membership() {
        let conn = Connection::open_in_memory().unwrap();
        conn.execute_batch("PRAGMA foreign_keys = ON;").unwrap();
        migrate(&conn).unwrap();
        conn.execute_batch(
            "INSERT INTO tracks (id, source_path, filename, ext, size_bytes, mtime, scanned_at)
             VALUES (1, '/music/a.mp3', 'a.mp3', 'mp3', 10, 20, 30);
             INSERT INTO albums (id, created_at, updated_at) VALUES (1, 0, 0), (2, 0, 0);
             INSERT INTO album_tracks (album_id, track_id) VALUES (1, 1);",
        )
        .unwrap();

        let second = conn.execute(
            "INSERT INTO album_tracks (album_id, track_id) VALUES (2, 1)",
            [],
        );
        assert!(second.is_err(), "a track cannot join a second album");
    }

    /// Deleting an album cascades to its membership only: the assigned track's own row stays.
    #[test]
    fn deleting_an_album_cascades_membership_not_tracks() {
        let conn = Connection::open_in_memory().unwrap();
        conn.execute_batch("PRAGMA foreign_keys = ON;").unwrap();
        migrate(&conn).unwrap();
        conn.execute_batch(
            "INSERT INTO tracks (id, source_path, filename, ext, size_bytes, mtime, scanned_at)
             VALUES (1, '/music/a.mp3', 'a.mp3', 'mp3', 10, 20, 30);
             INSERT INTO albums (id, created_at, updated_at) VALUES (1, 0, 0);
             INSERT INTO album_tracks (album_id, track_id) VALUES (1, 1);",
        )
        .unwrap();

        conn.execute("DELETE FROM albums WHERE id = 1", []).unwrap();

        let memberships: i64 = conn
            .query_row("SELECT COUNT(*) FROM album_tracks", [], |r| r.get(0))
            .unwrap();
        assert_eq!(memberships, 0, "the membership is cascaded away");
        let tracks: i64 = conn
            .query_row("SELECT COUNT(*) FROM tracks", [], |r| r.get(0))
            .unwrap();
        assert_eq!(tracks, 1, "the track row itself survives");
    }

    /// A fresh database holds exactly these tables. Nothing plugin-shaped belongs in the library
    /// database, so a new table has to be added here on purpose.
    #[test]
    fn a_fresh_database_has_exactly_the_known_tables() {
        let path = std::env::temp_dir().join(format!(
            "plisto-table-list-test-{}.sqlite",
            std::process::id()
        ));
        let _ = std::fs::remove_file(&path);
        let conn = crate::db::open_db(&path).unwrap();
        let mut stmt = conn
            .prepare("SELECT name FROM sqlite_master WHERE type = 'table' ORDER BY name")
            .unwrap();
        let tables: Vec<String> = stmt
            .query_map([], |r| r.get(0))
            .unwrap()
            .map(Result::unwrap)
            .collect();
        drop(stmt);
        drop(conn);
        for suffix in ["", "-wal", "-shm"] {
            let mut file = path.clone().into_os_string();
            file.push(suffix);
            let _ = std::fs::remove_file(file);
        }

        let expected = [
            "album_notes",
            "album_tracks",
            "album_twin_dismissals",
            "albums",
            "cover_kept_art",
            "covers",
            "duplicate_dismissals",
            "export_ledger",
            "file_write_batches",
            "file_write_journal",
            "file_write_undo",
            "folder_covers",
            "genres",
            "home_pin_items",
            "home_pins",
            "library_covers",
            "meta",
            "play_resets",
            "playlist_tracks",
            "playlists",
            "plays",
            "rating_events",
            "roots",
            "scan_issues",
            "settings",
            "skips",
            "sqlite_sequence",
            "track_covers",
            "track_edits",
            "track_genres",
            "track_ratings",
            "track_visualizers",
            "tracks",
        ];
        assert_eq!(tables, expected);
        assert!(
            !tables.iter().any(|t| t.contains("plugin")),
            "no plugin table in the library database"
        );
    }
}
