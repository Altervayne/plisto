/*
 * The IPC data types shared across the command boundary. Every struct here has a one-to-one
 * twin in the frontend's types.ts; the two move together. Serialized field names are the
 * snake_case Rust names verbatim, so the frontend reads the same keys the DB stores.
 */

// -- Library Imports --
use std::collections::HashSet;

use serde::{Deserialize, Serialize};

// -- Local Imports --
use crate::audio::{Peak, SilenceSpan};
use crate::lyrics::model::{LyricsDoc, LyricsKind};

/// One grid row: a `tracks` record shaped for the frontend. Nullable columns are `Option`,
/// which serialize to `null`. `id` is the row's primary key.
#[derive(Debug, Clone, Serialize)]
pub struct TrackRow {
    pub id: i64,
    pub source_path: String,
    pub filename: String,
    pub ext: String,
    pub size_bytes: i64,
    pub mtime: i64,
    pub duration_secs: Option<f64>,
    pub raw_title: Option<String>,
    pub raw_artist: Option<String>,
    pub raw_album: Option<String>,
    pub raw_album_artist: Option<String>,
    pub raw_track_no: Option<i64>,
    pub raw_disc_no: Option<i64>,
    pub raw_year: Option<i64>,
    pub raw_genre: Option<String>,
    pub scanned_at: i64,
    // NULL while the file is present; a timestamp of the scan that first found it gone.
    pub missing_at: Option<i64>,
    // The real-case absolute path, for display. NULL on a legacy row until the next scan
    // captures it; identity and grouping stay on the folded `source_path`.
    pub display_path: Option<String>,
    // The edit-layer overrides from `track_edits`, each None when the track has no edit for that
    // field. The grid shows the resolved `edit ?? raw`; the Files-view editor keeps the raw fields
    // above as its revert reference.
    pub title_edit: Option<String>,
    pub artist_edit: Option<String>,
    pub album_edit: Option<String>,
    pub album_artist_edit: Option<String>,
    pub year_edit: Option<i64>,
    pub disc_edit: Option<i64>,
    // The track's managed genres, as vocabulary ids in position order; empty when it carries none.
    pub genre_ids: Vec<i64>,
    // What lyrics the track has: its sidecar's kind when that holds any, else its tags', never `words`
    // (shown as synced). None while the tags are not yet examined.
    pub lyrics: Option<LyricsKind>,
    // The file's own rating in whole stars, 0 when examined and unrated, None while not yet examined.
    pub raw_rating: Option<i64>,
    // The user's rating from `track_ratings`: None follows the file, 0 is a rating the user cleared.
    pub stars: Option<i64>,
    // False when the track has no ratings row.
    pub favourite: bool,
    pub favourite_at: Option<i64>,
    // The scan time the track was first indexed; None for a track indexed before the stamp was kept.
    pub added_at: Option<i64>,
}

/// One library root shaped for the frontend: the real-case folder path, how many indexed tracks it
/// holds, and how many of those are flagged gone. Mirrors Root in types.ts.
#[derive(Debug, Clone, Serialize)]
pub struct Root {
    pub id: i64,
    pub path: String,
    pub track_count: i64,
    pub missing_count: i64,
}

/// The blast radius of removing one root, for the counted confirm. `tracks` is how many indexed
/// tracks the root holds; `albums_losing_members` is albums built partly from it that will shrink;
/// `albums_emptied` is albums built entirely from it that will be deleted; `playlist_entries` and
/// `plays` are the slots and play rows its tracks take with them. Mirrors RootRemovalImpact.
#[derive(Debug, Clone, Serialize)]
pub struct RootRemovalImpact {
    pub tracks: i64,
    pub albums_losing_members: i64,
    pub albums_emptied: i64,
    pub playlist_entries: i64,
    pub plays: i64,
}

/// Why a relocate was refused before anything changed. Tagged on `code`. Mirrors RelocateRefusal in
/// types.ts.
#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
#[serde(tag = "code", rename_all = "snake_case")]
pub enum RelocateRefusal {
    Same,
    Overlap { other: String },
    Unreadable,
    NoMatch { sampled: u32, matched: u32 },
    /// The picked folder does not match, but the folder one level up or down does.
    Nearby { folder: String },
    Inconclusive,
    Failed { message: String },
}

/// What relocating a root to a folder would do, from a stat sample or an exact database match. A
/// Move counts `matched` of `sampled` checked tracks out of `total`; a Merge counts exact pairs.
/// `partial` is the backend's call that some tracks were not found. Tagged on `kind`. Mirrors
/// RelocatePreview in types.ts.
#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
#[serde(tag = "kind", rename_all = "snake_case")]
pub enum RelocatePreview {
    Move {
        total: i64,
        sampled: u32,
        matched: u32,
        partial: bool,
    },
    Merge {
        other_id: i64,
        other_tracks: i64,
        total: i64,
        matched: i64,
        albums_replaced: i64,
        partial: bool,
    },
    Refused {
        reason: RelocateRefusal,
    },
}

/// An offline or all-gone root whose files look like they now live in a picked folder. `path` is the
/// root's own folder. Mirrors RelinkCandidate in types.ts.
#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
pub struct RelinkCandidate {
    pub root_id: i64,
    pub path: String,
    pub total: i64,
    pub sampled: u32,
    pub matched: u32,
    pub partial: bool,
}

/// The result of a relocate command. `Done` carries the follow-up scan's summary; `Refused` means
/// nothing changed. Tagged on `kind`. Mirrors RelocateOutcome in types.ts.
#[derive(Debug, Clone, Serialize)]
#[serde(tag = "kind", rename_all = "snake_case")]
pub enum RelocateOutcome {
    Done {
        summary: ScanSummary,
        merged: bool,
        albums_replaced: i64,
    },
    Refused {
        reason: RelocateRefusal,
    },
}

/// Why locating a folder was refused or failed before anything changed. Tagged on `code`. Mirrors
/// LocateFolderRefusal in types.ts.
#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
#[serde(tag = "code", rename_all = "snake_case")]
pub enum LocateFolderRefusal {
    NothingGone,
    Same,
    Overlap,
    OutsideRoots,
    NoMatch,
    RootLevel,
    Unreadable,
    Inconclusive,
    Cancelled,
    Failed { message: String },
}

/// What locating a folder would do: `relinked` gone tracks re-pointed, `merged` taking in a row a
/// scan already added at the new place, `stays` not found there. `partial` is true when some stay.
/// Tagged on `kind`. Mirrors LocateFolderPreview in types.ts.
#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
#[serde(tag = "kind", rename_all = "snake_case")]
pub enum LocateFolderPreview {
    Ready {
        target_root_id: i64,
        total: i64,
        relinked: i64,
        merged: i64,
        stays: i64,
        nested: i64,
        albums_replaced: i64,
        partial: bool,
    },
    Refused {
        reason: LocateFolderRefusal,
    },
}

/// The result of a folder locate: `Done` carries what was written, `Refused` means nothing changed.
/// Tagged on `kind`. Mirrors LocateFolderOutcome in types.ts.
#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
#[serde(tag = "kind", rename_all = "snake_case")]
pub enum LocateFolderOutcome {
    Done {
        relinked: i64,
        merged: i64,
        stays: i64,
        albums_replaced: i64,
    },
    Refused {
        reason: LocateFolderRefusal,
    },
}

/// The tally of a gone-track purge: `removed` is how many gone rows the DELETE dropped, `albums_emptied`
/// how many albums the follow-up sweep deleted because that purge left them with no members. Distinct from
/// ScanSummary.removed, which stays 0 during a scan. Mirrors PurgeSummary in types.ts.
#[derive(Debug, Clone, Serialize)]
pub struct PurgeSummary {
    pub removed: i64,
    pub albums_emptied: i64,
}

/// One file or folder a scan could not read, shaped for the frontend. `kind` is `tags`, `stat` or
/// `folder`; `reason` is a closed code and `detail` the raw error text. `track_id` is set for `tags`
/// only. Times are unix seconds. Mirrors ScanIssue in types.ts.
#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
pub struct ScanIssue {
    pub id: i64,
    pub path: String,
    pub root_id: i64,
    pub track_id: Option<i64>,
    pub kind: String,
    pub reason: String,
    pub detail: String,
    pub first_seen: i64,
    pub last_seen: i64,
}

/// One page of the issue review. `total` counts the rows matching the page's reason filter; `by_reason`
/// is the row count per reason code over the whole table, so the filter chips are right on every page.
#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
pub struct ScanIssuePage {
    pub total: u32,
    pub rows: Vec<ScanIssue>,
    pub by_reason: std::collections::BTreeMap<String, u32>,
}

/// The result of retrying issues: how many rows were retried, how many of them cleared, and how many
/// rows remain in the whole table.
#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
pub struct ScanIssueRetryResult {
    pub retried: u32,
    pub cleared: u32,
    pub remaining: u32,
}

/// A running retry's progress: issue rows finished out of the rows it selected. Mirrors
/// ScanIssueRetryProgress in types.ts.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize)]
pub struct ScanIssueRetryProgress {
    pub done: u32,
    pub total: u32,
}

/// One vocabulary genre shaped for the frontend: its display name and how many tracks carry it,
/// from a COUNT join over `track_genres`. Genre is per-track and multi-valued behind this managed
/// vocabulary, so a row here is a vocabulary entry, not a per-track membership. Mirrors GenreRow.
#[derive(Debug, Clone, Serialize)]
pub struct GenreRow {
    pub id: i64,
    pub name: String,
    pub track_count: i64,
}

/// One group of a genre merge: the genre kept and the genres folded into it. Mirrors GenreMergeGroup.
#[derive(Debug, Clone, Deserialize)]
pub struct GenreMergeGroup {
    pub target_id: i64,
    pub source_ids: Vec<i64>,
}

/// A bulk genre change. Tagged on `kind`. Mirrors GenreChange in types.ts.
#[derive(Debug, Clone, Deserialize)]
#[serde(tag = "kind", rename_all = "snake_case")]
pub enum GenreChange {
    Merge { groups: Vec<GenreMergeGroup> },
    Remove { genre_ids: Vec<i64> },
}

/// What a genre change would touch: distinct tracks carrying a genre that goes away, how many genres
/// go away, and whether a restore point is saved first. Mirrors GenreChangeImpact.
#[derive(Debug, Clone, Serialize)]
pub struct GenreChangeImpact {
    pub tracks: i64,
    pub genres: i64,
    pub takes_point: bool,
}

/// The result of a genre change. `track_ids` are the changed tracks; `landed_ids` holds the kept genre
/// of each merge group and is empty for a removal. Mirrors GenreChangeOutcome.
#[derive(Debug, Clone, Serialize)]
pub struct GenreChangeOutcome {
    pub tracks: i64,
    pub genres: i64,
    pub point_saved: bool,
    pub track_ids: Vec<i64>,
    pub landed_ids: Vec<i64>,
}

/// The stage a running scan is in. `enumerating` while the folder is walked, `reading` while
/// tags are parsed, `done` on the single terminal emit.
#[derive(Debug, Clone, Copy, Serialize)]
#[serde(rename_all = "lowercase")]
pub enum ScanPhase {
    Enumerating,
    Reading,
    Done,
}

/// A progress tick sent over the invocation's channel. `scanned` is monotonic and never
/// exceeds `total`; the frontend takes the max. `done` marks the guaranteed final tick.
#[derive(Debug, Clone, Serialize)]
pub struct ScanProgress {
    pub phase: ScanPhase,
    pub scanned: u32,
    pub total: u32,
    pub errors: u32,
    pub done: bool,
}

/// The result of a finished (or cancelled) scan. `seen` is how many files were actually
/// processed; on a full pass it equals `total`, on a cancel it is lower. `errors` counts
/// files whose tags could not be read but were still indexed from their path and stats.
/// `missing`/`returned` are rows flagged gone and rows cleared as returned this pass; `removed`
/// is reserved for a future purge command and reads 0 during a scan. `offline_roots` are the ids
/// of roots that could not be read this pass; their rows were left untouched. `deferred` counts
/// files still being written, left unindexed until a later pass; their paths stay backend-side.
/// `issues` is the count of recorded read issues standing after the pass, across every root, so it
/// stays true on a pass that skips the failed files; `issue_changes` are the issues this pass found
/// new or with a changed reason, also backend-side.
#[derive(Debug, Clone, Serialize)]
pub struct ScanSummary {
    pub total: u32,
    pub seen: u32,
    pub inserted: u32,
    pub updated: u32,
    pub skipped: u32,
    pub removed: u32,
    pub missing: u32,
    pub returned: u32,
    pub errors: u32,
    pub cancelled: bool,
    pub offline_roots: Vec<i64>,
    pub deferred: u32,
    #[serde(skip)]
    pub deferred_paths: Vec<std::path::PathBuf>,
    pub issues: u32,
    #[serde(skip)]
    pub issue_changes: Vec<crate::db::scan_issues::DraftChange>,
}

/// What a recovery run did with unfinished writes: originals put back, writes completed, files left
/// on an offline folder, and the absolute paths of files it left as they are. Mirrors WriteRecovery in
/// types.ts, where the command answers null for an empty report.
#[derive(Debug, Clone, Default, PartialEq, Eq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct WriteRecovery {
    pub restored: u32,
    pub finished: u32,
    pub held_offline: u32,
    pub needs_attention: Vec<String>,
    /// One key per held or moved row behind `held_offline` and `needs_attention`, with its path
    /// when it is an attention entry. The two counts are only ever changed through these keys.
    #[serde(skip)]
    holds: Vec<(String, Option<String>)>,
}

impl WriteRecovery {
    pub fn is_empty(&self) -> bool {
        self.restored == 0
            && self.finished == 0
            && self.held_offline == 0
            && self.needs_attention.is_empty()
    }

    /// Lists the file of journal row `op` as needing attention.
    pub fn flag(&mut self, op: &str, path: String) {
        self.add(format!("attention:{op}"), Some(path));
    }

    /// Counts journal row `op` as waiting on an offline folder.
    pub fn flag_offline(&mut self, op: &str) {
        self.add(format!("offline:{op}"), None);
    }

    /// Adds `other`; a row both reports flag is counted once, and a path is listed once.
    pub fn merge(&mut self, other: WriteRecovery) {
        self.restored += other.restored;
        self.finished += other.finished;
        for (key, path) in other.holds {
            self.add(key, path);
        }
    }

    /// The part of this report not yet in `reported`, which then holds every key of it. Restored and
    /// finished rows are gone once settled, so they always count.
    pub fn unreported(self, reported: &mut HashSet<String>) -> WriteRecovery {
        let mut fresh = WriteRecovery {
            restored: self.restored,
            finished: self.finished,
            ..WriteRecovery::default()
        };
        for (key, path) in self.holds {
            if reported.insert(key.clone()) {
                fresh.add(key, path);
            }
        }
        fresh
    }

    fn add(&mut self, key: String, path: Option<String>) {
        if self.holds.iter().any(|(known, _)| *known == key) {
            return;
        }
        match &path {
            Some(p) if !self.needs_attention.contains(p) => self.needs_attention.push(p.clone()),
            Some(_) => {}
            None => self.held_offline += 1,
        }
        self.holds.push((key, path));
    }
}

/// The newest write batch that changed a file, for the Settings last-write line. `at` is epoch
/// milliseconds. Mirrors LastFileWrite in types.ts, where the command answers null before the first.
#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct LastFileWrite {
    pub batch_id: i64,
    pub kind: String,
    pub label: Option<String>,
    pub at: i64,
    pub files: i64,
    pub undoable: bool,
}

/// The formats each kind of file write handles, as lowercase format ids. Mirrors WriteFormats in
/// types.ts.
#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
pub struct WriteFormats {
    pub trim: Vec<String>,
    pub tags: Vec<String>,
    pub lyrics: Vec<String>,
}

/// The library row's size and mtime, in epoch seconds, when the editor took its analysis. Mirrors
/// `TrimReplaceJob.expect` in types.ts.
#[derive(Debug, Clone, Copy, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct TrimExpect {
    pub size_bytes: i64,
    pub mtime: i64,
}

/// A trim in place: the library track and the one segment it keeps. Mirrors TrimReplaceJob in
/// types.ts.
#[derive(Debug, Clone, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct TrimReplaceJob {
    pub track_id: i64,
    pub segment: Segment,
    pub expect: TrimExpect,
    /// The frames the user confirmed, from `trim_replace_plan`. A trim whose own plan differs is
    /// refused as changed; a job without one is not checked.
    #[serde(default)]
    pub plan: Option<PlannedFrames>,
}

/// The frames a trim plan keeps. Mirrors `TrimReplaceJob.plan` in types.ts.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct PlannedFrames {
    pub start_frame: u64,
    pub end_frame: u64,
}

/// What a trim in place will write, asked before the confirm: the frames it keeps, whether they
/// moved from the job's to fit the format, the markers or chapters it moves, whether loudness tags
/// are removed, and why it cannot trim the file, when it cannot. Mirrors TrimPlan in types.ts.
#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct TrimPlan {
    pub start_frame: u64,
    pub end_frame: u64,
    pub snapped: bool,
    pub moved: Option<TrimMoved>,
    pub loudness_removed: bool,
    pub refusal: Option<TrimRefusal>,
}

/// The time-tied points a trim moves by its head cut: markers (WAV cue points and sampler loops,
/// FLAC cue tracks, MP3 chapters and timing events) or M4A chapters.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize)]
pub struct TrimMoved {
    pub kind: MovedKind,
    pub n: u32,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize)]
#[serde(rename_all = "camelCase")]
pub enum MovedKind {
    Markers,
    Chapters,
}

/// Why a file cannot be trimmed in place: a shape the writer does not trim, or a marker inside the
/// removed part.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize)]
#[serde(rename_all = "camelCase")]
pub enum TrimRefusal {
    Layout,
    PointInCut,
}

/// A finished trim: its undo row, the kept backup's file name, and when that backup expires in
/// epoch milliseconds, None when it is kept until discarded. Mirrors TrimReplaceResult in types.ts.
#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct TrimReplaceResult {
    pub undo_id: i64,
    /// What `trim_undo` is asked with: the id paired with the backup name, so a stale handle never
    /// reaches a later row that took over the id.
    pub undo_handle: String,
    pub backup_name: String,
    pub expires_at: Option<i64>,
}

/// A finished lyrics save: the handle of the undo it can take, whether the text was converted to
/// UTF-8 from the encoding it was read in, and where it landed. Mirrors LyricsSaveResult in types.ts.
#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct LyricsSaveResult {
    pub undo_handle: String,
    pub reencoded: bool,
    pub wrote: Vec<LyricsWritten>,
}

/// Where a lyrics save lands: the `.lrc` beside the file, or the music file's own tags. Mirrors
/// LyricsWritten in types.ts.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize)]
#[serde(rename_all = "camelCase")]
pub enum LyricsWritten {
    Sidecar,
    Tags,
}

/// What a lyrics save expects to find, as the view read it: the hash of the `.lrc` and of the tag
/// field, each None when there was none. Mirrors LyricsSaveExpect in types.ts.
#[derive(Debug, Clone, Default, PartialEq, Eq, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct LyricsSaveExpect {
    pub sidecar_hash: Option<String>,
    pub tag_hash: Option<String>,
}

/// Where a kept backup stands: on disk, gone from disk, or on a folder that does not answer.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize)]
#[serde(rename_all = "camelCase")]
pub enum KeptState {
    Kept,
    Missing,
    Offline,
}

/// One hidden original kept beside a trimmed or stamped file. Times are epoch milliseconds. Mirrors
/// KeptBackup in types.ts.
#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct KeptBackup {
    pub undo_id: i64,
    /// `trim` or `stamp`.
    pub kind: String,
    pub batch_id: i64,
    pub batch_label: Option<String>,
    /// What `trim_undo` is asked with, as on `TrimReplaceResult`.
    pub undo_handle: String,
    pub track_id: Option<i64>,
    pub root_id: Option<i64>,
    pub title: String,
    pub rel_path: String,
    pub root_label: String,
    pub size: i64,
    pub kept_at: i64,
    pub expires_at: Option<i64>,
    pub original_duration_ms: Option<i64>,
    pub trimmed_duration_ms: Option<i64>,
    pub state: KeptState,
    pub can_undo: bool,
}

/// What discarding one kept backup did. `left_in_place` is a file changed since it was kept: its
/// entry went and the file stayed. Mirrors KeptDiscardOutcome in types.ts.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct KeptDiscardOutcome {
    pub left_in_place: bool,
}

/// What putting a stamp batch's originals back did: files put back, files changed since the write
/// and left as they are, backups that could not be found, files the player holds, and files that
/// could not be written now (locked, read-only, no room, refused). Mirrors KeptPutBackOutcome in types.ts.
#[derive(Debug, Clone, Copy, Default, PartialEq, Eq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct KeptPutBackOutcome {
    pub restored: u32,
    pub changed: u32,
    pub missing: u32,
    pub in_use: u32,
    pub failed: u32,
}

/// What discarding every kept backup did. Mirrors KeptDiscardAllOutcome in types.ts.
#[derive(Debug, Clone, Copy, Default, PartialEq, Eq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct KeptDiscardAllOutcome {
    pub discarded: u32,
    pub left_in_place: u32,
    pub offline: u32,
    /// Backups that could not be deleted or that an unfinished write still targets; they stay.
    pub failed: u32,
}

/// What a tag write covers: whole albums, chosen tracks, or every track it can reach. Mirrors
/// StampScope in types.ts.
#[derive(Debug, Clone, PartialEq, Eq, Deserialize)]
#[serde(tag = "kind", rename_all = "camelCase")]
pub enum StampScope {
    #[serde(rename_all = "camelCase")]
    Albums { album_ids: Vec<i64> },
    #[serde(rename_all = "camelCase")]
    Tracks { track_ids: Vec<i64> },
    Library,
}

/// A tag field a write can set. Mirrors StampField in types.ts.
#[derive(Debug, Clone, Copy, PartialEq, Eq, PartialOrd, Ord, Hash, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub enum StampField {
    Title,
    Artist,
    Album,
    AlbumArtist,
    Year,
    Track,
    Disc,
    Genres,
}

/// Why a file is left alone by a tag write. Mirrors SkipReason in types.ts.
#[derive(Debug, Clone, Copy, PartialEq, Eq, PartialOrd, Ord, Hash, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub enum SkipReason {
    Unchanged,
    InUse,
    ReadOnly,
    Comment,
    Unsupported,
    Offline,
    Missing,
    Failed,
    Changed,
    Edited,
    Layout,
}

/// One field a file would change; `from` is None when the file holds no value. Mirrors StampChange
/// in types.ts.
#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
pub struct StampChange {
    pub field: StampField,
    pub from: Option<String>,
    pub to: String,
}

/// The changes planned for one file. Mirrors StampFilePlan in types.ts.
#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct StampFilePlan {
    pub track_id: i64,
    pub title: String,
    pub rel_path: String,
    pub changes: Vec<StampChange>,
}

/// How many files a stamp of a scope would change. Mirrors the answer of `stampDifferCount` in ipc.ts.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize)]
pub struct StampCount {
    pub files: usize,
}

/// A track named in a preview skip or a result group. `root_label` names the library folder of an
/// offline file only. Mirrors TrackRef in types.ts.
#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct TrackRef {
    pub track_id: i64,
    pub title: String,
    pub rel_path: String,
    pub root_label: Option<String>,
}

/// The files a preview leaves alone for one reason. Mirrors StampSkipGroup in types.ts.
#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
pub struct StampSkipGroup {
    pub reason: SkipReason,
    pub tracks: Vec<TrackRef>,
}

/// A drive that cannot hold the kept copies of its files, in bytes.
#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
pub struct SpaceShort {
    pub drive: String,
    pub needed: u64,
    pub free: u64,
}

/// The dry run of a tag write. `preview_id` names the snapshot a run commits; `backup_bytes` is the
/// space the kept copies of the planned files take. Mirrors StampPreview in types.ts.
#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct StampPreview {
    pub preview_id: String,
    pub files: Vec<StampFilePlan>,
    pub skips: Vec<StampSkipGroup>,
    pub export_running: bool,
    pub exports_affected: u32,
    /// The file a library-wide write tries first; None when the scope has no sample step.
    pub sample_track_id: Option<i64>,
    pub backup_bytes: u64,
    pub space_short: Vec<SpaceShort>,
}

/// Which files a run writes: the whole preview, its sample alone, or the rest into the sample's
/// batch. Mirrors StampMode in types.ts.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Deserialize)]
#[serde(tag = "kind", rename_all = "camelCase")]
pub enum StampMode {
    All,
    #[serde(rename_all = "camelCase")]
    Sample { track_id: i64 },
    #[serde(rename_all = "camelCase")]
    Rest { batch_id: i64 },
}

/// What happened to one file of a batch: written, put back by an undo, or left alone. Serialized as
/// "written", "reverted" or the skip reason. Mirrors StampOutcome in types.ts.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum StampOutcome {
    Written,
    Reverted,
    Skipped(SkipReason),
}

impl Serialize for StampOutcome {
    fn serialize<S: serde::Serializer>(&self, s: S) -> Result<S::Ok, S::Error> {
        match self {
            StampOutcome::Written => s.serialize_str("written"),
            StampOutcome::Reverted => s.serialize_str("reverted"),
            StampOutcome::Skipped(reason) => reason.serialize(s),
        }
    }
}

/// One event of a batch on its channel. File events are never throttled. Mirrors StampEvent in
/// types.ts.
#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
#[serde(tag = "kind", rename_all = "camelCase")]
pub enum StampEvent {
    Started {
        total: u32,
    },
    #[serde(rename_all = "camelCase")]
    File {
        index: u32,
        track_id: i64,
        outcome: StampOutcome,
        #[serde(skip_serializing_if = "Option::is_none")]
        detail: Option<String>,
    },
    Finished {
        summary: StampSummary,
    },
}

/// Every track of a run that ended with one outcome. Mirrors StampResultGroup in types.ts.
#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
pub struct StampResultGroup {
    pub outcome: StampOutcome,
    pub tracks: Vec<TrackRef>,
}

/// How a run ended. `cancelled` is also set when the run stopped itself for too many failures,
/// which `stopped_for_failures` marks. Mirrors StampSummary in types.ts.
#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct StampSummary {
    pub batch_id: i64,
    pub cancelled: bool,
    pub groups: Vec<StampResultGroup>,
    pub point_saved: bool,
    pub stopped_for_failures: bool,
}

/// The `library:sync` tick: whether a background session runs and its running totals across passes.
/// Mirrors LibrarySyncTick in types.ts.
#[derive(Debug, Clone, Serialize)]
pub struct LibrarySyncTick {
    pub running: bool,
    pub scanned: u32,
    pub total: u32,
    pub deferred: u32,
}

/// The `library:delta` payload: the ids of rows a session changed, or a reload when too many changed
/// to fetch one by one. Mirrors LibraryDelta in types.ts.
#[derive(Debug, Clone, PartialEq, Serialize)]
#[serde(untagged)]
pub enum LibraryDelta {
    Ids { ids: Vec<i64> },
    Reload { reload: bool },
}

/// The `library:summary` payload: one background session's totals, sent once at its end. `issues` is
/// the standing count after the last pass, not a sum; `new_issues` counts the issues first recorded
/// during the session. Mirrors LibrarySyncSummary in types.ts.
#[derive(Debug, Clone, Default, Serialize)]
pub struct LibrarySyncSummary {
    pub inserted: u32,
    pub updated: u32,
    pub missing: u32,
    pub returned: u32,
    pub deferred: u32,
    pub errors: u32,
    pub offline_roots: Vec<i64>,
    pub issues: u32,
    pub new_issues: u32,
}

/// How a root is kept current: `watching` on live change notifications, `polling` on a pass when the
/// window regains focus, `offline` while it cannot be read. Mirrors RootWatchMode in types.ts.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize)]
#[serde(rename_all = "lowercase")]
pub enum RootWatchMode {
    Watching,
    Polling,
    Offline,
}

/// One root's watch mode, as sent on `library:roots-state`. Mirrors RootWatchState in types.ts.
#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
pub struct RootWatchState {
    pub id: i64,
    pub mode: RootWatchMode,
}

/// The library-sync snapshot `get_library_sync_status` returns. Mirrors LibrarySyncStatus in types.ts.
#[derive(Debug, Clone, Default, Serialize)]
pub struct LibrarySyncStatus {
    pub enabled: bool,
    pub running: bool,
    pub scanned: u32,
    pub total: u32,
    pub roots: Vec<RootWatchState>,
}

/// How the present tracks stand for loudness levelling, from `loudness_coverage` and the
/// `loudness:progress` event: a tag track gain, a measured value, tried with no value, or still to visit.
/// The four buckets sum to `total`. Mirrors LoudnessCoverage in types.ts.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize)]
pub struct LoudnessCoverage {
    pub total: u32,
    pub tagged: u32,
    pub measured: u32,
    pub unmeasurable: u32,
    pub pending: u32,
}

/// Sort direction for `list_tracks`.
#[derive(Debug, Clone, Copy, Deserialize)]
#[serde(rename_all = "lowercase")]
pub enum SortDir {
    Asc,
    Desc,
}

/// A sort request from the frontend. `column` is validated against an explicit allowlist
/// before it reaches any SQL, so it can never inject.
#[derive(Debug, Clone, Deserialize)]
pub struct SortSpec {
    pub column: String,
    pub dir: SortDir,
}

/// The `list_tracks` payload: the requested window of rows plus the full count for the
/// current filter, ignoring offset and limit.
#[derive(Debug, Clone, Serialize)]
pub struct ListTracksResponse {
    pub rows: Vec<TrackRow>,
    pub total: u32,
}

/// The thumbnail size a cover command is asked for. `thumb` is the small candidate-list size,
/// `grid` the album wall card size, `detail` the larger peek size. Each maps to a bounded longest edge in the cover pipeline.
#[derive(Debug, Clone, Copy, Deserialize)]
#[serde(rename_all = "lowercase")]
pub enum CoverSize {
    Thumb,
    Grid,
    Detail,
}

/// Where a resolved cover's art came from, surfaced to the frontend for its provenance line.
/// `Library` is a Plisto cover the user set; `Automatic` one worn by an item that has no art.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize)]
#[serde(rename_all = "lowercase")]
pub enum CoverSource {
    Embedded,
    Adjacent,
    Imported,
    Library,
    Automatic,
}

/// The single resolved cover for a track: a cache-file path the frontend wraps with
/// `convertFileSrc`, the source art's pixel dimensions, and where it came from. `library_id` names
/// the Plisto cover for a library or automatic source.
#[derive(Debug, Clone, Serialize)]
pub struct CoverRef {
    pub path: String,
    pub width: i64,
    pub height: i64,
    pub source: CoverSource,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub library_id: Option<String>,
}

/// What a cover binding applies to: one album, one playlist, a set of tracks, or one folder by path.
/// Mirrors CoverTarget in types.ts.
#[derive(Debug, Clone, Deserialize)]
#[serde(tag = "kind", rename_all = "snake_case")]
pub enum CoverTarget {
    Album { id: i64 },
    Playlist { id: i64 },
    Tracks { ids: Vec<i64> },
    Folder { path: String },
}

/// A target's cover binding as the picker reads it. `cover_id` and `source` describe the bound cover,
/// None when nothing is bound; `kept_art` is the user's own cover a library cover replaced, present
/// only while the binding is a library cover. `own_art` is true when clearing the binding still
/// leaves art showing. Mirrors CoverState in types.ts.
#[derive(Debug, Clone, Serialize)]
pub struct CoverState {
    pub cover_id: Option<i64>,
    pub source: Option<CoverSource>,
    pub library_id: Option<String>,
    pub kept_art_id: Option<i64>,
    pub kept_art: Option<CoverRef>,
    pub own_art: bool,
}

/// A rendered library cover stored in the manifest: its cover id, for a binding, and its detail-size
/// cover. Mirrors LibraryCoverImport in types.ts.
#[derive(Debug, Clone, Serialize)]
pub struct LibraryCoverImport {
    pub cover_id: i64,
    pub cover: CoverRef,
}

/// The items that have no art and would wear an automatic cover, counted by kind, with up to six of
/// them to draw. Mirrors CoverlessSummary in types.ts.
#[derive(Debug, Clone, Serialize)]
pub struct CoverlessSummary {
    pub albums: i64,
    pub singles: i64,
    pub tracks: i64,
    pub samples: Vec<CoverlessSample>,
}

/// How many albums an export would write with only an automatic cover, and the first one's title (None
/// when it has none). Mirrors AutoOnlyExport in types.ts.
#[derive(Debug, Clone, Serialize)]
pub struct AutoOnlyExport {
    pub count: i64,
    pub title: Option<String>,
}

/// One coverless item and the Plisto cover it would wear under the chosen styles. `title` is None when
/// the cover draws no title or the item has none. Mirrors CoverlessSample in types.ts.
#[derive(Debug, Clone, Serialize)]
pub struct CoverlessSample {
    pub kind: &'static str,
    pub id: i64,
    pub library_id: String,
    pub version: u32,
    pub seed: String,
    pub title: Option<String>,
}

/// One selectable art source for the cover picker: a generated thumb path plus its provenance.
/// `origin_path` is the on-disk file the art was read from (the audio file for embedded art,
/// the image file for an adjacent one), used to label the source.
#[derive(Debug, Clone, Serialize)]
pub struct CoverCandidate {
    pub source: CoverSource,
    pub origin_path: Option<String>,
    pub path: String,
    pub width: i64,
    pub height: i64,
}

/// One album's brief identity for a discovered folder that resolves to exactly one album: its id,
/// title (None = untitled, resolved to a display default in the UI), and whether it already carries
/// a cover. Attached to an ImageFolderGroup only on the exactly-one-album case. Field names
/// serialize snake_case verbatim like every other DTO here. Mirrors AlbumBrief in types.ts.
#[derive(Debug, Clone, Serialize)]
pub struct AlbumBrief {
    pub id: i64,
    pub title: Option<String>,
    pub has_cover: bool,
}

/// One folder of loose images found by the covers sweep: the real-case folder path and its leaf
/// name, the image paths inside it, whether the folder still needs a cover (computed against the
/// resolver, not raw SQL), the album it resolves to when its tracks map to exactly one, and its
/// count of non-missing tracks. Streamed one per folder over the discovery channel. Mirrors
/// ImageFolderGroup in types.ts.
#[derive(Debug, Clone, Serialize)]
pub struct ImageFolderGroup {
    pub folder_path: String,
    pub folder_name: String,
    pub images: Vec<String>,
    pub needs_cover: bool,
    pub album: Option<AlbumBrief>,
    pub track_count: i64,
}

/// One album shaped for the frontend, with `track_count` from a COUNT join over its membership.
/// Nullable metadata is `Option` (NULL = unset, resolved to a display default in the UI, never an
/// empty string); `cover_id` points into the shared `covers` manifest or is None. `kind` is
/// 'album' for a plain album or 'single' for an album-of-one; the frontend splits buckets on it.
#[derive(Debug, Clone, Serialize)]
pub struct AlbumRow {
    pub id: i64,
    pub title: Option<String>,
    pub album_artist: Option<String>,
    pub year: Option<i64>,
    pub genre: Option<String>,
    pub cover_id: Option<i64>,
    pub kind: String,
    pub track_count: i64,
    pub created_at: i64,
    pub updated_at: i64,
}

/// One membership row for the album drawer: the immutable source cache and the per-track override
/// side by side, so the frontend resolves `override ?? raw` for display itself. The source fields
/// join in from the track's own row; the override and numbering live on `album_tracks`.
#[derive(Debug, Clone, Serialize)]
pub struct AlbumTrackRow {
    pub album_id: i64,
    pub track_id: i64,
    pub source_path: String,
    pub filename: String,
    pub duration_secs: Option<f64>,
    pub track_no: Option<i64>,
    pub disc_no: Option<i64>,
    pub raw_title: Option<String>,
    pub raw_artist: Option<String>,
    pub title_override: Option<String>,
    pub artist_override: Option<String>,
    pub has_embedded_cover: Option<bool>,
    pub missing_at: Option<i64>,
    // Whether this membership keeps the track's own embedded/adjacent art on export instead of the
    // album cover. Per-membership, so a track flagged in one album carries no flag as a loose track.
    pub keep_own_cover: bool,
    // The track's genres, as vocabulary ids in position order. Genre is per-track and multi-valued,
    // so this carries each row's own list; empty when the track has none. The album view derives its
    // union from these across members.
    pub genre_ids: Vec<i64>,
}

/// The album-metadata patch: a full-set replace of the four editable fields. The frontend sends
/// the whole current set on commit, so a None clears its column to NULL.
#[derive(Debug, Clone, Deserialize)]
pub struct AlbumFields {
    pub title: Option<String>,
    pub album_artist: Option<String>,
    pub year: Option<i64>,
    pub genre: Option<String>,
}

/// One group of an albums-from-tags batch: the loose tracks to file, in play order, and where they
/// go. Mirrors TagAlbumPlan in types.ts.
#[derive(Debug, Clone, Deserialize)]
pub struct TagAlbumPlan {
    pub track_ids: Vec<i64>,
    pub target: TagAlbumTarget,
}

/// Where a plan's tracks land: a new album seeded with `fields`, or appended to an existing album.
/// Tagged on `kind` ('new' / 'existing'). Mirrors TagAlbumTarget in types.ts.
#[derive(Debug, Clone, Deserialize)]
#[serde(tag = "kind", rename_all = "snake_case")]
pub enum TagAlbumTarget {
    New { fields: AlbumFields },
    Existing { album_id: i64 },
}

/// One membership an albums-from-tags batch wrote: the track and its per-disc position.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct TagAlbumMember {
    pub track_id: i64,
    pub track_no: i64,
}

/// A new album an albums-from-tags batch created: its whole row and its members, enough to delete it
/// on undo and to re-insert it under the same id on redo.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct TagAlbumCreated {
    pub id: i64,
    pub title: Option<String>,
    pub album_artist: Option<String>,
    pub year: Option<i64>,
    pub genre: Option<String>,
    pub cover_id: Option<i64>,
    pub kind: String,
    pub created_at: i64,
    pub updated_at: i64,
    pub members: Vec<TagAlbumMember>,
}

/// An existing album an albums-from-tags batch appended to: the added members and the updated_at
/// stamps on either side, so undo restores the prior stamp and redo the batch's own.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct TagAlbumExtended {
    pub album_id: i64,
    pub members: Vec<TagAlbumMember>,
    pub prev_updated_at: i64,
    pub updated_at: i64,
}

/// Everything one albums-from-tags batch wrote. It travels to the frontend and back, so the undo and
/// redo of the batch replay exactly these rows. Mirrors TagAlbumReceipt in types.ts.
#[derive(Debug, Clone, Default, PartialEq, Eq, Serialize, Deserialize)]
pub struct TagAlbumReceipt {
    pub created: Vec<TagAlbumCreated>,
    pub extended: Vec<TagAlbumExtended>,
}

/// Two tracks the user marked as not duplicates, lower id first. Mirrors DismissedPair in types.ts.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
pub struct DismissedPair {
    pub track_lo: i64,
    pub track_hi: i64,
}

/// Two albums the user marked as not twins, lower id first. Mirrors AlbumPair in types.ts.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
pub struct AlbumPair {
    pub album_lo: i64,
    pub album_hi: i64,
}

/// A whole `album_twin_dismissals` row, as a merge records it to put it back on undo.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
pub struct AlbumTwinDismissal {
    pub album_lo: i64,
    pub album_hi: i64,
    pub dismissed_at: i64,
}

/// One album merge to run: the album that stays and the albums folded into it. Mirrors
/// AlbumMergeRequest in types.ts.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct AlbumMergeRequest {
    pub keeper_id: i64,
    pub twin_ids: Vec<i64>,
}

/// The keeper fields a merge may fill, with the row stamp. Mirrors AlbumMergeFields in types.ts.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct AlbumMergeFields {
    pub title: Option<String>,
    pub album_artist: Option<String>,
    pub year: Option<i64>,
    pub genre: Option<String>,
    pub cover_id: Option<i64>,
    pub visualizer: Option<String>,
    pub updated_at: i64,
}

/// A whole `albums` row a merge deleted, every column kept so the undo re-creates it under its id.
/// Mirrors AlbumMergeRemovedAlbum in types.ts.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct AlbumMergeRemovedAlbum {
    pub id: i64,
    pub title: Option<String>,
    pub album_artist: Option<String>,
    pub year: Option<i64>,
    pub genre: Option<String>,
    pub cover_id: Option<i64>,
    pub created_at: i64,
    pub updated_at: i64,
    pub kind: String,
    pub visualizer: Option<String>,
}

/// One member a merge moved into the keeper, with its number before and after. Mirrors
/// AlbumMergeMovedMember in types.ts.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
pub struct AlbumMergeMovedMember {
    pub track_id: i64,
    pub from_album_id: i64,
    pub track_no_before: Option<i64>,
    pub track_no_after: i64,
    pub keep_own_cover: bool,
}

/// A playlist album entry a merge re-pointed at the keeper, with its playlist and the album it named
/// before. Mirrors AlbumMergeMovedEntry in types.ts.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
pub struct AlbumMergeMovedEntry {
    pub slot_id: i64,
    pub playlist_id: i64,
    pub from_album_id: i64,
}

/// A pinned album item a merge re-pointed at the keeper, with its box and the album it named before.
/// Mirrors AlbumMergeMovedPinItem in types.ts.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
pub struct AlbumMergeMovedPinItem {
    pub item_id: i64,
    pub pin_id: i64,
    pub from_album_id: i64,
}

/// Everything one album merge wrote. It travels to the frontend and back, so the undo replays exactly
/// these rows. `removed_dismissals` are the dismissed pairs the twins took with them; `removed_notes`
/// are the twins' notes; a receipt without `moved_pin_items` or the note fields reads as none moved. Mirrors AlbumMergeReceipt in types.ts.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct AlbumMergeReceipt {
    pub keeper_id: i64,
    pub keeper_before: AlbumMergeFields,
    pub keeper_after: AlbumMergeFields,
    pub removed_albums: Vec<AlbumMergeRemovedAlbum>,
    pub moved_members: Vec<AlbumMergeMovedMember>,
    pub moved_entries: Vec<AlbumMergeMovedEntry>,
    pub removed_dismissals: Vec<AlbumTwinDismissal>,
    #[serde(default)]
    pub moved_pin_items: Vec<AlbumMergeMovedPinItem>,
    #[serde(default)]
    pub keeper_note_before: Option<AlbumNote>,
    #[serde(default)]
    pub keeper_note_after: Option<AlbumNote>,
    #[serde(default)]
    pub removed_notes: Vec<AlbumNote>,
}

/// Why one requested merge was refused, serialized snake_case. Mirrors AlbumMergeRefusal in types.ts.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum AlbumMergeRefusalReason {
    KeeperGone,
    KeeperSingle,
    TwinSingle,
    TwinGone,
    KeeperInTwins,
    RepeatedTwin,
    NoTwins,
}

/// A refused merge: the request's keeper, the reason, and the album the reason names with its title,
/// None when that album is gone or untitled. Mirrors AlbumMergeRefusal in types.ts.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct AlbumMergeRefusal {
    pub keeper_id: i64,
    pub reason: AlbumMergeRefusalReason,
    pub album_id: i64,
    pub album_title: Option<String>,
}

/// What a batch of album merges did: one receipt per merged group, and every refused group. Mirrors
/// AlbumMergeOutcome in types.ts.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct AlbumMergeOutcome {
    pub receipts: Vec<AlbumMergeReceipt>,
    pub refused: Vec<AlbumMergeRefusal>,
}

/// A disc and track number as the preview names them. Mirrors AlbumMergeDiscNumber in types.ts.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
pub struct AlbumMergeDiscNumber {
    pub disc: i64,
    pub no: i64,
}

/// A moved member that takes a new number on its disc, `from` None when it had none. Mirrors
/// AlbumMergeRenumber in types.ts.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
pub struct AlbumMergeRenumber {
    pub disc: i64,
    pub from: Option<i64>,
    pub to: i64,
}

/// What a merge does to one keeper field: the value kept, the twin values dropped, or the one filled
/// in. Mirrors AlbumMergeFieldOutcome in types.ts.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct AlbumMergeFieldOutcome {
    pub field: String,
    pub kept: Option<String>,
    pub dropped: Vec<String>,
    pub filled: Option<String>,
}

/// Where the merged album's cover comes from, serialized camelCase. Mirrors AlbumMergeCoverKind in
/// types.ts.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub enum AlbumMergeCoverKind {
    Keeper,
    KeeperOverOther,
    Filled,
    Members,
}

/// The cover outcome; `from_album_id` names the twin a filled cover comes from. Mirrors
/// AlbumMergeCover in types.ts.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
pub struct AlbumMergeCover {
    pub kind: AlbumMergeCoverKind,
    pub from_album_id: Option<i64>,
}

/// The slots a playlist holds on the twins that move to the keeper. Mirrors AlbumMergeEntryMove in
/// types.ts.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
pub struct AlbumMergeEntryMove {
    pub playlist_id: i64,
    pub slots: i64,
}

/// What merging into one keeper would do, as the preview lists it. Mirrors AlbumMergePlanView in
/// types.ts.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct AlbumMergePlanView {
    pub keeper_id: i64,
    pub moved: i64,
    pub total_tracks: i64,
    pub kept_numbers: Vec<AlbumMergeDiscNumber>,
    pub renumbered: Vec<AlbumMergeRenumber>,
    pub shared_titles: i64,
    pub fields: Vec<AlbumMergeFieldOutcome>,
    pub cover: AlbumMergeCover,
    pub entries: Vec<AlbumMergeEntryMove>,
    pub keeper_playlists: Vec<i64>,
}

/// One candidate keeper's preview: its plan, or the refusal that stops it. Mirrors
/// AlbumMergeKeeperPreview in types.ts.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct AlbumMergeKeeperPreview {
    pub plan: Option<AlbumMergePlanView>,
    pub refusal: Option<AlbumMergeRefusal>,
}

/// The previews of one request, one per album of the group taken as keeper: the request's keeper
/// first, then its twins in request order. Mirrors AlbumMergePreview in types.ts.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct AlbumMergePreview {
    pub keeper_id: i64,
    pub twin_ids: Vec<i64>,
    pub by_keeper: Vec<AlbumMergeKeeperPreview>,
}

/// A remembered export destination the merge note is computed against. Mirrors MergeExportTarget in
/// types.ts.
#[derive(Debug, Clone, Deserialize)]
pub struct MergeExportTarget {
    pub label: String,
    pub config: ExportConfig,
}

/// An album outside the merge whose export folder shifts because of it. Mirrors AlbumMergeShift in
/// types.ts.
#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
pub struct AlbumMergeShift {
    pub album_id: i64,
    pub from_dir: String,
    pub to_dir: String,
}

/// Why an exported keeper exports again, the first cause that holds: a cover it takes, an album artist
/// or year it fills, a title it fills, its folder changing, or anything else that moves its files.
/// Serialized camelCase. Mirrors the keeper_reason of AlbumMergeExportLine in types.ts.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize)]
#[serde(rename_all = "camelCase")]
pub enum AlbumMergeKeeperReason {
    Cover,
    ArtistOrYear,
    Title,
    Folder,
    Other,
}

/// What one merge does at one export destination. `moved` counts every track the merge moves;
/// `moved_exported` says whether any of them was exported there before. Mirrors AlbumMergeExportLine
/// in types.ts.
#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
pub struct AlbumMergeExportLine {
    pub destination: String,
    pub moved_exported: bool,
    pub moved: usize,
    pub leftover_dirs: Vec<String>,
    pub keeper_reexports: bool,
    // Some exactly when the keeper exports again.
    pub keeper_reason: Option<AlbumMergeKeeperReason>,
    pub shifted: Vec<AlbumMergeShift>,
}

/// The export consequences of one merge request, one line per destination it applies to. Mirrors
/// AlbumMergeExportNote in types.ts.
#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
pub struct AlbumMergeExportNote {
    pub keeper_id: i64,
    pub lines: Vec<AlbumMergeExportLine>,
}
/// A play row or pinned item a merge re-pointed at the keeper, with the track it held before.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
pub struct MergeMovedRow {
    pub id: i64,
    pub track_id: i64,
}

/// A playlist slot a merge re-pointed at the keeper, with its playlist and the track it held before. A
/// receipt that predates `playlist_id` reads it as None. Mirrors MergeMovedSlot in types.ts.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
pub struct MergeMovedSlot {
    pub id: i64,
    #[serde(default)]
    pub playlist_id: Option<i64>,
    pub track_id: i64,
}

/// One album membership row as a merge removed or added it, enough to put it back exactly.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
pub struct MergeMembership {
    pub album_id: i64,
    pub track_id: i64,
    pub track_no: Option<i64>,
    pub keep_own_cover: bool,
}

/// An album whose membership a merge changed, with its updated_at before the merge stamped it.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
pub struct MergeAlbumStamp {
    pub album_id: i64,
    pub prev_updated_at: i64,
}

/// Everything one duplicate merge wrote. It travels to the frontend and back, so the undo replays
/// exactly these rows. `dismissed` holds only the pairs the merge inserted, not those already there.
/// `inherited_visualizer` is the track default the keeper took from a discard, if any, and `ratings`
/// the rating rows it changed; a receipt without either, or without `moved_pin_items`, `moved_skips` or
/// `moved_rating_events`, reads as none.
/// Mirrors MergeReceipt in types.ts.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct MergeReceipt {
    pub keeper_id: i64,
    pub moved_slots: Vec<MergeMovedSlot>,
    pub moved_plays: Vec<MergeMovedRow>,
    pub removed_memberships: Vec<MergeMembership>,
    pub added_membership: Option<MergeMembership>,
    pub album_stamps: Vec<MergeAlbumStamp>,
    pub dismissed: Vec<DismissedPair>,
    #[serde(default)]
    pub inherited_visualizer: Option<String>,
    #[serde(default)]
    pub ratings: Option<MergeRatings>,
    #[serde(default)]
    pub moved_pin_items: Vec<MergeMovedRow>,
    #[serde(default)]
    pub moved_skips: Vec<MergeMovedRow>,
    #[serde(default)]
    pub moved_rating_events: Vec<MergeMovedRow>,
}

/// The rating rows a merge changed: the keeper's row before (None when it had none) and after, and every
/// discard row it deleted. Mirrors MergeRatings in types.ts.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct MergeRatings {
    pub keeper_prior: Option<RatingRow>,
    pub keeper_after: RatingRow,
    pub discards: Vec<RatingRow>,
}

/// The per-track override patch for one membership row: a full-set replace of its overrides and
/// numbering. As with album fields, a None clears its column.
#[derive(Debug, Clone, Deserialize)]
pub struct TrackOverride {
    pub title_override: Option<String>,
    pub artist_override: Option<String>,
    pub track_no: Option<i64>,
    pub disc_no: Option<i64>,
}

/// One track's spot in an atomic album layout: its disc and its per-disc position. A None disc_no
/// falls back to disc 1 through the resolver; a None track_no sorts the row last. Named apart from
/// the frontend's own Placement, a membership-at-rest snapshot, to avoid the collision. Mirrors
/// TrackPlacement in types.ts.
#[derive(Debug, Clone, Deserialize)]
pub struct TrackPlacement {
    pub track_id: i64,
    pub disc_no: Option<i64>,
    pub track_no: Option<i64>,
}

/// The Files-view full-edit patch: every editable field of `track_edits` a track carries. A
/// full-set replace, so a None clears its column. This is the raw edit-layer value, NOT resolved
/// against the track's raw scan cache; the frontend already holds the raw fields and resolves
/// `edit ?? raw` itself, the way the album drawer does.
#[derive(Debug, Clone, Deserialize)]
pub struct TrackEditFields {
    pub title: Option<String>,
    pub artist: Option<String>,
    pub album: Option<String>,
    pub album_artist: Option<String>,
    pub year: Option<i64>,
    pub disc_no: Option<i64>,
}

/// The bulk tag patch over a multi-track selection: one shared value per set-field, applied to
/// every selected track at once. Each field is tri-state on the wire: absent (`None`) leaves that
/// column untouched, an empty string clears it to NULL, and a value sets it. Title and disc are
/// deliberately absent - they are per-track, never set across a selection. `year` rides as text
/// like the others so an empty string can carry the clear signal (an integer field could not); the
/// command parses it, leaving the year untouched when the text is not a number.
#[derive(Debug, Clone, Default, Deserialize)]
pub struct BulkSetFields {
    #[serde(default)]
    pub artist: Option<String>,
    #[serde(default)]
    pub album: Option<String>,
    #[serde(default)]
    pub album_artist: Option<String>,
    #[serde(default)]
    pub year: Option<String>,
}

/// The tally of a bulk-edit run: how many selected tracks were written. Mirrors BulkEditResult in
/// types.ts.
#[derive(Debug, Clone, Serialize)]
pub struct BulkEditResult {
    pub edited: i64,
}

/// The tally of a force-apply of album fields onto its members: how many member tracks were written.
/// Mirrors AppliedResult in types.ts.
#[derive(Debug, Clone, Serialize)]
pub struct AppliedResult {
    pub tracks: i64,
}

/// The genres one track should hold after an album save; a negative id names a NewGenre. Mirrors
/// TrackGenreList in types.ts.
#[derive(Debug, Clone, Deserialize)]
pub struct TrackGenreList {
    pub track_id: i64,
    pub genre_ids: Vec<i64>,
}

/// A genre typed during an album save, not yet in the vocabulary. Mirrors NewGenre in types.ts.
#[derive(Debug, Clone, Deserialize)]
pub struct NewGenre {
    pub key: i64,
    pub name: String,
}

/// One track of an album save's undo receipt. Mirrors TrackGenreChange in types.ts.
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
pub struct TrackGenreChange {
    pub track_id: i64,
    pub before: Vec<i64>,
    pub after: Vec<i64>,
}

/// One title write in a clean-titles apply: a track and the sanitized title to overlay onto it. The
/// command carries every other edit field through unchanged, so only the title moves. Field names
/// serialize snake_case verbatim like every other DTO here. Mirrors TrackTitle in types.ts.
#[derive(Debug, Clone, Deserialize)]
pub struct TrackTitle {
    pub track_id: i64,
    pub title: String,
}

/// The Files-view editor's hydration read: a track's raw edit-layer overrides plus its managed
/// genres, so the editor renders the edited value, the revert affordance, and the genre pills. All
/// value fields are None when the track has no `track_edits` row (a pristine track); `genre_ids` is
/// the ordered vocabulary list, empty when it carries none. Mirrors TrackEdit in types.ts.
#[derive(Debug, Clone, Serialize)]
pub struct TrackEdit {
    pub title: Option<String>,
    pub artist: Option<String>,
    pub album: Option<String>,
    pub album_artist: Option<String>,
    pub year: Option<i64>,
    pub disc_no: Option<i64>,
    pub genre_ids: Vec<i64>,
}

/// One track's resolved title and artist for a now-playing surface: the edit-layer value over the
/// raw scan value, each None when neither layer holds one. A satellite webview reads this by id, so
/// the tray and pop-out can name the current track without the main window's library store. Mirrors
/// TrackDisplay in types.ts.
#[derive(Debug, Clone, Serialize)]
pub struct TrackDisplay {
    pub title: Option<String>,
    pub artist: Option<String>,
}

/// One track's play-log aggregate for the History surface: the track id, its most recent play (unix
/// seconds), its raw play count, and how many of those plays ran to the end. The recently-played and
/// most-played reads return this same shape ordered differently. The frontend hydrates the track row
/// from its own store and reads the count and last-play stamp off this. Mirrors HistoryRow in types.ts.
#[derive(Debug, Clone, Serialize)]
pub struct HistoryRow {
    pub track_id: i64,
    pub last_played_at: i64,
    pub play_count: i64,
    pub completed_count: i64,
}

/// One raw play-log event for the History timeline: the play's own id, its track, when it happened
/// (unix seconds), and whether it ran to the end. Unlike HistoryRow this is not deduped - one event per
/// listen, so a track repeats once per play, and `play_id` keys each repeat apart. Mirrors PlayEvent in
/// types.ts.
#[derive(Debug, Clone, Serialize)]
pub struct PlayEvent {
    pub play_id: i64,
    pub track_id: i64,
    pub played_at: i64,
    pub completed: bool,
}

// ---- Year review ----

/// A calendar day in local time, `month` and `day` from 1. Mirrors LocalDay in types.ts.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize)]
pub struct LocalDay {
    pub year: i32,
    pub month: u32,
    pub day: u32,
}

/// Why a year's play count starts where it does: the whole year, the first play the log holds, or the
/// last whole-log reset inside the year. Mirrors YearSinceKind in types.ts.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize)]
#[serde(rename_all = "lowercase")]
pub enum YearSinceKind {
    Year,
    First,
    Reset,
}

/// Where a year's play count starts (unix seconds) and why. Mirrors YearSince in types.ts.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize)]
pub struct YearSince {
    pub kind: YearSinceKind,
    pub at: i64,
}

/// The year's first play: its track and when it began, or when it counted for an older play. Mirrors
/// YearFirstPlay in types.ts.
#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
pub struct YearFirstPlay {
    pub track_id: i64,
    pub at: i64,
}

/// One month of the year: its plays and the album played most in it. Mirrors YearMonth in types.ts.
#[derive(Debug, Clone, Default, PartialEq, Eq, Serialize)]
pub struct YearMonth {
    pub plays: i64,
    pub album_id: Option<i64>,
}

/// The week (Monday to Sunday, local time) with the most plays. Mirrors YearWeek in types.ts.
#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
pub struct YearWeek {
    pub start: LocalDay,
    pub plays: i64,
}

/// The plays of the tracks whose resolved year falls in one decade (1990 for the 1990s). Mirrors
/// YearDecade in types.ts.
#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
pub struct YearDecade {
    pub decade: i32,
    pub plays: i64,
}

/// The album played most. `min_member_plays` is the fewest plays of any member once every member was
/// played, else 0. Mirrors YearTopAlbum in types.ts.
#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
pub struct YearTopAlbum {
    pub album_id: i64,
    pub plays: i64,
    pub members: i64,
    pub members_played: i64,
    pub min_member_plays: i64,
}

/// The track played most, and the local day it was played most. Mirrors YearRepeat in types.ts.
#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
pub struct YearRepeat {
    pub track_id: i64,
    pub album_id: Option<i64>,
    pub plays: i64,
    pub best_day: LocalDay,
    pub best_day_plays: i64,
}

/// The longest stretch of a listening session inside one 18:00-to-06:00 night (unix seconds), with the
/// plays that overlap it. `estimated` is set when one of them has no recorded start or heard time.
/// `session_start_at` and `session_end_at` bound the whole session; `clipped` is set when it runs past
/// the night on either side. Mirrors YearNight in types.ts.
#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
pub struct YearNight {
    pub start_at: i64,
    pub end_at: i64,
    pub tracks: i64,
    pub album_id: Option<i64>,
    pub estimated: bool,
    pub session_start_at: i64,
    pub session_end_at: i64,
    pub clipped: bool,
}

/// The year's marathon: its longest listening session at any hour, when it lasts long enough (unix
/// seconds), with its plays and the album played most in it. `estimated` is set when a play in it has no
/// recorded start or heard time. Mirrors YearSession in types.ts.
#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
pub struct YearSession {
    pub start_at: i64,
    pub end_at: i64,
    pub tracks: i64,
    pub album_id: Option<i64>,
    pub estimated: bool,
}

/// The first album filed in the year, and how many were filed the same local day. Mirrors
/// YearFirstAdded in types.ts.
#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
pub struct YearFirstAdded {
    pub album_id: i64,
    pub created_at: i64,
    pub same_day: i64,
}

/// The album back after the longest silence: its last play before the gap, the play that ended it, the
/// plays from that one on, and its plays in that month. Mirrors YearRediscovered in types.ts.
#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
pub struct YearRediscovered {
    pub album_id: i64,
    pub last_before: i64,
    pub back_at: i64,
    pub plays_after: i64,
    pub month_plays: i64,
}

/// One visualizer kind's plays and heard seconds. Mirrors YearVisualizer in types.ts.
#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
pub struct YearVisualizer {
    pub kind: String,
    pub plays: i64,
    pub secs: i64,
}

/// The plays the karaoke view showed for at least half of, their distinct tracks and karaoke seconds.
/// Mirrors YearKaraoke in types.ts.
#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
pub struct YearKaraoke {
    pub plays: i64,
    pub tracks: i64,
    pub secs: i64,
}

/// One album's plays in the year and its busiest month (1 to 12). Mirrors YearAlbumPlays in types.ts.
#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
pub struct YearAlbumPlays {
    pub album_id: i64,
    pub plays: i64,
    pub peak_month: u32,
    pub peak_month_plays: i64,
}

/// One track's plays in the year. Mirrors YearTrackPlays in types.ts.
#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
pub struct YearTrackPlays {
    pub track_id: i64,
    pub plays: i64,
}

/// Every figure of one year in review. Plays count by when they counted (`played_at`), in local time.
/// `listened_secs` is exact only when `listened_exact`; older plays fall back to their track's length.
/// `hours` buckets by the hour a listen began when recorded. `hearts` and `stars` (index 0 is one star)
/// cover the whole year whatever the resets; `stars` counts tracks last rated in the year. Lists come
/// most first. Mirrors YearReview in types.ts.
#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
pub struct YearReview {
    pub year: i32,
    pub plays: i64,
    pub since: YearSince,
    pub log_start: Option<i64>,
    pub resets: Vec<i64>,
    pub first_play: Option<YearFirstPlay>,
    pub listened_secs: i64,
    pub listened_exact: bool,
    pub months: Vec<YearMonth>,
    pub busiest_week: Option<YearWeek>,
    pub hours: Vec<i64>,
    pub peak_hour: Option<u32>,
    pub quiet_hour: Option<u32>,
    pub decades: Vec<YearDecade>,
    pub untagged_plays: i64,
    pub top_album: Option<YearTopAlbum>,
    pub on_repeat: Option<YearRepeat>,
    pub longest_night: Option<YearNight>,
    pub marathon: Option<YearSession>,
    pub hearts: i64,
    pub stars: Vec<i64>,
    pub first_added: Option<YearFirstAdded>,
    pub albums_added: i64,
    pub rediscovered: Option<YearRediscovered>,
    pub albums_total: i64,
    pub albums_played: i64,
    pub visualizers: Vec<YearVisualizer>,
    pub karaoke: Option<YearKaraoke>,
    pub albums: Vec<YearAlbumPlays>,
    pub top_tracks: Vec<YearTrackPlays>,
}

/// One year with plays (or the current year) and its play count. Mirrors YearSummary in types.ts.
#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
pub struct YearSummary {
    pub year: i32,
    pub plays: i64,
}

/// One album's latest play. Mirrors AlbumLastPlayed in types.ts.
#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
pub struct AlbumLastPlayed {
    pub album_id: i64,
    pub last_played_at: i64,
}

/// Every played album's latest play, with the oldest play in the log and the last whole-log reset, the
/// floors under how long a record can have gone unplayed. Mirrors AlbumRecency in types.ts.
#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
pub struct AlbumRecency {
    pub albums: Vec<AlbumLastPlayed>,
    pub log_start: Option<i64>,
    pub last_reset: Option<i64>,
}

/// What the back of an album sleeve says of its history. `plays` counts album listens, the days on
/// which at least half of the album's distinct tracks were played. Mirrors AlbumHistory in types.ts.
#[derive(Debug, Clone, Default, PartialEq, Eq, Serialize)]
pub struct AlbumHistory {
    pub added_at: Option<i64>,
    pub first_played_at: Option<i64>,
    pub last_played_at: Option<i64>,
    pub plays: i64,
}

/// The user's note on an album, trimmed, 1 to 500 characters. Mirrors AlbumNote in types.ts.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct AlbumNote {
    pub album_id: i64,
    pub body: String,
    pub updated_at: i64,
}

/// The composers and labels the files of an album carry, and how many files could not be read.
/// Mirrors AlbumCredits in types.ts.
#[derive(Debug, Clone, Default, PartialEq, Eq, Serialize)]
pub struct AlbumCredits {
    pub composers: Vec<String>,
    pub labels: Vec<String>,
    pub unread: u32,
}

/// One play of the On this day album. Mirrors OnThisDayPlay in types.ts.
#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
pub struct OnThisDayPlay {
    pub track_id: i64,
    pub played_at: i64,
    pub started_at: Option<i64>,
}

/// The album played most in the day window, with its plays there, oldest first. Mirrors
/// OnThisDayPlayed in types.ts.
#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
pub struct OnThisDayPlayed {
    pub album_id: i64,
    pub plays: Vec<OnThisDayPlay>,
}

/// What the day window a year ago holds: the album played most, else the first album filed (with how
/// many were filed in the window), and the log floors for the empty line. Mirrors OnThisDay in types.ts.
#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
pub struct OnThisDay {
    pub played: Option<OnThisDayPlayed>,
    pub added: Option<YearFirstAdded>,
    pub log_start: Option<i64>,
    pub last_reset: Option<i64>,
}

/// One album's stored visualizer default. Mirrors AlbumVisualizer in types.ts.
#[derive(Debug, Clone, Serialize)]
pub struct AlbumVisualizer {
    pub album_id: i64,
    pub kind: String,
}

/// One track's `track_ratings` row. A track with no row reads as `stars` None and no heart. Mirrors
/// RatingRow in types.ts.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct RatingRow {
    pub track_id: i64,
    pub stars: Option<i64>,
    pub favourite: bool,
    pub favourite_at: Option<i64>,
    pub updated_at: i64,
}

/// The part of a rating row a write changes: the stars, or the heart with its stamp. Mirrors
/// RatingField in types.ts.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Hash, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum RatingField {
    Stars,
    Favourite,
}

/// One track a rating write touched: the field it wrote, and the row before (None when it had none)
/// and after. A track the write left as it was is still listed, with `prior` equal to `after`, or
/// `prior` None and an empty `after` when it has no row, so a real change is one whose `field` differs
/// between `prior` (None reading as empty) and `after`. Handing the priors back to
/// `restore_track_ratings` restores that field alone. Mirrors RatingPrior in types.ts.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct RatingPrior {
    pub track_id: i64,
    pub field: RatingField,
    pub prior: Option<RatingRow>,
    pub after: RatingRow,
}

/// Why a track cannot be rated. Mirrors Unratable in types.ts.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize)]
#[serde(rename_all = "snake_case")]
pub enum Unratable {
    /// Indexed, but its file is flagged gone.
    Missing,
    /// No library row: an opened file or a track since removed.
    NotInLibrary,
}

/// One track's rating as a single surface shows it: resolved whole stars (0 for unrated), whether they
/// come from the file, the heart, and why the track cannot be rated (None when it can). Mirrors
/// TrackRating in types.ts.
#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
pub struct TrackRating {
    pub track_id: i64,
    pub stars: u8,
    pub from_file: bool,
    pub favourite: bool,
    pub unratable: Option<Unratable>,
}

/// One track's stored visualizer default. Mirrors TrackVisualizer in types.ts.
#[derive(Debug, Clone, Serialize)]
pub struct TrackVisualizer {
    pub track_id: i64,
    pub kind: String,
}

/// Every stored visualizer default, the one boot read the frontend resolves a playing track against.
/// Mirrors VisualizerDefaults in types.ts.
#[derive(Debug, Clone, Serialize)]
pub struct VisualizerDefaults {
    pub albums: Vec<AlbumVisualizer>,
    pub tracks: Vec<TrackVisualizer>,
}

/// The load-all organize payload: every album (each with its track count) and every membership
/// row. The frontend hydrates its organize state from this in one call.
#[derive(Debug, Clone, Serialize)]
pub struct OrganizationSnapshot {
    pub albums: Vec<AlbumRow>,
    pub membership: Vec<AlbumTrackRow>,
    pub genres: Vec<GenreRow>,
}

/// One playlist shaped for the frontend, with `track_count` the tracks it plays: its track slots plus
/// the members of its album entries. `name`
/// is nullable (NULL = unset, resolved to a display default in the UI like albums.title, never an
/// empty string); `description` is the same, its optional blurb. `cover_id` points into the shared
/// `covers` manifest or is None, the way `albums.cover_id` does. Mirrors PlaylistRow in types.ts.
#[derive(Debug, Clone, Serialize)]
pub struct PlaylistRow {
    pub id: i64,
    pub name: Option<String>,
    pub description: Option<String>,
    pub cover_id: Option<i64>,
    pub created_at: i64,
    pub updated_at: i64,
    pub track_count: i64,
}

/// One playlist slot shaped for the frontend: a `playlist_tracks` row joined to its track's source
/// cache and edit layer, carrying enough to render the row and identify the slot. `id` is the SLOT
/// id, not the track id, since a playlist may hold the same track more than once and each occurrence
/// is its own slot; `position` is the 1..N order. The source fields join in from the track's own row;
/// `title`/`artist` are the edit-layer overrides from `track_edits`, each None when the track has no
/// edit, and the frontend resolves `edit ?? raw` for display itself. Mirrors PlaylistTrackRow.
#[derive(Debug, Clone, Serialize)]
pub struct PlaylistTrackRow {
    pub id: i64,
    pub playlist_id: i64,
    pub track_id: i64,
    pub position: i64,
    pub source_path: String,
    pub display_path: Option<String>,
    pub filename: String,
    pub duration_secs: Option<f64>,
    pub raw_title: Option<String>,
    pub raw_artist: Option<String>,
    pub title: Option<String>,
    pub artist: Option<String>,
    pub missing_at: Option<i64>,
}

/// One album entry of a playlist: a slot that plays the album's live member list in album order. `id`
/// is the slot id, shared with track slots, and `position` orders it among them, ties broken by slot
/// id. `keep_order` keeps the album's tracks together in the queue. Sent to the frontend inside
/// PlaylistSnapshot.
#[derive(Debug, Clone, Serialize)]
pub struct PlaylistAlbumEntryRow {
    pub id: i64,
    pub playlist_id: i64,
    pub album_id: i64,
    pub position: i64,
    pub keep_order: bool,
}

/// The load-all playlist payload: every playlist (each with its track count), every track slot and
/// every album entry across them, each list in playlist, position, slot id order. The frontend
/// hydrates its playlist state from this in one call, the way OrganizationSnapshot feeds the organize
/// view.
#[derive(Debug, Clone, Serialize)]
pub struct PlaylistSnapshot {
    pub playlists: Vec<PlaylistRow>,
    pub tracks: Vec<PlaylistTrackRow>,
    pub album_entries: Vec<PlaylistAlbumEntryRow>,
}

/// One pinned Home box. `mode` is the app mode it was made in ('player', 'organizer' or 'both'), so the
/// layout of that mode can always place it. Ids are never reused. Mirrors PinRow in types.ts.
#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
pub struct PinRow {
    pub id: i64,
    pub label: String,
    pub mode: String,
    pub created_at: i64,
    pub updated_at: i64,
}

/// One item of a pinned box: exactly one of `track_id` and `album_id` is set. Items are read ordered by
/// (position, id); positions can have gaps after a track or album delete cascades an item away. A
/// removal hands these rows back whole, so its undo puts them back as they were. Mirrors PinItemRow in
/// types.ts.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct PinItemRow {
    pub id: i64,
    pub pin_id: i64,
    pub track_id: Option<i64>,
    pub album_id: Option<i64>,
    pub position: i64,
}

/// What copying a playlist into a pinned box did: the new item ids, which an undo removes, and how
/// many of the playlist's entries were already in the box or no longer exist. Mirrors PinCopyResult in
/// types.ts.
#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
pub struct PinCopyResult {
    pub added: Vec<i64>,
    pub skipped: i64,
}

/// The result of writing an in-place playlist `.m3u8`: `written` is how many slots the file lists,
/// `skipped_missing` how many were left out because their source is gone. Mirrors PlaylistM3uSummary
/// in types.ts. The self-contained folder export reuses ExportSummary instead.
#[derive(Debug, Clone, Serialize)]
pub struct PlaylistM3uSummary {
    pub written: i64,
    pub skipped_missing: i64,
}

/// The export config: where to write and the album layout template. `folder_pattern` is the
/// slash-separated folder tree (empty = flat, no album subfolders); `file_pattern` is the filename,
/// both in the token language. A caller sending only `destination` leaves both empty and the backend
/// falls back to the shipped default layout. Singles ignore the template.
#[derive(Debug, Clone, Deserialize)]
pub struct ExportConfig {
    pub destination: String,
    #[serde(default)]
    pub folder_pattern: String,
    #[serde(default)]
    pub file_pattern: String,
    // The three top-level sections to include, each its own bucket. An export with none selected is
    // rejected. Albums and singles default on; playlists opt in, since they duplicate album/single
    // tracks they also belong to. A caller that omits them keeps that default.
    #[serde(default = "default_true")]
    pub include_albums: bool,
    #[serde(default = "default_true")]
    pub include_singles: bool,
    #[serde(default)]
    pub include_playlists: bool,
    // The shape each included playlist takes: "file" for a portable .m3u8 that references the copies
    // already in Albums/Singles (bagging only orphans), anything else (the default) for the flat mimic
    // album named after the playlist.
    #[serde(default)]
    pub playlist_shape: String,
    // A scoped export's explicit album/single id set: Some narrows the plan to exactly these containers
    // (re-bucketed, no playlists, ignoring the toggles above); None exports every album/single per the
    // toggles, the current behavior. An id not present is skipped.
    #[serde(default)]
    pub album_ids: Option<Vec<i64>>,
    // The MTP/device target. Some means this export goes straight onto a connected phone: the
    // library is staged to a temp folder and transferred onto the device, and `destination` is ignored
    // (a device has no filesystem path). None is the ordinary folder export, byte-for-byte unchanged.
    #[serde(default)]
    pub device: Option<DeviceTarget>,
    // Device mode, ignored for a folder export. false (default) drops a fresh dated
    // `Plisto <stamp>/` snapshot on the device; true stages the buckets straight into the picked folder
    // so the transfer merges them into a living library (incremental update-in-place, overwriting the
    // files that changed). Overwrite is device-dependent over MTP - the accepted trade for in-place.
    #[serde(default)]
    pub device_in_place: bool,
    // Writes only the files the destination's export record shows as new or changed since they last
    // landed there. No default: every caller states it. A dated device snapshot refuses it, since each
    // snapshot is a fresh folder with nothing to compare against.
    pub changed_only: bool,
    // Copies each track's `.lrc` sidecar beside its exported audio, bytes unchanged. On unless a
    // caller turns it off; a caller that omits it keeps the sidecars.
    #[serde(default = "default_true")]
    pub lyrics: bool,
    // Drops an empty `.nomedia` beside each exported cover so Android's gallery skips it. On unless a
    // caller turns it off; the marker is never part of the export record.
    #[serde(default = "default_true")]
    pub nomedia: bool,
}

/// The serde default for the include-albums/singles flags: on, so a caller that sends only a
/// destination still exports both sections, under their `Albums/`/`Singles/` buckets.
fn default_true() -> bool {
    true
}

/// A picked MTP/device export target. A device folder has no filesystem path, so the durable
/// reference is the shell item's PIDL (`ITEMIDLIST`) hex-encoded, which round-trips via
/// `SHCreateItemFromIDList` where the parsing-name string does not. `device_name` and `display` are the
/// human breadcrumb from the shell (e.g. "Pixel 10 Pro", "Pixel 10 Pro > Internal shared storage > Music").
/// A within-session reference only; never persisted across app restarts.
#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct DeviceTarget {
    pub device_name: String,
    pub display: String,
    pub pidl: String,
}

/// The stage a running export is in. `preparing` while the plan is snapshotted and the
/// destination validated, `copying` while files are written (for a device export, while the library
/// is staged to a temp folder), `transferring` while a staged export is pushed onto a connected
/// device over MTP, and `done` on the single terminal emit. A folder export never reaches
/// `transferring`; a device export passes through it between the staging copy and the terminal emit.
#[derive(Debug, Clone, Copy, Serialize)]
#[serde(rename_all = "lowercase")]
pub enum ExportPhase {
    Preparing,
    Copying,
    Transferring,
    Done,
}

/// A progress tick sent over the invocation's channel. `exported` is monotonic and never exceeds
/// `total`; `errors` counts tracks that failed to write. `done` marks the guaranteed final tick.
#[derive(Debug, Clone, Serialize)]
pub struct ExportProgress {
    pub phase: ExportPhase,
    pub exported: u32,
    pub total: u32,
    pub errors: u32,
    pub done: bool,
}

/// The fate of one track in an export. `exported` landed (even when its art could not be
/// embedded); `skipped` was never attempted (a missing source); `failed` was attempted and could
/// not be written.
#[derive(Debug, Clone, Copy, Serialize)]
#[serde(rename_all = "lowercase")]
pub enum ExportItemStatus {
    Exported,
    Skipped,
    Failed,
}

/// One row of the export report: which track, in which container folder, and how it landed.
/// `note` carries the plain-language reason for a skip or failure, or a caveat on an exported
/// track (art could not be embedded, or no art was available).
#[derive(Debug, Clone, Serialize)]
pub struct ExportItem {
    pub track_id: i64,
    pub container: String,
    pub status: ExportItemStatus,
    pub note: Option<String>,
}

/// The result of a finished (or cancelled) export. `total` counts every member track the run worked
/// on; `exported`/`skipped`/`errors` partition it. `unchanged` sits outside `total`: the tracks a
/// changed-only run left alone because the destination already holds them as they are.
/// `containers_written` is how many folders were created. `items` is the per-track detail the done
/// screen reads.
#[derive(Debug, Clone, Serialize)]
pub struct ExportSummary {
    pub total: u32,
    pub exported: u32,
    pub skipped: u32,
    pub errors: u32,
    pub unchanged: u32,
    pub cancelled: bool,
    pub containers_written: u32,
    pub items: Vec<ExportItem>,
}

/// What a changed-only export would write to a destination, read against its export record.
/// `has_record` says whether the destination carries any record; `last_exported_at` is when it last
/// received a file. `files` counts the files to write out of the `total_files` the export covers, and
/// `albums`/`singles`/`playlists` count the containers holding at least one of them. Mirrors
/// ExportChangeSet in types.ts.
#[derive(Debug, Clone, Serialize)]
pub struct ExportChangeSet {
    pub has_record: bool,
    pub last_exported_at: Option<i64>,
    pub albums: u32,
    pub singles: u32,
    pub playlists: u32,
    pub files: u32,
    pub total_files: u32,
}

/// The shared, app-global snapshot of the current export, read by the tray popup when it opens
/// mid-run. `running` is true from the worker's first tick to its terminal event; `progress` is the
/// latest tick while running, None otherwise. It rides alongside the per-invocation progress channel,
/// which the export view keeps using unchanged. Mirrors ExportStatus in types.ts.
#[derive(Debug, Clone, Serialize)]
pub struct ExportStatus {
    pub running: bool,
    pub progress: Option<ExportProgress>,
}

/// The up-front verdict on a picked destination, so the UI can gate and warn before a run.
/// `inside_workspace` is the hard refusal (a dest overlapping any library root); `non_empty` is
/// the soft warn (a destination that already holds files); `writable` proves a probe write
/// succeeded. `ok` is true only when the destination is usable: writable and not inside any root.
#[derive(Debug, Clone, Serialize)]
pub struct DestinationCheck {
    pub ok: bool,
    pub inside_workspace: bool,
    pub non_empty: bool,
    pub writable: bool,
}

/// The fields recovered from one track's path by the filename extractor: the inverse of the export
/// tokens. Every field is None when its token was absent from the pattern, a numeric token whose
/// text will not parse, or the whole row is unmatched. Mirrors ExtractedFields in types.ts.
#[derive(Debug, Clone, Default, Serialize)]
pub struct ExtractedFields {
    pub title: Option<String>,
    pub artist: Option<String>,
    pub album: Option<String>,
    pub album_artist: Option<String>,
    pub year: Option<i64>,
    pub disc_no: Option<i64>,
    pub track_no: Option<i64>,
    pub genre: Option<String>,
}

/// One track's extraction preview: whether its path matched the pattern and the fields that came
/// out. An unmatched row carries `matched: false` and an all-None `fields`, so the frontend can grey
/// it in the same list. Mirrors ExtractRow in types.ts.
#[derive(Debug, Clone, Serialize)]
pub struct ExtractRow {
    pub track_id: i64,
    pub matched: bool,
    pub fields: ExtractedFields,
}

/// The tally of an extract-apply run. `applied` is how many tracks had at least one field written;
/// `unmatched` is how many did not match the pattern; `track_no_skipped_loose` counts matched loose
/// tracks whose extracted track number was skipped because a track number is album-scoped. Mirrors
/// ExtractResult in types.ts.
#[derive(Debug, Clone, Serialize)]
pub struct ExtractResult {
    pub applied: i64,
    pub unmatched: i64,
    pub track_no_skipped_loose: i64,
}

// ---- Splicer / cropper ----

/// One segment to cut out of a source file: a half-open frame range `[start_frame, end_frame)` and
/// the tags to write onto the cut. `track_no` numbers the segment; the naming pattern and the tag
/// writer both read it. Mirrors Segment in types.ts.
#[derive(Debug, Clone, Deserialize)]
pub struct Segment {
    pub start_frame: u64,
    pub end_frame: u64,
    pub title: Option<String>,
    pub artist: Option<String>,
    pub track_no: Option<i64>,
}

/// What a segment cut does when its target filename already exists: skip it, overwrite it, or write
/// beside it under a ` (n)` suffix. Serialized lowercase so the frontend sends `"skip"` etc.
#[derive(Debug, Clone, Copy, Deserialize)]
#[serde(rename_all = "lowercase")]
pub enum CollisionPolicy {
    Skip,
    Overwrite,
    Rename,
}

/// A splice job: the source file, the ordered segments to cut, the destination folder, the filename
/// naming pattern, and the collision policy. `keep_source_tags` picks the tagging: false (the splitter)
/// overlays each segment's per-track fields onto the inherited source tag; true (the cropper) keeps the
/// source tag verbatim, the trimmed file being the same track. Mirrors SpliceJob in types.ts.
#[derive(Debug, Clone, Deserialize)]
pub struct SpliceJob {
    pub source_path: String,
    pub segments: Vec<Segment>,
    pub destination: String,
    pub naming_pattern: String,
    pub collision: CollisionPolicy,
    pub keep_source_tags: bool,
}

/// The full analysis of a source file: the waveform peaks, the silence spans, and the stream shape.
/// `total_frames` and `duration_secs` size the timeline. Mirrors WaveformAnalysis in types.ts.
#[derive(Debug, Clone, Serialize)]
pub struct WaveformAnalysis {
    pub peaks: Vec<Peak>,
    pub silence: Vec<SilenceSpan>,
    pub sample_rate: u32,
    pub channels: u16,
    pub total_frames: u64,
    pub duration_secs: f64,
}

/// The stage a running splice is in. `preparing` while the job is validated, `cutting` while segments
/// are written, `done` on the single terminal emit.
#[derive(Debug, Clone, Copy, Serialize)]
#[serde(rename_all = "lowercase")]
pub enum SplicePhase {
    Preparing,
    Cutting,
    Done,
}

/// A progress tick over the splice invocation's channel. `completed` is the count of segments
/// processed and never exceeds `total`; `errors` counts segments that failed. `done` marks the
/// guaranteed final tick.
#[derive(Debug, Clone, Serialize)]
pub struct SpliceProgress {
    pub phase: SplicePhase,
    pub completed: u32,
    pub total: u32,
    pub errors: u32,
    pub done: bool,
}

/// A progress tick over the analysis channel: how many frames are decoded of the total. `total_frames`
/// is zero when the container did not state a length.
#[derive(Debug, Clone, Serialize)]
pub struct AnalyzeProgress {
    pub done_frames: u64,
    pub total_frames: u64,
}

/// The fate of one segment in a splice. `written` landed; `skipped` was not written (a collision
/// under the skip policy); `failed` could not be cut or renamed into place.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize)]
#[serde(rename_all = "lowercase")]
pub enum SpliceItemStatus {
    Written,
    Skipped,
    Failed,
}

/// One row of the splice report: which segment, where it landed, and how. `output_path` carries the
/// final file's path for a written segment (for the done screen), None otherwise; `note` is the
/// plain-language reason for a skip, failure, or caveat. Mirrors SpliceItem in types.ts.
#[derive(Debug, Clone, Serialize)]
pub struct SpliceItem {
    pub index: u32,
    pub output_path: Option<String>,
    pub status: SpliceItemStatus,
    pub note: Option<String>,
}

/// The result of a finished (or cancelled) splice. `total` counts every segment; `written`/`errors`
/// partition the ones attempted. `items` is the per-segment detail the done screen reads. Mirrors
/// SpliceReport in types.ts.
#[derive(Debug, Clone, Serialize)]
pub struct SpliceReport {
    pub total: u32,
    pub written: u32,
    pub errors: u32,
    pub cancelled: bool,
    pub items: Vec<SpliceItem>,
}

/// One parsed cue sheet track: its number, its title and performer when stated, and its start time in
/// seconds. Mirrors CueTrack in types.ts.
#[derive(Debug, Clone, Serialize)]
pub struct CueTrack {
    pub number: u32,
    pub title: Option<String>,
    pub performer: Option<String>,
    pub start_secs: f64,
}

/// A parsed cue sheet: the disc performer when stated, and the tracks in file order. Mirrors CueSheet
/// in types.ts.
#[derive(Debug, Clone, Serialize)]
pub struct CueSheet {
    pub performer: Option<String>,
    pub tracks: Vec<CueTrack>,
}

/// Every restore point, newest first, with how many point files the folder holds and their total
/// size. Mirrors RestorePointList in types.ts.
#[derive(Debug, Clone, Serialize)]
pub struct RestorePointList {
    pub points: Vec<RestorePointRow>,
    pub disk_points: u64,
    pub disk_bytes: u64,
}

/// One restore point. `file` is the name a restore asks for; `reason` is `version`, `daily`, `action`
/// or `restore`; `created_at` is unix ms. Mirrors RestorePointRow in types.ts.
#[derive(Debug, Clone, Serialize)]
pub struct RestorePointRow {
    pub file: String,
    pub reason: String,
    pub created_at: i64,
    pub bytes: u64,
    pub status: RestorePointStatus,
}

/// Whether a point can be restored. `detail` is the action key, the prior app version or the restored
/// file name. Tagged on `kind`. Mirrors RestorePointStatus in types.ts.
#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
#[serde(tag = "kind", rename_all = "snake_case")]
pub enum RestorePointStatus {
    Ready {
        app_version: String,
        detail: Option<String>,
        albums: i64,
        singles: i64,
        playlists: i64,
        filed_tracks: i64,
        edited_tracks: i64,
        genre_tracks: i64,
    },
    Newer {
        format: i64,
    },
    Unreadable {
        error: String,
    },
}

/// What restoring a point brings back and what it loses. `albums`, `singles`, `playlists` and
/// `filed_tracks` are restored; `unmatched_tracks` are the point's tracks no longer in the library;
/// `albums_not_recreated` had every member unmatched or merged away; `collapsed` counts memberships
/// lost where several of the point's tracks are now one track; `dropped_entries` are playlist entries
/// of albums not recreated; `cleared_tracks` are tracks the point holds nothing for, such as tracks
/// added since, whose edits, genres, cover, visualizer or rating go; `rated_tracks` are the tracks whose
/// rating comes back, None for a point taken before ratings, which leaves them as they are;
/// `pinned_boxes` come back, None for a point taken before them, which leaves them as they are;
/// `dissolved_pin_items` are pinned album items that become their album's tracks, for a point taken
/// before pinned boxes that does not hold their album; `dropped_pin_items` are pinned album items that
/// go with an album not recreated; `noted_albums` are the albums whose note comes back, None for a point
/// taken before notes, which keeps the live notes of the albums it brings back; `dropped_notes` are the
/// notes that go with an album not recreated, or for a point taken before notes, with an album it does
/// not bring back. Mirrors RestoreSummary in types.ts.
#[derive(Debug, Clone, Default, PartialEq, Eq, Serialize)]
pub struct RestoreSummary {
    pub albums: i64,
    pub singles: i64,
    pub playlists: i64,
    pub filed_tracks: i64,
    pub unmatched_tracks: i64,
    pub albums_not_recreated: i64,
    pub collapsed: i64,
    pub dropped_entries: i64,
    pub cleared_tracks: i64,
    pub rated_tracks: Option<i64>,
    pub pinned_boxes: Option<i64>,
    pub dissolved_pin_items: i64,
    pub dropped_pin_items: i64,
    pub noted_albums: Option<i64>,
    pub dropped_notes: i64,
    pub unmatched: Vec<UnmatchedGroup>,
}

/// What an unmatched group belongs to in the point. `other` holds tracks in no album and no playlist,
/// whose edits or genres are lost. Mirrors UnmatchedKind in types.ts.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize)]
#[serde(rename_all = "snake_case")]
pub enum UnmatchedKind {
    Album,
    Single,
    Playlist,
    Other,
}

/// The unmatched tracks of one album, single or playlist of the point, as real-case paths in the
/// container's order. `id` and `title` are the point's; both are None for `other`. Mirrors
/// UnmatchedGroup in types.ts.
#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
pub struct UnmatchedGroup {
    pub kind: UnmatchedKind,
    pub id: Option<i64>,
    pub title: Option<String>,
    pub paths: Vec<String>,
}

/// Why a restore was refused before anything changed. Tagged on `code`. Mirrors RestoreRefusal in
/// types.ts.
#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
#[serde(tag = "code", rename_all = "snake_case")]
pub enum RestoreRefusal {
    /// Written by a later app version.
    Newer { format: i64 },
    Unreadable { message: String },
    /// The file opens but its rows do not match its own record.
    Integrity { message: String },
    /// The point of the library as it is could not be saved.
    BeforePoint { message: String },
    /// A scan is running.
    Busy,
    /// A write to a music file is running.
    FileWrite,
}

/// A dry run of a restore. Tagged on `kind`. Mirrors RestorePreview in types.ts.
#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
#[serde(tag = "kind", rename_all = "snake_case")]
pub enum RestorePreview {
    Ready { summary: RestoreSummary },
    Refused { reason: RestoreRefusal },
}

/// The result of a restore. `before_point` names the point of the library as it was just before,
/// which restoring undoes this one; None when the library held nothing to save. Tagged on `kind`.
/// Mirrors RestoreOutcome in types.ts.
#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
#[serde(tag = "kind", rename_all = "snake_case")]
pub enum RestoreOutcome {
    Done {
        summary: RestoreSummary,
        before_point: Option<String>,
    },
    Refused {
        reason: RestoreRefusal,
    },
}

/// Where a track's lyrics came from: the `.lrc` beside the file or the file's own tags.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize)]
#[serde(rename_all = "snake_case")]
pub enum LyricsSourceKind {
    Sidecar,
    Tags,
}

/// One lyrics source of a track. `name` is the sidecar's file name (None for tags), `lyrics` what it
/// holds, `lang` the ISO 639-2 code a tag frame declares, `field` the tag field it was read from
/// (None for the sidecar, or a field the write walker cannot name). Mirrors LyricsSourceInfo in
/// types.ts.
#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
pub struct LyricsSourceInfo {
    pub kind: LyricsSourceKind,
    pub name: Option<String>,
    pub lyrics: LyricsKind,
    pub lang: Option<String>,
    pub field: Option<LyricsField>,
}

/// A lyrics tag field: its key as stored ("USLT", "SYLT", a Vorbis key, the iTunes lyrics atom),
/// the language and description of an ID3v2 frame, and its index among the fields of that key.
#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
pub struct LyricsField {
    pub key: String,
    pub lang: Option<String>,
    pub desc: Option<String>,
    pub occurrence: u32,
}

/// What `lyrics_for_track` returns: the chosen source's document (None when the track has no lyrics, its
/// folder is offline or it is not a library track), that source, the others in precedence order, whether
/// another audio file with the same stem shares the sidecar, whether the lyrics can be edited, and the
/// hash of the sidecar's bytes as read, which a save hands back as the file it expects to replace.
/// `tag_hash` is the same for the tag field a save writes: the shown source's when it comes from the
/// tags, else the file's first writable lyrics field, None when it has none.
/// `source_index` is the chosen source's place in the precedence order; `others` are the rest in that
/// order. `sidecar_doc` is the sidecar's own document when one exists but is not the chosen source (it
/// holds only tag lines, say), so an edit starts from it instead of replacing it. Mirrors LyricsView in
/// types.ts.
#[derive(Debug, Clone, Serialize)]
pub struct LyricsView {
    pub doc: Option<LyricsDoc>,
    pub source: Option<LyricsSourceInfo>,
    pub source_index: usize,
    pub others: Vec<LyricsSourceInfo>,
    pub shared_stem: bool,
    pub editable: bool,
    pub sidecar_doc: Option<LyricsDoc>,
    pub sidecar_hash: Option<String>,
    pub tag_hash: Option<String>,
}
