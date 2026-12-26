/*
 * The IPC contract, mirrored from the Rust structs in src-tauri. Keep these in
 * lockstep with the backend: a field added there is added here in the same pass.
 */

// -- Type Imports --
import type { PluginVisualizerDecl } from "./state/plugins/visualizerDecl";

/** Backend identity, returned by the `app_info` command. Mirrors AppInfo in lib.rs. */
export interface AppInfo {
  name: string;
  version: string;
}

/** One grid row: a scanned track. Mirrors TrackRow in dto.rs; nullable columns are null. */
export interface TrackRow {
  id: number;
  source_path: string;
  filename: string;
  ext: string;
  size_bytes: number;
  mtime: number;
  duration_secs: number | null;
  raw_title: string | null;
  raw_artist: string | null;
  raw_album: string | null;
  raw_album_artist: string | null;
  raw_track_no: number | null;
  raw_disc_no: number | null;
  raw_year: number | null;
  raw_genre: string | null;
  scanned_at: number;
  missing_at: number | null;
  display_path: string | null;
  title_edit: string | null;
  artist_edit: string | null;
  album_edit: string | null;
  album_artist_edit: string | null;
  year_edit: number | null;
  disc_edit: number | null;
  genre_ids: number[];
  /**
   * What lyrics the track has: its sidecar's kind when that holds any, else its tags', with word timing
   * shown as synced. Null while the tags are not yet examined. Always sent; optional in the type so test
   * rows may leave it out.
   */
  lyrics?: Exclude<LyricsKind, 'words'> | null;
  /**
   * The rating fields, always sent; optional in the type so test rows may leave them out. `raw_rating`
   * is the file's own whole stars, 0 when examined and unrated, null while not yet examined. `stars` is
   * the user's: null follows the file, 0 is a rating the user cleared. `favourite` is false with no row.
   */
  raw_rating?: number | null;
  stars?: number | null;
  favourite?: boolean;
  favourite_at?: number | null;
  /** The scan time (unix seconds) the track was first indexed; null for a track indexed before it was kept. */
  added_at?: number | null;
}

/** The stage a running scan is in. Mirrors ScanPhase in dto.rs. */
export type ScanPhase = 'enumerating' | 'reading' | 'done';

/** A progress tick over the scan channel. `scanned` is monotonic. Mirrors ScanProgress. */
export interface ScanProgress {
  phase: ScanPhase;
  scanned: number;
  total: number;
  errors: number;
  done: boolean;
}

/** The counts from a finished or cancelled scan. Mirrors ScanSummary in dto.rs. */
export interface ScanSummary {
  total: number;
  seen: number;
  inserted: number;
  updated: number;
  skipped: number;
  removed: number;
  missing: number;
  returned: number;
  errors: number;
  /** Unreadable files on record after the pass, whenever each one first failed. */
  issues: number;
  cancelled: boolean;
  /** Roots that could not be read this pass; their tracks were left untouched. */
  offline_roots: number[];
  /** Files still being written, left unindexed until a later pass. */
  deferred: number;
}

/** How a root is kept current. Mirrors RootWatchMode in dto.rs. */
export type RootWatchMode = 'watching' | 'polling' | 'offline';

/** One root's watch mode, the `library:roots-state` payload item. Mirrors RootWatchState. */
export interface RootWatchState {
  id: number;
  mode: RootWatchMode;
}

/** The library-sync snapshot from `get_library_sync_status`. Mirrors LibrarySyncStatus. */
export interface LibrarySyncStatus {
  enabled: boolean;
  running: boolean;
  scanned: number;
  total: number;
  roots: RootWatchState[];
}

/** The `library:sync` tick: a background session's running totals. Mirrors LibrarySyncTick. */
export interface LibrarySyncTick {
  running: boolean;
  scanned: number;
  total: number;
  deferred: number;
}

/**
 * How the present tracks stand for loudness levelling, from `loudness_coverage` and the `loudness:progress`
 * event. The four buckets sum to `total`. Mirrors LoudnessCoverage in dto.rs.
 */
export interface LoudnessCoverage {
  total: number;
  tagged: number;
  measured: number;
  unmeasurable: number;
  pending: number;
}

/** The `library:delta` payload: changed row ids, or a reload when too many changed. Mirrors LibraryDelta. */
export type LibraryDelta = { ids: number[] } | { reload: true };

/** The `library:summary` payload: one background session's totals. Mirrors LibrarySyncSummary. */
export interface LibrarySyncSummary {
  inserted: number;
  updated: number;
  missing: number;
  returned: number;
  deferred: number;
  errors: number;
  /** Unreadable files on record after the session. */
  issues: number;
  /** Issues that appeared or changed reason during the session. */
  new_issues: number;
  offline_roots: number[];
}

/** What a scan could not read: a file's tags, a file's stat, or a whole folder. Mirrors ScanIssueKind. */
export type ScanIssueKind = 'tags' | 'stat' | 'folder';

/** Why a read failed, a closed set the UI words. Mirrors ScanIssueReason in scan/issues.rs. */
export type ScanIssueReason =
  | 'access_denied'
  | 'in_use'
  | 'path_too_long'
  | 'corrupt_or_unsupported'
  | 'disk_error'
  | 'other';

/** One recorded read failure. `track_id` is set for kind 'tags' only. Mirrors ScanIssue in dto.rs. */
export interface ScanIssue {
  id: number;
  path: string;
  root_id: number;
  track_id: number | null;
  kind: ScanIssueKind;
  reason: ScanIssueReason;
  /** The raw error text, sanitized and capped. */
  detail: string;
  first_seen: number;
  last_seen: number;
}

/**
 * One page of the issue list. `total` follows the reason filter; `by_reason` counts the whole table and
 * omits reasons with no rows. Mirrors ScanIssuePage in dto.rs.
 */
export interface ScanIssuePage {
  total: number;
  rows: ScanIssue[];
  by_reason: Partial<Record<ScanIssueReason, number>>;
}

/**
 * A tick of a running retry: `total` rows were selected, `done` of them are finished. Mirrors
 * ScanIssueRetryProgress in dto.rs.
 */
export interface ScanIssueRetryProgress {
  done: number;
  total: number;
}

/** The outcome of a retry. Mirrors ScanIssueRetryResult in dto.rs. */
export interface ScanIssueRetryResult {
  retried: number;
  cleared: number;
  remaining: number;
}

/** One library root: its folder path, indexed track count and gone-track count. Mirrors Root in dto.rs. */
export interface Root {
  id: number;
  path: string;
  track_count: number;
  missing_count: number;
}

/** The blast radius of removing a root, for the counted confirm. Mirrors RootRemovalImpact. */
export interface RootRemovalImpact {
  tracks: number;
  albums_losing_members: number;
  albums_emptied: number;
  playlist_entries: number;
  plays: number;
}

/** Why a relocate was refused before anything changed. Mirrors RelocateRefusal in dto.rs. */
export type RelocateRefusal =
  | { code: 'same' }
  | { code: 'overlap'; other: string }
  | { code: 'unreadable' }
  | { code: 'no_match'; sampled: number; matched: number }
  | { code: 'nearby'; folder: string }
  | { code: 'inconclusive' }
  | { code: 'failed'; message: string };

/**
 * What picking a new folder for a root would do. A move is verified by a stat sample (`partial` is the
 * backend's verdict); a merge is exact, folding an already-indexed root into this one. Mirrors RelocatePreview.
 */
export type RelocatePreview =
  | { kind: 'move'; total: number; sampled: number; matched: number; partial: boolean }
  | {
      kind: 'merge';
      other_id: number;
      other_tracks: number;
      total: number;
      matched: number;
      albums_replaced: number;
      partial: boolean;
    }
  | { kind: 'refused'; reason: RelocateRefusal };

/** Why locating a folder was refused or failed before anything changed. Mirrors LocateFolderRefusal in dto.rs. */
export type LocateFolderRefusal =
  | { code: 'nothing_gone' }
  | { code: 'same' }
  | { code: 'overlap' }
  | { code: 'outside_roots' }
  | { code: 'no_match' }
  | { code: 'root_level' }
  | { code: 'unreadable' }
  | { code: 'inconclusive' }
  | { code: 'cancelled' }
  | { code: 'failed'; message: string };

/** What locating a folder would do: re-point `relinked`, fold the rows a scan added into `merged`, leave `stays`. Mirrors LocateFolderPreview. */
export type LocateFolderPreview =
  | {
      kind: 'ready';
      target_root_id: number;
      total: number;
      relinked: number;
      merged: number;
      stays: number;
      /** Of `total`, the gone tracks in a subfolder of the folder rather than directly in it. */
      nested: number;
      albums_replaced: number;
      partial: boolean;
    }
  | { kind: 'refused'; reason: LocateFolderRefusal };

/** The result of a folder locate: what was written, or a refusal with nothing changed. Mirrors LocateFolderOutcome. */
export type LocateFolderOutcome =
  | { kind: 'done'; relinked: number; merged: number; stays: number; albums_replaced: number }
  | { kind: 'refused'; reason: LocateFolderRefusal };

/** An offline or all-missing root whose files look to be under a freshly picked folder. Mirrors RelinkCandidate. */
export interface RelinkCandidate {
  root_id: number;
  path: string;
  total: number;
  sampled: number;
  matched: number;
  partial: boolean;
}

/** The result of a relocate: done with the rescan summary, or refused with nothing changed. Mirrors RelocateOutcome. */
export type RelocateOutcome =
  | { kind: 'done'; summary: ScanSummary; merged: boolean; albums_replaced: number }
  | { kind: 'refused'; reason: RelocateRefusal };

/**
 * One vocabulary genre: its display name and how many tracks carry it. Genre is per-track and
 * multi-valued behind this managed vocabulary. Mirrors GenreRow in dto.rs.
 */
export interface GenreRow {
  id: number;
  name: string;
  track_count: number;
}

/** One group of a genre merge: the genre kept and the genres folded into it. Mirrors GenreMergeGroup. */
export interface GenreMergeGroup {
  target_id: number;
  source_ids: number[];
}

/** A bulk genre change. Mirrors GenreChange in dto.rs. */
export type GenreChange =
  | { kind: "merge"; groups: GenreMergeGroup[] }
  | { kind: "remove"; genre_ids: number[] };

/**
 * What a genre change would touch: distinct tracks carrying a genre that goes away, how many genres go
 * away, and whether a restore point is saved first. Mirrors GenreChangeImpact.
 */
export interface GenreChangeImpact {
  tracks: number;
  genres: number;
  takes_point: boolean;
}

/** The result of a genre change. Mirrors GenreChangeOutcome. */
export interface GenreChangeOutcome {
  tracks: number;
  genres: number;
  point_saved: boolean;
  /** The changed tracks. */
  track_ids: number[];
  /** The kept genre of each merge group; empty for a removal. */
  landed_ids: number[];
}

/**
 * Why a genre change was refused with nothing changed, as the whole rejection string: `stale` names a
 * genre that no longer exists, `overlap` names one genre twice, and `noPoint` is a large change whose
 * restore point could not be saved. Any other string is a failure.
 */
export type GenreChangeRefusal = "stale" | "overlap" | "noPoint";

/** The tally of a gone-track purge: rows dropped and albums the sweep emptied. Mirrors PurgeSummary. */
export interface PurgeSummary {
  removed: number;
  albums_emptied: number;
}

/** Sort direction for `list_tracks`. Mirrors SortDir in dto.rs. */
export type SortDir = 'asc' | 'desc';

/** A sort request for `list_tracks`. Mirrors SortSpec in dto.rs. */
export interface SortSpec {
  column: string;
  dir: SortDir;
}

/** The `list_tracks` payload: the window of rows plus the full filtered count. */
export interface ListTracksResponse {
  rows: TrackRow[];
  total: number;
}

/** The thumbnail size a cover command is asked for. Mirrors CoverSize in dto.rs. */
export type CoverSize = 'thumb' | 'grid' | 'detail';

/**
 * Where a cover's art came from, for the provenance line. `library` is a Plisto cover the user set,
 * `automatic` one worn by an item that has no art. Mirrors CoverSource in dto.rs.
 */
export type CoverSource = 'embedded' | 'adjacent' | 'imported' | 'library' | 'automatic';

/**
 * The single resolved cover for a track. `path` is a cache file wrapped with convertFileSrc.
 * `library_id` names the Plisto cover for a library or automatic source.
 */
export interface CoverRef {
  path: string;
  width: number;
  height: number;
  source: CoverSource;
  library_id?: string;
}

/** What a cover binding applies to. Mirrors CoverTarget in dto.rs. */
export type CoverTarget =
  | { kind: 'album'; id: number }
  | { kind: 'playlist'; id: number }
  | { kind: 'tracks'; ids: number[] }
  | { kind: 'folder'; path: string };

/**
 * A target's cover binding as the picker reads it. `kept_art` is the user's own cover a library cover
 * replaced; `own_art` is true when clearing the binding still leaves art showing. For a set of tracks
 * the binding is the first track's. Mirrors CoverState in dto.rs.
 */
export interface CoverState {
  cover_id: number | null;
  source: CoverSource | null;
  library_id: string | null;
  kept_art_id: number | null;
  kept_art: CoverRef | null;
  own_art: boolean;
}

/** A rendered library cover stored in the manifest. Mirrors LibraryCoverImport in dto.rs. */
export interface LibraryCoverImport {
  cover_id: number;
  cover: CoverRef;
}

/**
 * One automatic cover render the front end is asked for: draw `library_id` from `seed` at `edge` px and
 * store it under `key`. `title` is null when the cover draws no title or the item has none (draw the
 * untitled word). Mirrors AutoCoverRequest in covers/auto.rs.
 */
export interface AutoCoverRequest {
  key: string;
  edge: number;
  library_id: string;
  version: number;
  seed: string;
  title: string | null;
}

/** The payload of the event a stored automatic cover render emits. Mirrors AutoCoverReady in auto_covers.rs. */
export interface AutoCoverReady {
  key: string;
  edge: number;
}

/** One coverless item and the Plisto cover it would wear. Mirrors CoverlessSample in dto.rs. */
export interface CoverlessSample {
  kind: 'album' | 'single' | 'track';
  id: number;
  library_id: string;
  version: number;
  seed: string;
  title: string | null;
}

/** The albums an export writes with only an automatic cover: their count and the first one's title. Mirrors AutoOnlyExport in dto.rs. */
export interface AutoOnlyExport {
  count: number;
  title: string | null;
}

/** The items with no art, counted by kind, with up to six samples. Mirrors CoverlessSummary in dto.rs. */
export interface CoverlessSummary {
  albums: number;
  singles: number;
  tracks: number;
  samples: CoverlessSample[];
}

/** One album's entry in a batched cover read. Mirrors AlbumCoverEntry in album_covers.rs. */
export interface AlbumCoverEntry {
  album_id: number;
  cover: CoverRef | null;
}

/** One track's entry in a batched cover read. Mirrors TrackCoverEntry in track_covers.rs. */
export interface TrackCoverEntry {
  track_id: number;
  cover: CoverRef | null;
}

/** One selectable art source for the cover picker. Mirrors CoverCandidate in dto.rs. */
export interface CoverCandidate {
  source: CoverSource;
  origin_path: string | null;
  path: string;
  width: number;
  height: number;
}

/**
 * One album's brief identity for a discovered folder that resolves to exactly one album: its id,
 * title (null = untitled), and whether it already carries a cover. Mirrors AlbumBrief in dto.rs.
 */
export interface AlbumBrief {
  id: number;
  title: string | null;
  has_cover: boolean;
}

/**
 * One folder of loose images found by the covers sweep: the real-case folder path and leaf name, the
 * image paths inside it, whether the folder still needs a cover, the album it resolves to (only when
 * exactly one), and its non-missing track count. Streamed one per folder. Mirrors ImageFolderGroup.
 */
export interface ImageFolderGroup {
  folder_path: string;
  folder_name: string;
  images: string[];
  needs_cover: boolean;
  album: AlbumBrief | null;
  track_count: number;
}

/** The bucket an album row belongs to: a plain album, or an album-of-one single. Mirrors the Rust `kind`. */
export type AlbumKind = 'album' | 'single';

/** One album with its track count. Mirrors AlbumRow in dto.rs; nullable metadata is null. */
export interface AlbumRow {
  id: number;
  title: string | null;
  album_artist: string | null;
  year: number | null;
  genre: string | null;
  cover_id: number | null;
  kind: AlbumKind;
  track_count: number;
  created_at: number;
  updated_at: number;
}

/**
 * One membership row for the album drawer: raw source cache and per-track override side by side,
 * so the UI resolves `override ?? raw` itself. Mirrors AlbumTrackRow in dto.rs.
 */
export interface AlbumTrackRow {
  album_id: number;
  track_id: number;
  source_path: string;
  filename: string;
  duration_secs: number | null;
  track_no: number | null;
  disc_no: number | null;
  raw_title: string | null;
  raw_artist: string | null;
  title_override: string | null;
  artist_override: string | null;
  has_embedded_cover: boolean | null;
  missing_at: number | null;
  keep_own_cover: boolean;
  genre_ids: number[];
}

/** The album-metadata patch: a full-set replace, a null clears a column. Mirrors AlbumFields. */
export interface AlbumFields {
  title: string | null;
  album_artist: string | null;
  year: number | null;
  genre: string | null;
}

/** The genres one track should hold after an album save; a negative id names a NewGenre. */
export interface TrackGenreList {
  track_id: number;
  genre_ids: number[];
}

/** A genre typed during an album save, not yet in the vocabulary. */
export interface NewGenre {
  key: number;
  name: string;
}

/** One track of an album save's undo receipt. */
export interface TrackGenreChange {
  track_id: number;
  before: number[];
  after: number[];
}

/** Where an albums-from-tags plan files its tracks: a new album or an existing one. Mirrors TagAlbumTarget. */
export type TagAlbumTarget =
  | { kind: 'new'; fields: AlbumFields }
  | { kind: 'existing'; album_id: number };

/** One group of an albums-from-tags batch: loose tracks in play order and their target. Mirrors TagAlbumPlan. */
export interface TagAlbumPlan {
  track_ids: number[];
  target: TagAlbumTarget;
}

/** One membership an albums-from-tags batch wrote. Mirrors TagAlbumMember in dto.rs. */
export interface TagAlbumMember {
  track_id: number;
  track_no: number;
}

/** A new album an albums-from-tags batch created: its whole row and members. Mirrors TagAlbumCreated. */
export interface TagAlbumCreated {
  id: number;
  title: string | null;
  album_artist: string | null;
  year: number | null;
  genre: string | null;
  cover_id: number | null;
  kind: AlbumKind;
  created_at: number;
  updated_at: number;
  members: TagAlbumMember[];
}

/** An existing album a batch appended to, with its updated_at on either side. Mirrors TagAlbumExtended. */
export interface TagAlbumExtended {
  album_id: number;
  members: TagAlbumMember[];
  prev_updated_at: number;
  updated_at: number;
}

/**
 * Everything one albums-from-tags batch wrote. Held opaque by the frontend and sent back as-is, so the
 * batch's undo and redo replay exactly these rows. Mirrors TagAlbumReceipt in dto.rs.
 */
export interface TagAlbumReceipt {
  created: TagAlbumCreated[];
  extended: TagAlbumExtended[];
}

/** Two tracks marked as not duplicates, lower id first. Mirrors DismissedPair in dto.rs. */
export interface DismissedPair {
  track_lo: number;
  track_hi: number;
}

/** Two albums marked as not twins, lower id first. Mirrors AlbumPair in dto.rs. */
export interface AlbumPair {
  album_lo: number;
  album_hi: number;
}

/** One album merge: the keeper and the twins folded into it. Mirrors AlbumMergeRequest in dto.rs. */
export interface AlbumMergeRequest {
  keeper_id: number;
  twin_ids: number[];
}

/** The keeper fields a merge can fill, with its stamp. Mirrors AlbumMergeFields in dto.rs. */
export interface AlbumMergeFields {
  title: string | null;
  album_artist: string | null;
  year: number | null;
  genre: string | null;
  cover_id: number | null;
  visualizer: string | null;
  updated_at: number;
}

/** A twin row a merge deleted, every column, so its undo re-inserts it under the same id. */
export interface AlbumMergeRemovedAlbum {
  id: number;
  title: string | null;
  album_artist: string | null;
  year: number | null;
  genre: string | null;
  cover_id: number | null;
  created_at: number;
  updated_at: number;
  kind: AlbumKind;
  visualizer: string | null;
}

/** A member a merge moved into the keeper, with where it stood before. */
export interface AlbumMergeMovedMember {
  track_id: number;
  from_album_id: number;
  track_no_before: number | null;
  track_no_after: number;
  keep_own_cover: boolean;
}

/** A playlist album entry a merge re-pointed from a twin to the keeper. */
export interface AlbumMergeMovedEntry {
  slot_id: number;
  playlist_id: number;
  from_album_id: number;
}

/** A pinned album item a merge re-pointed from a twin to the keeper. Mirrors AlbumMergeMovedPinItem. */
export interface AlbumMergeMovedPinItem {
  item_id: number;
  pin_id: number;
  from_album_id: number;
}

/** A not-twins pair a merge removed with its twin, restored by the undo. */
export interface AlbumMergeDismissal {
  album_lo: number;
  album_hi: number;
  dismissed_at: number;
}

/**
 * Everything one album merge wrote. Held opaque by the frontend and sent back as-is, so the undo replays
 * exactly these rows. Mirrors AlbumMergeReceipt in dto.rs.
 */
export interface AlbumMergeReceipt {
  keeper_id: number;
  keeper_before: AlbumMergeFields;
  keeper_after: AlbumMergeFields;
  removed_albums: AlbumMergeRemovedAlbum[];
  moved_members: AlbumMergeMovedMember[];
  moved_entries: AlbumMergeMovedEntry[];
  removed_dismissals: AlbumMergeDismissal[];
  moved_pin_items: AlbumMergeMovedPinItem[];
  /** The keeper's note before and after the merge; the undo puts the before back. */
  keeper_note_before: AlbumNote | null;
  keeper_note_after: AlbumNote | null;
  /** The twins' notes the merge removed with them. */
  removed_notes: AlbumNote[];
}

/** Why a requested merge was not written. Mirrors the snake_case reasons of AlbumMergeRefusal. */
export type AlbumMergeRefusalReason =
  | "keeper_gone"
  | "keeper_single"
  | "twin_single"
  | "twin_gone"
  | "keeper_in_twins"
  | "repeated_twin"
  | "no_twins";

/** A merge the backend refused, naming the album at fault. Mirrors AlbumMergeRefusal in dto.rs. */
export interface AlbumMergeRefusal {
  keeper_id: number;
  reason: AlbumMergeRefusalReason;
  album_id: number;
  album_title: string | null;
}

/** What a merge call did: a receipt per group written, and each group refused. */
export interface AlbumMergeOutcome {
  receipts: AlbumMergeReceipt[];
  refused: AlbumMergeRefusal[];
}

/** A disc and track number as the preview names them. */
export interface AlbumMergeDiscNumber {
  disc: number;
  no: number;
}

/** A moved member that takes a new number on its disc; `from` is null when it had none. */
export interface AlbumMergeRenumber {
  disc: number;
  from: number | null;
  to: number;
}

/** What a merge does to one keeper field: the value kept, the twin values dropped, or the one filled in. */
export interface AlbumMergeFieldOutcome {
  field: string;
  kept: string | null;
  dropped: string[];
  filled: string | null;
}

/** Where the merged album's cover comes from. */
export type AlbumMergeCoverKind = "keeper" | "keeperOverOther" | "filled" | "members";

/** The cover outcome; `from_album_id` names the twin a filled cover comes from. */
export interface AlbumMergeCover {
  kind: AlbumMergeCoverKind;
  from_album_id: number | null;
}

/** The slots a playlist holds on the twins that move to the keeper. */
export interface AlbumMergeEntryMove {
  playlist_id: number;
  slots: number;
}

/** What merging into one keeper would do, as the preview lists it. Mirrors AlbumMergePlanView in dto.rs. */
export interface AlbumMergePlanView {
  keeper_id: number;
  moved: number;
  total_tracks: number;
  kept_numbers: AlbumMergeDiscNumber[];
  renumbered: AlbumMergeRenumber[];
  shared_titles: number;
  fields: AlbumMergeFieldOutcome[];
  cover: AlbumMergeCover;
  entries: AlbumMergeEntryMove[];
  keeper_playlists: number[];
}

/** One candidate keeper's preview: its plan, or the refusal that stops it. */
export interface AlbumMergeKeeperPreview {
  plan?: AlbumMergePlanView | null;
  refusal?: AlbumMergeRefusal | null;
}

/** The previews of one request, one per album of the group taken as keeper. Mirrors AlbumMergePreview. */
export interface AlbumMergePreview {
  keeper_id: number;
  twin_ids: number[];
  by_keeper: AlbumMergeKeeperPreview[];
}

/** A remembered export destination the merge note is computed against. Mirrors MergeExportTarget. */
export interface MergeExportTarget {
  label: string;
  config: ExportConfig;
}

/** An album outside the merge whose export folder shifts because of it. */
export interface AlbumMergeShift {
  album_id: number;
  from_dir: string;
  to_dir: string;
}

/** What a merge would do at one destination. Mirrors the line of AlbumMergeExportNote in dto.rs. */
export interface AlbumMergeExportLine {
  destination: string;
  moved_exported: boolean;
  moved: number;
  leftover_dirs: string[];
  keeper_reexports: boolean;
  // Null exactly when keeper_reexports is false.
  keeper_reason: "cover" | "artistOrYear" | "title" | "folder" | "other" | null;
  shifted: AlbumMergeShift[];
}

/** The export consequences of one merge, one line per destination it applies to. */
export interface AlbumMergeExportNote {
  keeper_id: number;
  lines: AlbumMergeExportLine[];
}

/** A play row or pinned item a merge re-pointed, with the track it held before. Mirrors MergeMovedRow. */
export interface MergeMovedRow {
  id: number;
  track_id: number;
}

/** A playlist slot a merge re-pointed, with its playlist and the track it held before. Mirrors MergeMovedSlot. */
export interface MergeMovedSlot {
  id: number;
  playlist_id: number | null;
  track_id: number;
}

/** One album membership row a merge removed or added. Mirrors MergeMembership. */
export interface MergeMembership {
  album_id: number;
  track_id: number;
  track_no: number | null;
  keep_own_cover: boolean;
}

/** An album whose membership a merge changed, with its updated_at before the merge. Mirrors MergeAlbumStamp. */
export interface MergeAlbumStamp {
  album_id: number;
  prev_updated_at: number;
}

/**
 * Everything one duplicate merge wrote. Held opaque by the frontend and sent back as-is, so the undo
 * replays exactly these rows. `dismissed` holds only the pairs the merge inserted. Mirrors MergeReceipt
 * in dto.rs.
 */
export interface MergeReceipt {
  keeper_id: number;
  moved_slots: MergeMovedSlot[];
  moved_plays: MergeMovedRow[];
  removed_memberships: MergeMembership[];
  added_membership: MergeMembership | null;
  album_stamps: MergeAlbumStamp[];
  dismissed: DismissedPair[];
  inherited_visualizer: string | null;
  ratings: MergeRatings | null;
  moved_pin_items: MergeMovedRow[];
  moved_skips: MergeMovedRow[];
  moved_rating_events: MergeMovedRow[];
}

/**
 * The rating rows a merge changed: the keeper's row before (null when it had none) and after, and every
 * discard row it deleted. Mirrors MergeRatings in dto.rs.
 */
export interface MergeRatings {
  keeper_prior: RatingRow | null;
  keeper_after: RatingRow;
  discards: RatingRow[];
}

/** The per-track override patch: a full-set replace, a null clears a column. Mirrors TrackOverride. */
export interface TrackOverride {
  title_override: string | null;
  artist_override: string | null;
  track_no: number | null;
  disc_no: number | null;
}

/**
 * One track's spot in an atomic album layout: its disc and its per-disc position. A null disc_no
 * falls back to disc 1; a null track_no sorts the row last. Named apart from the store's own
 * Placement, a membership-at-rest snapshot. Mirrors TrackPlacement in dto.rs.
 */
export interface TrackPlacement {
  track_id: number;
  disc_no: number | null;
  track_no: number | null;
}

/**
 * The Files-view full-edit patch: every editable `track_edits` field, a full-set replace where a
 * null clears a column. The raw edit-layer value, not resolved against raw. Mirrors TrackEditFields.
 */
export interface TrackEditFields {
  title: string | null;
  artist: string | null;
  album: string | null;
  album_artist: string | null;
  year: number | null;
  disc_no: number | null;
}

/**
 * The bulk tag patch over a multi-track selection: one shared value per set-field. Each field is
 * tri-state - absent leaves the column untouched, an empty string clears it, a value sets it. Title
 * and disc are deliberately absent, being per-track. `year` rides as text so an empty string can
 * carry the clear signal; the backend parses it. Mirrors BulkSetFields in dto.rs.
 */
export interface BulkSetFields {
  artist?: string;
  album?: string;
  album_artist?: string;
  year?: string;
}

/** The tally of a bulk-edit run: how many selected tracks were written. Mirrors BulkEditResult. */
export interface BulkEditResult {
  edited: number;
}

/** The tally of a force-apply of album fields onto its members: how many were written. Mirrors AppliedResult. */
export interface AppliedResult {
  tracks: number;
}

/** One title write in a clean-titles apply: a track and its sanitized title. Mirrors TrackTitle in dto.rs. */
export interface TrackTitle {
  track_id: number;
  title: string;
}

/**
 * The Files-view editor's hydration read: a track's raw edit-layer overrides plus its ordered
 * genres. All value fields are null when the track has no edit row; `genre_ids` is empty when it
 * carries none. Raw edit values, resolved against raw by the UI itself. Mirrors TrackEdit in dto.rs.
 */
export interface TrackEdit {
  title: string | null;
  artist: string | null;
  album: string | null;
  album_artist: string | null;
  year: number | null;
  disc_no: number | null;
  genre_ids: number[];
}

/**
 * One track's resolved title and artist for a now-playing surface: the edit-layer value over the raw
 * scan value, each null when neither layer holds one. A satellite webview reads this by id to name
 * the current track without the main window's library store. Mirrors TrackDisplay in dto.rs.
 */
export interface TrackDisplay {
  title: string | null;
  artist: string | null;
}

/** The load-all organize payload. Mirrors OrganizationSnapshot in dto.rs. */
export interface OrganizationSnapshot {
  albums: AlbumRow[];
  membership: AlbumTrackRow[];
  genres: GenreRow[];
}

/**
 * The export config: the destination plus the album layout template. `folder_pattern` is the
 * slash-separated folder tree (empty = flat, no album subfolders); `file_pattern` is the filename,
 * both in the token language. Singles ignore the template. Mirrors ExportConfig in dto.rs.
 */
export interface ExportConfig {
  destination: string;
  folder_pattern: string;
  file_pattern: string;
  // The sections to include; absent, albums and singles export and playlists do not.
  include_albums?: boolean;
  include_singles?: boolean;
  include_playlists?: boolean;
  // 'file' for a portable .m3u8 per playlist, anything else for the flat mimic album.
  playlist_shape?: string;
  // Device mode: false drops a fresh dated snapshot folder, true merges into the picked device folder
  // in place (incremental update). Ignored for a folder export.
  device_in_place?: boolean;
  // Set only for a device export: the picked device target the staged library transfers onto. Absent,
  // the export writes straight into `destination`.
  device?: DeviceTarget;
  // A scoped export's explicit album/single id set: present narrows the plan to those containers,
  // absent exports every album/single (the general export).
  album_ids?: number[];
  // Writes only the files the destination's export record shows as new or changed. A dated device
  // snapshot refuses it.
  changed_only: boolean;
  // Copies each track's .lrc sidecar beside its exported audio; absent, the sidecars are copied.
  lyrics?: boolean;
  // Drops an empty .nomedia beside each exported cover; absent, the marker is written.
  nomedia?: boolean;
}

/** The stage a running export is in. Mirrors ExportPhase in dto.rs. */
export type ExportPhase = 'preparing' | 'copying' | 'transferring' | 'done';

/** A progress tick over the export channel. `exported` is monotonic. Mirrors ExportProgress. */
export interface ExportProgress {
  phase: ExportPhase;
  exported: number;
  total: number;
  errors: number;
  done: boolean;
}

/** How one track landed in an export. Mirrors ExportItemStatus in dto.rs. */
export type ExportItemStatus = 'exported' | 'skipped' | 'failed';

/** One report row: which track, in which container, how it landed, and why. Mirrors ExportItem. */
export interface ExportItem {
  track_id: number;
  container: string;
  status: ExportItemStatus;
  note: string | null;
}

/** The result of a finished or cancelled export. Mirrors ExportSummary in dto.rs. */
export interface ExportSummary {
  total: number;
  exported: number;
  skipped: number;
  errors: number;
  // Tracks a changed-only run left alone because the destination already holds them; outside `total`.
  unchanged: number;
  cancelled: boolean;
  containers_written: number;
  items: ExportItem[];
}

/**
 * What a changed-only export would write to a destination, read against its export record. `files`
 * counts the files to write out of `total_files`; `albums`/`singles`/`playlists` count the containers
 * holding at least one. Mirrors ExportChangeSet in dto.rs.
 */
export interface ExportChangeSet {
  has_record: boolean;
  last_exported_at: number | null;
  albums: number;
  singles: number;
  playlists: number;
  files: number;
  total_files: number;
}

/**
 * The app-global snapshot of the current export, read by the tray popup when it opens mid-run.
 * `running` spans the worker's first tick to its terminal event; `progress` is the latest tick while
 * running, null otherwise. Mirrors ExportStatus in dto.rs.
 */
export interface ExportStatus {
  running: boolean;
  progress: ExportProgress | null;
}

/** The up-front verdict on a picked destination. Mirrors DestinationCheck in dto.rs. */
export interface DestinationCheck {
  ok: boolean;
  inside_workspace: boolean;
  non_empty: boolean;
  writable: boolean;
}

/** A picked MTP/device export target. No filesystem path - the durable ref is the shell PIDL, hex-encoded. Mirrors DeviceTarget in dto.rs. */
export interface DeviceTarget {
  device_name: string;
  display: string;
  pidl: string;
}

/** A chosen export destination: a real folder path, or a connected device. */
export type ExportTarget =
  | { kind: 'folder'; path: string }
  | { kind: 'device'; target: DeviceTarget };

/**
 * The fields one filename parsed into, under the active pattern. Every field is optional: a token the
 * pattern never captured, or captured empty, is absent. Numbers stay numbers. Mirrors ExtractedFields.
 */
export interface ExtractedFields {
  title?: string;
  artist?: string;
  album?: string;
  album_artist?: string;
  year?: number;
  disc_no?: number;
  track_no?: number;
  genre?: string;
}

/**
 * One preview row: a track and what its filename parsed to. `matched` is false for a filename the
 * pattern did not fit or a track that is not indexed, and `fields` is then empty. Mirrors ExtractRow.
 */
export interface ExtractRow {
  track_id: number;
  matched: boolean;
  fields: ExtractedFields;
}

/**
 * One playlist with its live slot count. A null name reads as the untitled default; `description` is
 * its optional blurb, null when unset. `cover_id` points into the shared covers manifest or is null,
 * the way `albums.cover_id` does. Mirrors PlaylistRow in dto.rs.
 */
export interface PlaylistRow {
  id: number;
  name: string | null;
  description: string | null;
  cover_id: number | null;
  created_at: number;
  updated_at: number;
  track_count: number;
}

/**
 * One slot in a playlist: a track at a position. `id` is the SLOT identity, not the track - a playlist
 * may hold the same track more than once, so the slot id is what keys, removes, and reorders a row.
 * `title`/`artist` are the track_edits values; `raw_title`/`raw_artist` the scanned tags. Mirrors
 * PlaylistTrackRow in dto.rs.
 */
export interface PlaylistTrackRow {
  id: number;
  playlist_id: number;
  track_id: number;
  position: number;
  source_path: string;
  display_path: string | null;
  filename: string;
  duration_secs: number | null;
  raw_title: string | null;
  raw_artist: string | null;
  title: string | null;
  artist: string | null;
  missing_at: number | null;
}

/**
 * One album entry in a playlist: a live reference to an album, not a copy of its tracks. `id` is the slot
 * identity shared with the track slots, so both kinds order and reorder together. `keep_order` plays the
 * album's tracks as one block. Mirrors PlaylistAlbumEntryRow in dto.rs.
 */
export interface PlaylistAlbumEntryRow {
  id: number;
  playlist_id: number;
  album_id: number;
  position: number;
  keep_order: boolean;
}

/** The load-all playlists payload: every playlist, track slot and album entry across them. Mirrors PlaylistSnapshot. */
export interface PlaylistSnapshot {
  playlists: PlaylistRow[];
  tracks: PlaylistTrackRow[];
  album_entries: PlaylistAlbumEntryRow[];
}

/**
 * One pinned Home box. `mode` is the app mode it was made in, so that mode's layout can always place it.
 * Ids are never reused. Mirrors PinRow in dto.rs.
 */
export interface PinRow {
  id: number;
  label: string;
  mode: "player" | "organizer" | "both";
  created_at: number;
  updated_at: number;
}

/**
 * One item of a pinned box: exactly one of `track_id` and `album_id` is set. Items are read ordered by
 * (position, id); positions can have gaps after a track or album delete cascades an item away. A removal
 * returns these rows whole for its undo. Mirrors PinItemRow in dto.rs.
 */
export interface PinItemRow {
  id: number;
  pin_id: number;
  track_id: number | null;
  album_id: number | null;
  position: number;
}

/** A playlist copied into a pinned box: the new item ids and how many entries were skipped. Mirrors PinCopyResult. */
export interface PinCopyResult {
  added: number[];
  skipped: number;
}

/** A run of queue rows that play together, as `[start, length]` over the queue's ids. */
export type QueueBlock = [number, number];

/** The engine's queue as the windows read it: ids in play order and the blocks over them. Mirrors QueueMirror. */
export interface QueueState {
  ids: number[];
  blocks: QueueBlock[];
}

/**
 * The result of a playlist file export - the plain .m3u and the rich .m3u8. `written` counts the tracks
 * that made it into the file; `skipped_missing` the slots dropped because their source is gone. The folder
 * export reports the fuller ExportSummary instead. Mirrors PlaylistM3uSummary in dto.rs.
 */
export interface PlaylistM3uSummary {
  written: number;
  skipped_missing: number;
}

/**
 * The outcome of an apply: how many tracks took a write, how many filenames did not match, and how
 * many track numbers were dropped because their track is loose (no album position). Mirrors ExtractResult.
 */
export interface ExtractResult {
  applied: number;
  unmatched: number;
  track_no_skipped_loose: number;
}

/** The engine's repeat mode: no repeat, repeat the queue, or repeat the current track. Mirrors RepeatMode in audio/mod.rs. */
export type RepeatMode = 'off' | 'all' | 'one';

/** The number of spectrum bands the engine emits per frame. Mirrors BAND_COUNT in audio/engine.rs. */
export const BAND_COUNT = 24;

/** One spectrum frame: per-band levels in 0..1, already normalized by the engine. The `player:spectrum` payload. */
export type SpectrumBands = number[];

/** The number of bands in the fine spectrum frame, the `player:spectrum_fine` payload. Mirrors FINE_BAND_COUNT in audio/source.rs. */
export const FINE_BAND_COUNT = 128;

/**
 * The loudness of the playing audio, the `player:level` payload: `rms` and `peak` in 0..1 through the
 * spectrum's dB window, and `flux`, the positive band change since the previous frame, in 0..1.
 * `rmsDb` is the rms in dBFS, outside that window; a synthetic source may leave it out.
 * Mirrors LevelFrame in audio/mod.rs.
 */
export interface LevelFrame {
  rms: number;
  peak: number;
  flux: number;
  rmsDb?: number;
  /** The engine play head in seconds at the end of the analysed window. */
  at?: number;
}

/**
 * A user-facing player notice, the `player:error` payload: a file that would not play, a lost audio
 * output, or a pinned device gone so playback fell back to the system default. Mirrors PlayerNotice
 * in audio/mod.rs.
 */
export type PlayerNotice = 'file' | 'output' | 'device_fallback';

/**
 * The player's live snapshot: what is playing, where the playhead sits, and the queue cursor. The
 * throttled `player:status` event and `get_player_status` both carry it. `track_id` is null when the
 * engine is stopped. Mirrors PlayerStatus in audio/mod.rs.
 */
export interface PlayerStatus {
  playing: boolean;
  track_id: number | null;
  position_secs: number;
  duration_secs: number;
  volume: number;
  repeat: RepeatMode;
  queue_index: number;
  queue_len: number;
  shuffle: boolean;
  output_device: string | null;
  /** True while a plugin holds the output takeover: playback continues but Plisto's own output is muted. */
  output_taken_over: boolean;
  /** The seated plugin stream, or null. While set, `track_id` is the stream's ad-hoc id. */
  stream: StreamStatus | null;
  /** Bumps when an item starts cold or gaplessly or is loaded. Compared, never interpreted. */
  start_seq: number;
  /** Bumps on a user seek that took effect. Compared, never interpreted. */
  seek_seq: number;
  /** A Browse snippet sounds. A paused track it took the sink from stays `track_id`, paused. */
  snippet: boolean;
  /** Wind-down, or null while it is off or a stream is seated. */
  wind_down: WindDownStatus | null;
}

/**
 * Wind-down as the engine reports it. `rest_index` is the queue row playback stops after; `easing` starts
 * once that row passes `fade_from_secs`; `rested` holds from its end until the next start, with `track_id`
 * null and `queue_index` still on the rest row. Mirrors WindDownStatus in audio/mod.rs.
 */
export type WindDownStatus =
  | { state: "on"; rest_index: number }
  | { state: "easing"; rest_index: number; fade_from_secs: number }
  | { state: "rested" };

/** The engine's phase for a seated stream. `playing` is the only phase that counts as `PlayerStatus.playing`. */
export type StreamPhase = "connecting" | "buffering" | "playing" | "paused";

/** The queue slot a stream's end re-seats: the track and the position it was parked at. */
export interface ParkedSlot {
  track_id: number;
  secs: number;
}

/**
 * The engine's view of a seated stream. `parked` names the track the queue returns to (null when
 * nothing is parked) and `parked_cleared` is true from a Clear queue until the parked queue gains a
 * track; the resume writer reads both. Mirrors StreamStatus in audio/mod.rs.
 */
export interface StreamStatus {
  live: boolean;
  seekable: boolean;
  phase: StreamPhase;
  parked: ParkedSlot | null;
  parked_cleared: boolean;
}

/** The hub's phases for a stream item, the display truth for the main button and the phase words. */
export type StreamNowState = "connecting" | "buffering" | "playing" | "paused" | "reconnecting";

/**
 * What a seated stream shows: the plugin's own title, artist, album and now line, the plugin identity
 * and the transport flags. The `player:stream` event and `get_stream_now` carry it; null when no stream
 * is seated. Mirrors StreamNow in plugins/api/stream/mod.rs.
 */
export interface StreamNow {
  item: number;
  plugin_id: string;
  plugin_name: string;
  title: string;
  artist: string | null;
  album: string | null;
  /** The live line (a station's current song); live items only. */
  now: string | null;
  live: boolean;
  seekable: boolean;
  state: StreamNowState;
  skip: { next: boolean; prev: boolean };
  /** Bumps when the artwork changes; 0 means none yet. */
  art_rev: number;
  /** Bumps on any change. */
  rev: number;
}

/** Why a stream ended. Mirrors StreamEndReason in plugins/api/stream/mod.rs. */
export type StreamEndReason =
  | "user"
  | "replaced"
  | "stopped"
  | "finished"
  | "plugin_gone"
  | "producer_gone"
  | "network"
  | "denied"
  | "unsupported"
  | "no_audio"
  | "stalled";

/** The `player:stream_end` payload, sent once per end for the player's toast. */
export interface StreamEndNotice {
  plugin_id: string;
  plugin_name: string;
  reason: StreamEndReason;
  detail: string | null;
}

/** An event for the plugin that owns the seated stream. Mirrors StreamEvent in plugins/api/stream/mod.rs. */
export type PluginStreamEvent =
  | { item: number; kind: "state"; state: StreamNowState }
  | { item: number; kind: "skip"; direction: "next" | "prev" }
  | { item: number; kind: "room"; room: number }
  | { item: number; kind: "ended"; reason: StreamEndReason; detail: string | null };

/** The `plugins:stream` payload: the owner's plugin id and the event for its frame. */
export interface PluginStreamPayload {
  id: string;
  event: PluginStreamEvent;
}

/**
 * Where the current queue was launched from, captured on the frontend when play fires - the engine is
 * source-agnostic, so the store records the origin the "playing from" line reads. An album or playlist
 * carries its id and resolved label; the flat library views carry only their kind; a lone track played
 * on its own carries the track id and its title.
 */
export type PlaybackSource =
  | { kind: "album"; id: number; label: string }
  | { kind: "playlist"; id: number; label: string }
  | { kind: "files" }
  | { kind: "tracks" }
  | { kind: "singles" }
  | { kind: "unsorted" }
  | { kind: "history" }
  | { kind: "single"; id: number; label: string };

/** The kinds of place a play can start from, as the play log stores them. Mirrors FromKind in audio/mod.rs. */
export type PlayFromKind =
  | "album"
  | "single"
  | "playlist"
  | "favourites"
  | "pinned"
  | "history"
  | "home"
  | "browse"
  | "spin"
  | "finder"
  | "tracks"
  | "queue"
  | "resume";

/**
 * Where a queue came from, for the play log: the kind of place and, for an album, single, playlist or
 * pinned box, its id. Mirrors PlayFrom in audio/mod.rs.
 */
export interface PlayFrom {
  kind: PlayFromKind;
  id?: number;
}

/**
 * One track's play-log aggregate for the History surface: its most recent play (unix seconds), its
 * raw play count, and how many of those plays ran to the end. Mirrors HistoryRow in dto.rs. The
 * frontend hydrates the track row from its own store and reads the count and last-play stamp off this.
 */
export interface HistoryRow {
  track_id: number;
  last_played_at: number;
  play_count: number;
  completed_count: number;
}

/** The play-log stat the History grid's trailing column reads for one track: its last-play stamp
 *  (unix seconds) and raw play count. A light shape keyed by track id, built from HistoryRow. */
export interface HistoryStat {
  lastPlayedAt: number;
  playCount: number;
}

/**
 * One raw play-log event for the History timeline: the play's own id, its track, when it happened
 * (unix seconds), and whether it ran to the end. Not deduped - a track repeats once per listen, and
 * `play_id` keys each repeat apart. Mirrors PlayEvent in dto.rs.
 */
export interface PlayEvent {
  play_id: number;
  track_id: number;
  played_at: number;
  completed: boolean;
}

/** A calendar day in local time, `month` and `day` from 1. Mirrors LocalDay in dto.rs. */
export interface LocalDay {
  year: number;
  month: number;
  day: number;
}

/** Why a year's play count starts where it does. Mirrors YearSinceKind in dto.rs. */
export type YearSinceKind = "year" | "first" | "reset";

/** Where a year's play count starts (unix seconds) and why. Mirrors YearSince in dto.rs. */
export interface YearSince {
  kind: YearSinceKind;
  at: number;
}

/** The year's first play: its track and when it began. Mirrors YearFirstPlay in dto.rs. */
export interface YearFirstPlay {
  track_id: number;
  at: number;
}

/** One month of the year: its plays and the album played most in it. Mirrors YearMonth in dto.rs. */
export interface YearMonth {
  plays: number;
  album_id: number | null;
}

/** The week (Monday to Sunday) with the most plays. Mirrors YearWeek in dto.rs. */
export interface YearWeek {
  start: LocalDay;
  plays: number;
}

/** The plays of the tracks from one decade (1990 for the 1990s). Mirrors YearDecade in dto.rs. */
export interface YearDecade {
  decade: number;
  plays: number;
}

/** The album played most; `min_member_plays` is 0 unless every member was played. Mirrors YearTopAlbum in dto.rs. */
export interface YearTopAlbum {
  album_id: number;
  plays: number;
  members: number;
  members_played: number;
  min_member_plays: number;
}

/** The track played most and its best local day. Mirrors YearRepeat in dto.rs. */
export interface YearRepeat {
  track_id: number;
  album_id: number | null;
  plays: number;
  best_day: LocalDay;
  best_day_plays: number;
}

/**
 * The longest stretch of a session inside one 18:00-to-06:00 night (unix seconds). `session_start_at` and
 * `session_end_at` bound the whole session; `clipped` is set when it runs past the night on either side.
 * Mirrors YearNight in dto.rs.
 */
export interface YearNight {
  start_at: number;
  end_at: number;
  tracks: number;
  album_id: number | null;
  estimated: boolean;
  session_start_at: number;
  session_end_at: number;
  clipped: boolean;
}

/** The year's longest session at any hour, when it lasts long enough to be a marathon. Mirrors YearSession in dto.rs. */
export interface YearSession {
  start_at: number;
  end_at: number;
  tracks: number;
  album_id: number | null;
  estimated: boolean;
}

/** The first album filed in a window and how many were filed that day. Mirrors YearFirstAdded in dto.rs. */
export interface YearFirstAdded {
  album_id: number;
  created_at: number;
  same_day: number;
}

/** The album back after the longest silence. Mirrors YearRediscovered in dto.rs. */
export interface YearRediscovered {
  album_id: number;
  last_before: number;
  back_at: number;
  plays_after: number;
  month_plays: number;
}

/** One visualizer kind's plays and heard seconds. Mirrors YearVisualizer in dto.rs. */
export interface YearVisualizer {
  kind: string;
  plays: number;
  secs: number;
}

/** Plays the karaoke view showed for at least half of. Mirrors YearKaraoke in dto.rs. */
export interface YearKaraoke {
  plays: number;
  tracks: number;
  secs: number;
}

/** One album's plays in the year and its busiest month (1 to 12). Mirrors YearAlbumPlays in dto.rs. */
export interface YearAlbumPlays {
  album_id: number;
  plays: number;
  peak_month: number;
  peak_month_plays: number;
}

/** One track's plays in the year. Mirrors YearTrackPlays in dto.rs. */
export interface YearTrackPlays {
  track_id: number;
  plays: number;
}

/**
 * Every figure of one year in review. `listened_secs` is exact only when `listened_exact`; `hours` has
 * 24 entries, `months` 12, `stars` 5 (index 0 is one star). Lists come most first. Mirrors YearReview in
 * dto.rs.
 */
export interface YearReview {
  year: number;
  plays: number;
  since: YearSince;
  log_start: number | null;
  resets: number[];
  first_play: YearFirstPlay | null;
  listened_secs: number;
  listened_exact: boolean;
  months: YearMonth[];
  busiest_week: YearWeek | null;
  hours: number[];
  peak_hour: number | null;
  quiet_hour: number | null;
  decades: YearDecade[];
  untagged_plays: number;
  top_album: YearTopAlbum | null;
  on_repeat: YearRepeat | null;
  longest_night: YearNight | null;
  marathon: YearSession | null;
  hearts: number;
  stars: number[];
  first_added: YearFirstAdded | null;
  albums_added: number;
  rediscovered: YearRediscovered | null;
  albums_total: number;
  albums_played: number;
  visualizers: YearVisualizer[];
  karaoke: YearKaraoke | null;
  albums: YearAlbumPlays[];
  top_tracks: YearTrackPlays[];
}

/** One year with plays (or the current year). Mirrors YearSummary in dto.rs. */
export interface YearSummary {
  year: number;
  plays: number;
}

/** One album's latest play. Mirrors AlbumLastPlayed in dto.rs. */
export interface AlbumLastPlayed {
  album_id: number;
  last_played_at: number;
}

/** Every played album's latest play, with the log's floors. Mirrors AlbumRecency in dto.rs. */
export interface AlbumRecency {
  albums: AlbumLastPlayed[];
  log_start: number | null;
  last_reset: number | null;
}

/**
 * An album's history for the back of its sleeve, in unix seconds. `plays` counts listens: days on which at
 * least half of its distinct tracks were played. Mirrors AlbumHistory in dto.rs.
 */
export interface AlbumHistory {
  added_at: number | null;
  first_played_at: number | null;
  last_played_at: number | null;
  plays: number;
}

/** The user's note on an album, trimmed, 1 to 500 characters. Mirrors AlbumNote in dto.rs. */
export interface AlbumNote {
  album_id: number;
  body: string;
  updated_at: number;
}

/** The distinct composers and labels an album's files carry, and how many could not be read. Mirrors AlbumCredits in dto.rs. */
export interface AlbumCredits {
  composers: string[];
  labels: string[];
  unread: number;
}

/** One play of the On this day album. Mirrors OnThisDayPlay in dto.rs. */
export interface OnThisDayPlay {
  track_id: number;
  played_at: number;
  started_at: number | null;
}

/** The album played most in the day window, with its plays there. Mirrors OnThisDayPlayed in dto.rs. */
export interface OnThisDayPlayed {
  album_id: number;
  plays: OnThisDayPlay[];
}

/** What the day window a year ago holds. Mirrors OnThisDay in dto.rs. */
export interface OnThisDay {
  played: OnThisDayPlayed | null;
  added: YearFirstAdded | null;
  log_start: number | null;
  last_reset: number | null;
}

/** Why a year image was not saved. Mirrors YearSaveError in commands/year.rs. */
export interface YearSaveError {
  code: "inside_library" | "invalid" | "io";
  message: string;
}

/** One album's stored visualizer default. Mirrors AlbumVisualizer in dto.rs. */
export interface AlbumVisualizer {
  album_id: number;
  kind: string;
}

/** One track's stored rating row; a track with none reads as `stars` null and no heart. Mirrors RatingRow in dto.rs. */
export interface RatingRow {
  track_id: number;
  stars: number | null;
  favourite: boolean;
  favourite_at: number | null;
  updated_at: number;
}

/** The part of a rating row a write changes: the stars, or the heart with its stamp. Mirrors RatingField in dto.rs. */
export type RatingField = "stars" | "favourite";

/**
 * One track a rating write touched: the field it wrote, and the row before (null when it had none) and
 * after. Handing the priors back to `restoreTrackRatings` restores that field alone. Mirrors RatingPrior
 * in dto.rs.
 */
export interface RatingPrior {
  track_id: number;
  field: RatingField;
  prior: RatingRow | null;
  after: RatingRow;
}

/**
 * One track's rating as a single surface shows it: resolved whole stars (0 for unrated), whether they come
 * from the file, the heart, and why the track cannot be rated (null when it can). Mirrors TrackRating in dto.rs.
 */
export interface TrackRating {
  track_id: number;
  stars: number;
  from_file: boolean;
  favourite: boolean;
  unratable: Unratable | null;
}

/** Why a track cannot be rated: its file is flagged gone, or it has no library row. Mirrors Unratable in dto.rs. */
export type Unratable = "missing" | "not_in_library";

/** One track's stored visualizer default. Mirrors TrackVisualizer in dto.rs. */
export interface TrackVisualizer {
  track_id: number;
  kind: string;
}

/** Every stored visualizer default. Mirrors VisualizerDefaults in dto.rs. */
export interface VisualizerDefaults {
  albums: AlbumVisualizer[];
  tracks: TrackVisualizer[];
}

/**
 * One selectable output device: its name and whether it is the current OS default. The settings
 * picker's "System default" entry is synthetic and carries no name. Mirrors OutputDeviceInfo in
 * audio/mod.rs.
 */
export interface OutputDeviceInfo {
  name: string;
  is_default: boolean;
}

// ---- Splicer / cropper ----

/**
 * One segment to cut from a source file: a half-open frame range [start_frame, end_frame) and the
 * tags to write onto the cut. `track_no` numbers the segment. Mirrors Segment in dto.rs.
 */
export interface Segment {
  start_frame: number;
  end_frame: number;
  title: string | null;
  artist: string | null;
  track_no: number | null;
}

/** What a segment cut does when its filename already exists. Mirrors CollisionPolicy in dto.rs. */
export type CollisionPolicy = 'skip' | 'overwrite' | 'rename';

/**
 * A splice job: the source file, the ordered segments, the destination folder, the filename naming
 * pattern, and the collision policy. `keep_source_tags` picks the tagging: false (the splitter) overlays
 * each segment's per-track fields onto the inherited source tag; true (the cropper) keeps the source tag
 * verbatim, the trimmed file being the same track. Mirrors SpliceJob in dto.rs.
 */
export interface SpliceJob {
  source_path: string;
  segments: Segment[];
  destination: string;
  naming_pattern: string;
  collision: CollisionPolicy;
  keep_source_tags: boolean;
}

/** One waveform bucket: the lowest and highest mono sample it spans. Mirrors Peak in audio/peaks.rs. */
export interface Peak {
  min: number;
  max: number;
}

/** A contiguous run of silence: `start_frame` inclusive, `end_frame` exclusive. Mirrors SilenceSpan. */
export interface SilenceSpan {
  start_frame: number;
  end_frame: number;
}

/**
 * The full analysis of a source file: the waveform peaks, the silence spans, and the stream shape.
 * `total_frames` and `duration_secs` size the timeline. Mirrors WaveformAnalysis in dto.rs.
 */
export interface WaveformAnalysis {
  peaks: Peak[];
  silence: SilenceSpan[];
  sample_rate: number;
  channels: number;
  total_frames: number;
  duration_secs: number;
}

/** The stage a running splice is in. Mirrors SplicePhase in dto.rs. */
export type SplicePhase = 'preparing' | 'cutting' | 'done';

/** A progress tick over the splice channel. `completed` is monotonic. Mirrors SpliceProgress. */
export interface SpliceProgress {
  phase: SplicePhase;
  completed: number;
  total: number;
  errors: number;
  done: boolean;
}

/** A progress tick over the analysis channel: frames decoded of the total. Mirrors AnalyzeProgress. */
export interface AnalyzeProgress {
  done_frames: number;
  total_frames: number;
}

/** How one segment landed in a splice. Mirrors SpliceItemStatus in dto.rs. */
export type SpliceItemStatus = 'written' | 'skipped' | 'failed';

/** One report row: which segment, where it landed, and how. Mirrors SpliceItem in dto.rs. */
export interface SpliceItem {
  index: number;
  output_path: string | null;
  status: SpliceItemStatus;
  note: string | null;
}

/** The result of a finished or cancelled splice. Mirrors SpliceReport in dto.rs. */
export interface SpliceReport {
  total: number;
  written: number;
  errors: number;
  cancelled: boolean;
  items: SpliceItem[];
}

/**
 * One parsed cue sheet track: its number, its title and performer when stated, and its start time in
 * seconds. Mirrors CueTrack in dto.rs.
 */
export interface CueTrack {
  number: number;
  title: string | null;
  performer: string | null;
  start_secs: number;
}

/** A parsed cue sheet: the disc performer when stated, and the tracks in file order. Mirrors CueSheet. */
export interface CueSheet {
  performer: string | null;
  tracks: CueTrack[];
}

/** Where a plugin stands. Mirrors EntryState in registry.rs. */
export type PluginEntryState = "needs_consent" | "ready" | "broken" | "incompatible";

/** A plugin's tier. Mirrors Tier in manifest.rs. */
export type PluginTier = "ui" | "native";

/** A plugin capability in its manifest spelling. Mirrors Capability in manifest.rs. */
export type PluginCapability =
  | "storage"
  | "library.read"
  | "playback.read"
  | "playback.control"
  | "network"
  | "background"
  | "ui.toast"
  | "ui.confirm"
  | "ui.chips"
  | "ui.sidebar"
  | "audio.tap"
  | "audio.events"
  | "audio.device"
  | "audio.output_takeover"
  | "playback.stream"
  | "visualizer"
  | "visualizer.waveform"
  | "visualizer.words";

/** Where Settings lists a plugin. Mirrors Listing in plugins/listing.rs; never computed here. */
export type PluginListing = "catalog" | "plugins";

/** How a plugin's sidebar items are laid out. Mirrors Layout in sidebar_decl.rs. */
export type PluginSidebarLayout = "compact" | "section";

/** An app working mode a plugin can show in. Mirrors Mode in manifest.rs. */
export type PluginMode = "player" | "organizer";

/** What a declared sidebar item is. Mirrors ItemType in sidebar_decl.rs. */
export type PluginSidebarItemType = "nav" | "status" | "progress" | "toggle" | "action";

/** One declared sidebar item. `route` and `icon` are null unless a nav item set them. */
export interface PluginSidebarItem {
  id: string;
  type: PluginSidebarItemType;
  label: string;
  route: string | null;
  icon: string | null;
}

/** A manifest's sidebar block: its default layout and up to six items. */
export interface PluginSidebarDecl {
  layout: PluginSidebarLayout;
  items: PluginSidebarItem[];
}

/** Whether the running Plisto satisfies a manifest's `min_plisto`. Mirrors Compat in manifest.rs. */
export type PluginCompat = { state: "compatible" } | { state: "needs_newer"; min_plisto: string };

/**
 * The manifest fields a row shows, read from the installed `plugin.json`. Mirrors ManifestSummary in
 * plugins/summary.rs. `origins` are the declared network origins; `sidebar_items` counts the declared
 * sidebar entries.
 */
export interface PluginManifestSummary {
  name: string;
  author: string;
  homepage: string | null;
  capabilities: PluginCapability[];
  origins: string[];
  native_reason: string | null;
  sidebar_items: number;
  compat: PluginCompat;
  /** The app modes it shows in; never empty. A manifest without modes arrives as `["player"]`. */
  modes: PluginMode[];
  sidebar: PluginSidebarDecl | null;
  /**
   * The page's entry file, relative to the plugin folder. For a native plugin, its program. Null for a UI
   * plugin that only adds visualizers.
   */
  entry: string | null;
  /** A native plugin's own page, relative to the plugin folder; null when it has none or is a UI plugin. */
  page: string | null;
  listing: PluginListing;
  visualizers: PluginVisualizerDecl[];
}

/** Every stable code a plugin API call fails with. Mirrors ApiCode in plugins/api/error.rs. */
export type PluginApiErrorCode =
  | "denied"
  | "rate_limited"
  | "invalid_args"
  | "too_large"
  | "not_found"
  | "unknown_method"
  | "busy"
  | "timeout"
  | "unavailable"
  | "network"
  | "aborted"
  | "plugin_error";

/** One refused plugin API call. `retry_after_ms` is present only with `rate_limited`. */
export interface PluginApiError {
  code: PluginApiErrorCode;
  message: string;
  retry_after_ms?: number;
  /** A finer cause under the code; "no_gesture" is the only one, always with `denied`. */
  reason?: string;
}

/** What `plugin_call` resolves: a result or an error, never both. Mirrors CallReply in api/error.rs. */
export interface PluginCallReply {
  ok: boolean;
  result?: unknown;
  error?: PluginApiError;
}

/** How a chip or status line is toned. Mirrors Tone in plugins/api/sidebar.rs. */
export type PluginTone = "neutral" | "accent" | "warn";

/** One chip beside a plugin's row: free text or a count. Mirrors Chip in plugins/api/sidebar.rs. */
export interface PluginChip {
  text: string | null;
  count: number | null;
  tone: PluginTone;
}

/**
 * The live state of one declared sidebar item, one shape per item type; every field is always set.
 * Mirrors ItemState in plugins/api/sidebar.rs.
 */
export type PluginItemState =
  | { type: "nav"; visible: boolean; label: string | null; chip: PluginChip | null }
  | { type: "status"; visible: boolean; tone: PluginTone; text: string }
  | { type: "progress"; visible: boolean; value: number | null; text: string | null }
  | { type: "toggle"; visible: boolean; on: boolean; enabled: boolean }
  | { type: "action"; visible: boolean; label: string | null; enabled: boolean };

/** One plugin's live sidebar state at boot. Mirrors SidebarSnapshot in plugins/api/sidebar.rs. */
export interface PluginSidebarSnapshot {
  id: string;
  chips: PluginChip[];
  items: { item_id: string; state: PluginItemState }[];
}

/** A sidebar change pushed on "plugins:sidebar". Mirrors SidebarEvent in plugins/api/host_event.rs. */
export type PluginSidebarEvent =
  | { id: string; kind: "chips"; chips: PluginChip[] }
  | { id: string; kind: "item"; item_id: string; state: PluginItemState };

/** A prompt or toast change pushed on "plugins:ui". Mirrors UiEvent in plugins/api/host_event.rs. */
export type PluginUiEvent =
  | { request_id: string; id: string; kind: "toast"; payload: { text: string; action: string | null } }
  | {
      request_id: string;
      id: string;
      kind: "confirm";
      payload: { title: string; body: string; confirm_label: string; cancel_label: string | null };
    }
  | { request_id: string; id: string; kind: "close"; payload: Record<string, never> }
  | { request_id: string; id: string; kind: "open_page"; payload: { route: string | null } };

/** What the user did with a toast or a prompt. Mirrors UiAnswer in plugins/api/ui_state.rs. */
export type PluginUiAnswer = { kind: "toast"; action: boolean } | { kind: "confirm"; value: boolean };

/** The gesture a click on a toggle or action earned, for the plugin's frame. Mirrors SidebarDelivery. */
export interface PluginSidebarDelivery {
  item_id: string;
  value: boolean | null;
  gesture: string;
}

/** What `plugin_sidebar_input` answers. Mirrors SidebarInputReply in plugins/api/sidebar.rs. */
export interface PluginSidebarInputReply {
  accepted: boolean;
  frame: PluginSidebarDelivery | null;
}

/** A page event a native plugin sent for its open page. Mirrors the `plugins:page_event` payload. */
export interface PluginPageEvent {
  id: string;
  topic: string;
  data: unknown;
}

/** An app event topic for one plugin, pushed on "plugins:event". Mirrors TopicEvent in plugins/api/host_event.rs. */
export interface PluginTopicEvent {
  id: string;
  /** The token of the frame whose subscription this is; empty when the subscribe carried none. */
  frame: string;
  topic: string;
  data: unknown;
  /** Strictly rises across the events produced for the plugin; gaps are normal. */
  seq: number;
}

/** What a library change reports to Rust: the changed ids (null when many or unknown) and the scopes touched. */
export interface LibraryChange {
  track_ids: number[] | null;
  albums: boolean;
  playlists: boolean;
}

/**
 * A streamed-response or socket event pushed on "plugins:net" for one plugin. Chunk `seq` counts from 1
 * with no gaps; binary payloads ride as base64. Mirrors HostEvent::Net in plugins/api/host_event.rs.
 */
export type PluginNetEvent =
  | { id: string; stream: string; kind: "chunk"; seq: number; data_b64: string }
  | { id: string; stream: string; kind: "end" }
  | { id: string; stream: string; kind: "error"; code: string; reason: string | null }
  | { id: string; socket: string; kind: "text"; data: string }
  | { id: string; socket: string; kind: "binary"; data_b64: string }
  | { id: string; socket: string; kind: "close"; code: number; reason: string; clean: boolean };

/** One request Plisto made for a plugin. Mirrors NetLogEntry in plugins/api/net/state.rs. */
export interface PluginNetLogEntry {
  at_ms: number;
  kind: "fetch" | "stream" | "socket" | "playback";
  method: string;
  origin: string;
  status: number | null;
  error: string | null;
  sent: number;
  received: number;
  ms: number;
}

/** What Windows reports about a proxy on the current network. Mirrors the reply of plugin_net_environment. */
export interface PluginNetEnvironment {
  proxy: "none" | "manual" | "pac" | "detected";
}

/** The loopback listeners opened for the sandbox self-check. Mirrors the reply of sandbox_check_open. */
export interface SandboxCheckSinks {
  token: string;
  udp_port: number;
  tcp_port: number;
}

/** What reached the listeners. Mirrors the reply of sandbox_check_close. */
export interface SandboxCheckCounts {
  udp: number;
  tcp: number;
}

/** What a plugin frame reports to Rust. Mirrors the kinds `plugin_frame_event` accepts. */
export type PluginFrameEventKind = "live" | "not_responding" | "crashed" | "detached" | "closed";

/** A fault that switches a plugin visualizer off until the user turns it back on. */
export type PluginVisMark = "flashing" | "graphics_reset";

/** The theme a stored still was drawn for. */
export type PluginVisTheme = "light" | "dark";

/**
 * What is recorded for one visualizer kind of one plugin under its current build key. Mirrors
 * KindState in vis_store.rs. Kinds with nothing recorded are never listed.
 */
export interface PluginVisKindState {
  id: string;
  kind: string;
  flashing: boolean;
  graphics_reset: boolean;
  /** The user turned the kind back on under this build; the stage meter leaves it alone. */
  turned_back_on: boolean;
  /** The graphics-reset trial ran its full length under this build and is not run again. */
  trialed: boolean;
}

/** Why a frame crashed, sent with the `crashed` kind. */
export type PluginFrameCrashReason = "silent" | "navigated" | "init";

/**
 * One registry entry with the problem found at boot, if any. Mirrors PluginRow in state.rs, whose entry
 * is flattened in. A broken row adopted from an invalid manifest carries placeholder tier and version.
 * `manifest` is null when the installed manifest cannot be read.
 */
export interface PluginRow {
  id: string;
  version: string;
  tier: PluginTier;
  enabled: boolean;
  granted: PluginCapability[];
  /** The network origins the user consented to, as enforced; empty without the network capability. */
  granted_origins: string[];
  installed_at: number;
  manifest_hash: string;
  state: PluginEntryState;
  source_path: string | null;
  sidebar_collapsed: boolean;
  /** Set only while a formerly ready plugin sits broken or incompatible: whether it was enabled. */
  ready_enabled?: boolean;
  problem: string | null;
  manifest: PluginManifestSummary | null;
}

/** Whether plugins may run: held for the user's answer, running, or off for the session. */
export type PluginRuntime = "held" | "running" | "safe";

/** The boot view. Mirrors BootView in state.rs: the runtime gate and what the previous run left. */
export interface PluginBootState {
  runtime: PluginRuntime;
  unclean: boolean;
  safe_flag: boolean;
}

/** Where a plugin's host side stands. Mirrors HostState in native/status.rs. */
export type PluginHostState =
  | { host: "off" }
  | { host: "starting" }
  | { host: "running" }
  | { host: "not_responding" }
  | { host: "stopping" }
  | { host: "restarting"; retry_in_ms: number }
  | { host: "stopped" }
  | { host: "crash_loop" }
  | { host: "failed"; reason: "invalid" | "changed" | "launch_denied" };

/** Why Rust took a plugin's output takeover away. */
export type PluginTakeoverReason =
  | "granted"
  | "released"
  | "denied"
  | "busy"
  | "user"
  | "not_responding"
  | "stopped";

/** One plugin's supervised status. Mirrors PluginStatus in native/status.rs. */
export type PluginStatus = PluginHostState & {
  id: string;
  /** What a native plugin last reported; null until its first valid status and for UI plugins. */
  reported: { state: "on" | "idle" | "warn"; text: string | null } | null;
  /** This plugin holds Plisto's output now. */
  takeover: boolean;
  takeover_revoked: PluginTakeoverReason | null;
  crash: { reason: string; exit_code: number | null; at_ms: number } | null;
  protocol_errors: number;
  /** Per plugin, grows with every change; an event that is not newer is stale. */
  rev: number;
};

/** Plisto's own notice about a plugin, from `plugins:notice`. */
export type PluginNotice =
  | { id: string; kind: "auto_disabled" }
  /** Raised by the frontend after the user took the output back; `id` is null when the holder is unknown. */
  | { id: string | null; kind: "takeover_returned" }
  /** Raised by the frontend when it stops a plugin visualizer kind; `visualizer` is the kind id. */
  | { id: string; kind: "visualizer_stopped"; visualizer: string; cause: VisualizerStopCause };

/** Why Plisto stopped a plugin visualizer kind. */
export type VisualizerStopCause = "hang" | "slow" | "graphics_reset" | "flashing";

/** What the review sheet shows before an install or update. Mirrors Inspection in install.rs. */
export interface PluginInspection {
  token: string;
  id: string;
  name: string;
  version: string;
  author: string;
  tier: PluginTier;
  capabilities: PluginCapability[];
  native_reason: string | null;
  homepage: string | null;
  compat: PluginCompat;
  file_count: number;
  total_bytes: number;
  /** The installed version when the id is already installed; empty when only its folder exists. */
  installed: string | null;
  origins: string[];
  sidebar_items: number;
  /** True when the id is not installed but a saved-data folder already exists for it. */
  leftover_data: boolean;
  /** Where Settings will list the plugin once installed. */
  listing: PluginListing;
  visualizers: PluginVisualizerDecl[];
}

/** What waits in the plugins inbox folder. Mirrors InboxItem in install.rs. */
export interface PluginInboxItem {
  name: string;
  path: string;
  kind: "folder" | "file";
}

/** The result of an update. Mirrors Updated in update.rs. */
export interface PluginUpdated {
  row: PluginRow;
  previous_version: string;
  /** The author of the replaced version; empty when its manifest no longer validates. */
  previous_author: string;
}

/** The end of a plugin's logs. Mirrors LogTail in log_tail.rs; `stderr` is null for a UI plugin. */
export interface PluginLogTail {
  plugin: string[];
  stderr: string[] | null;
}

/** The result of an uninstall. Mirrors Uninstalled in lifecycle.rs. */
export interface PluginUninstalled {
  id: string;
  /** Set when the saved data was to be deleted and could not be. */
  data_warning: string | null;
}

/** Every stable `code` an install or lifecycle command rejects with. Mirrors ErrorCode in install_error.rs. */
export type PluginInstallErrorCode =
  | "not_found"
  | "too_large"
  | "too_many_files"
  | "unsafe_path"
  | "link_not_allowed"
  | "stream_not_allowed"
  | "name_collision"
  | "bad_archive"
  | "invalid_manifest"
  | "bad_icon"
  | "missing_file"
  | "already_installed"
  | "unknown_token"
  | "registry_unavailable"
  | "io"
  | "not_installed"
  | "tier_changed"
  | "incompatible"
  | "broken"
  | "manifest_changed"
  | "consent_mismatch"
  | "native_ack_required"
  | "needs_reinstall"
  | "busy";

/** The rejection of a feed recording save. Mirrors SaveError in plugin_vis_record.rs. */
export interface PluginVisRecordError {
  code: "not_main" | "dev_mode_off" | "invalid_id" | "not_installed" | "too_large" | "not_json" | "io";
  detail: string;
}

/** The rejection of an install or lifecycle command. `detail` is for logs, never for the user. */
export interface PluginInstallError {
  code: PluginInstallErrorCode;
  detail: string;
}

/** How a restore point was made: at a version change, on a daily check, before an action or before a restore. */
export type RestorePointReason = "version" | "daily" | "action" | "restore";

/** Every restore point, newest first, with the folder's point count and size. Mirrors RestorePointList in dto.rs. */
export interface RestorePointList {
  points: RestorePointRow[];
  disk_points: number;
  disk_bytes: number;
}

/** One restore point. `file` is the name a restore asks for; `created_at` is unix ms. Mirrors RestorePointRow. */
export interface RestorePointRow {
  file: string;
  reason: RestorePointReason;
  created_at: number;
  bytes: number;
  status: RestorePointStatus;
}

/** Whether a point can be restored. `detail` is the action key, the prior app version or the restored file name. */
export type RestorePointStatus =
  | {
      kind: "ready";
      app_version: string;
      detail: string | null;
      albums: number;
      singles: number;
      playlists: number;
      filed_tracks: number;
      edited_tracks: number;
      genre_tracks: number;
    }
  | { kind: "newer"; format: number }
  | { kind: "unreadable"; error: string };

/** What restoring a point brings back and what it loses. Mirrors RestoreSummary in dto.rs. */
export interface RestoreSummary {
  albums: number;
  singles: number;
  playlists: number;
  filed_tracks: number;
  unmatched_tracks: number;
  albums_not_recreated: number;
  collapsed: number;
  dropped_entries: number;
  cleared_tracks: number;
  /** Tracks whose rating comes back; null for a point taken before ratings, which leaves them as they are. */
  rated_tracks: number | null;
  /** Pinned boxes that come back; null for a point taken before them, which leaves them as they are. */
  pinned_boxes: number | null;
  /** Pinned album items that become their album's tracks: a point taken before pinned boxes lacks the album. */
  dissolved_pin_items: number;
  /** Pinned album items that go with an album not recreated. */
  dropped_pin_items: number;
  /** Albums whose note comes back; null for a point taken before notes, which keeps the live notes of the albums it brings back. */
  noted_albums: number | null;
  /** Notes that go with an album the point does not bring back. */
  dropped_notes: number;
  unmatched: UnmatchedGroup[];
}

/** What an unmatched group belongs to in the point; `other` is tracks in no album and no playlist. */
export type UnmatchedKind = "album" | "single" | "playlist" | "other";

/** The unmatched tracks of one container of the point, as real-case paths. `id` and `title` are null for `other`. */
export interface UnmatchedGroup {
  kind: UnmatchedKind;
  id: number | null;
  title: string | null;
  paths: string[];
}

/** Why a restore was refused before anything changed. Mirrors RestoreRefusal in dto.rs. */
export type RestoreRefusal =
  | { code: "newer"; format: number }
  | { code: "unreadable"; message: string }
  | { code: "integrity"; message: string }
  | { code: "before_point"; message: string }
  | { code: "busy" }
  | { code: "file_write" };

/** A dry run of a restore. */
export type RestorePreview =
  | { kind: "ready"; summary: RestoreSummary }
  | { kind: "refused"; reason: RestoreRefusal };

/** The result of a restore. `before_point` names the point of the library as it was, which undoes this one. */
export type RestoreOutcome =
  | { kind: "done"; summary: RestoreSummary; before_point: string | null }
  | { kind: "refused"; reason: RestoreRefusal };

// -- Writing to music files --

/** What a tag write covers: whole albums, chosen tracks, or every track the feature can reach. Mirrors StampScope. */
export type StampScope =
  | { kind: "albums"; albumIds: number[] }
  | { kind: "tracks"; trackIds: number[] }
  | { kind: "library" };

/** A tag field a write can set. The cover is never one. Mirrors StampField. */
export type StampField = "title" | "artist" | "album" | "albumArtist" | "year" | "track" | "disc" | "genres";

/**
 * Why a file was left alone. `changed` is used only by undo (the file was edited since the write);
 * `edited` is a file whose values changed in Plisto between the preview and its turn. `layout` is a file
 * whose structure the writer cannot walk. Mirrors SkipReason.
 */
export type SkipReason =
  | "unchanged"
  | "inUse"
  | "readOnly"
  | "comment"
  | "unsupported"
  | "offline"
  | "missing"
  | "failed"
  | "changed"
  | "edited"
  | "layout";

/** What happened to one file of a batch. */
export type StampOutcome = "written" | "reverted" | SkipReason;

/** A track named in a result group. Mirrors TrackRef. */
export interface TrackRef {
  trackId: number;
  title: string;
  relPath: string;
  /** The library folder the file sits under, named only for an offline file; null when unknown. */
  rootLabel: string | null;
}

/** One field a file would change; `from` is null when the file holds no value. Mirrors StampChange. */
export interface StampChange {
  field: StampField;
  from: string | null;
  to: string;
}

/** The changes planned for one file. Mirrors StampFilePlan. */
export interface StampFilePlan {
  trackId: number;
  title: string;
  relPath: string;
  changes: StampChange[];
}

/** Files the preview leaves alone, grouped by reason. */
export interface StampSkipGroup {
  reason: SkipReason;
  tracks: TrackRef[];
}

/**
 * The dry run of a tag write. `previewId` names the snapshot the run commits; `exportRunning` and
 * `exportsAffected` drive the export banner and the footer line. Mirrors StampPreview.
 */
export interface StampPreview {
  previewId: string;
  files: StampFilePlan[];
  skips: StampSkipGroup[];
  exportRunning: boolean;
  exportsAffected: number;
  /** The track a library-wide write tries first, or null when the scope has no sample step. */
  sampleTrackId: number | null;
  /** The disk space the kept copies of the planned files take. */
  backupBytes: number;
  /** The drives that cannot hold their share of the copies; empty when there is room. */
  spaceShort: { drive: string; needed: number; free: number }[];
}

/** Which files a run writes: the whole preview, the sample alone, or the rest into the sample's batch. */
export type StampMode = { kind: "all" } | { kind: "sample"; trackId: number } | { kind: "rest"; batchId: number };

/** A progress event of a batch. File events are never throttled. Mirrors StampEvent. */
export type StampEvent =
  | { kind: "started"; total: number }
  | { kind: "file"; index: number; trackId: number; outcome: StampOutcome; detail?: string }
  | { kind: "finished"; summary: StampSummary };

/** One result group: every track that ended with the same outcome. */
export interface StampResultGroup {
  outcome: StampOutcome;
  tracks: TrackRef[];
}

/** How a batch ended. `pointSaved` is false when its restore point could not be taken. Mirrors StampSummary. */
export interface StampSummary {
  batchId: number;
  cancelled: boolean;
  groups: StampResultGroup[];
  pointSaved: boolean;
  /** The run stopped itself because too many files failed. */
  stoppedForFailures: boolean;
}

/** The latest batch that wrote a file, for the Settings last-write line. Null before the first. */
export type LastFileWrite = {
  batchId: number;
  kind: "stamp" | "trim";
  /** Epoch ms, as `Date.now()` reads; not seconds. */
  at: number;
  files: number;
  undoable: boolean;
  /** What the write covered, named for the Settings line (an album title); null when it has no single name. */
  label: string | null;
} | null;

/**
 * One trim to apply in place: the library track, the part to keep, and the row values the editor's
 * analysis was taken from. The back end refuses with `changed` when the row or the file differs.
 * Mirrors TrimReplaceJob.
 */
export interface TrimReplaceJob {
  trackId: number;
  segment: Segment;
  expect: {
    sizeBytes: number;
    /** Epoch seconds, as TrackRow.mtime carries it. */
    mtime: number;
  };
  /** The frames the user confirmed, from `trimReplacePlan`; the back end refuses `changed` when its own plan differs. */
  plan: { startFrame: number; endFrame: number };
}

/** Why a trim cannot replace its file: a layout the writer cannot parse, or a marker or chapter inside the cut. */
export type TrimPlanRefusal = "layout" | "pointInCut";

/**
 * What a trim in place would write, read before the confirm. `snapped` is set when the frames differ
 * from the job's (a FLAC block edge, an MP3 frame); `moved` counts the markers or chapters that shift
 * with the cut. Mirrors TrimPlan.
 */
export interface TrimPlan {
  startFrame: number;
  endFrame: number;
  snapped: boolean;
  moved: { kind: "markers" | "chapters"; n: number } | null;
  loudnessRemoved: boolean;
  refusal: TrimPlanRefusal | null;
}

/** What a trim in place left behind. `expiresAt` is epoch ms, null when kept until discarded. */
export interface TrimReplaceResult {
  undoId: number;
  /** The opaque handle `trimUndo` is asked with. */
  undoHandle: string;
  backupName: string;
  expiresAt: number | null;
}

/** A music format the file-write engine names, lowercase. */
export type WriteFormatId = "opus" | "wav" | "flac" | "mp3" | "m4a";

/** The formats each kind of file write handles. Mirrors WriteFormats; one table in the backend drives it. */
export interface WriteFormats {
  trim: WriteFormatId[];
  tags: string[];
  lyrics: string[];
}

/**
 * Why a trim in place or its undo failed; `other` carries the Windows code in the error detail. `busy` is
 * another job holding the library; `unavailable` is the switch off, a format outside the trim table, or a
 * file outside the library. `refused` is the write verifier stopping a file it could not prove exact, and
 * `layout` a file shape the writer cannot parse. Mirrors TrimFailure.
 */
export type TrimFailure =
  | "locked"
  | "space"
  | "denied"
  | "changed"
  | "inUse"
  | "offline"
  | "missing"
  | "busy"
  | "unavailable"
  | "refused"
  | "layout"
  | "other";

/** The code a cancelled trim run rejects with. Never a TrimFailure: a cancel leaves the file as it was. */
export type TrimCancelled = "cancelled";

/** Where a kept backup stands: on disk, gone from disk, or on a folder that is offline. */
export type KeptBackupState = "kept" | "missing" | "offline";

/** What made a kept backup: a trim in place, or a tag write of a stamp batch. */
export type KeptBackupKind = "trim" | "stamp";

/** One hidden original kept beside a trimmed or stamped file. Times are epoch ms. Mirrors KeptBackup. */
export interface KeptBackup {
  undoId: number;
  kind: KeptBackupKind;
  /** The stamp batch the backup belongs to; meaningful for `stamp` rows. */
  batchId: number;
  /** The batch's name, or null when it has none. */
  batchLabel: string | null;
  /** The opaque handle `trimUndo` is asked with. */
  undoHandle: string;
  trackId: number | null;
  rootId: number | null;
  title: string;
  relPath: string;
  rootLabel: string;
  size: number;
  /** Epoch ms. */
  keptAt: number;
  /** Epoch ms; null when kept until discarded. */
  expiresAt: number | null;
  /** Length of the original and of the trimmed file, in ms; null when the row predates them. */
  originalDurationMs: number | null;
  trimmedDurationMs: number | null;
  state: KeptBackupState;
  canUndo: boolean;
}

/** What startup or a scan did about writes a closed app left unfinished. Mirrors WriteRecovery. */
export type WriteRecovery = {
  restored: number;
  finished: number;
  heldOffline: number;
  needsAttention: string[];
} | null;

/** What discarding one kept backup did. `leftInPlace` is a file changed since it was kept: the entry went, the file stayed. */
export interface KeptDiscardOutcome {
  leftInPlace: boolean;
}

/** What putting a stamp batch back did: files restored, files changed since the write and left as they are, backups gone. */
export interface KeptPutBackOutcome {
  restored: number;
  changed: number;
  missing: number;
  /** Files the player holds now or next; absent from older builds. */
  inUse?: number;
  /** Files that could not be put back now (locked, denied, no room); absent from older builds. */
  failed?: number;
}

/** What discarding every kept backup did: rows removed, files left in place, offline rows skipped, and failures. */
export interface KeptDiscardAllOutcome {
  discarded: number;
  leftInPlace: number;
  offline: number;
  /** Backups that could not be discarded and are still kept. */
  failed: number;
}

// -- Lyrics --

/** What a lyrics source holds: nothing, untimed text, timed lines, or timed lines with word stamps. */
export type LyricsKind = "none" | "plain" | "synced" | "words";

export type LyricsLineEnding = "lf" | "cr_lf" | "cr";

/** How the source encoding was settled. */
export type LyricsEncodingOrigin = "bom" | "utf8" | "guess" | "forced";

/** One segment of an enhanced line. `time_ms` is null before the first `<mm:ss.xx>` marker. */
export interface LyricsWord {
  time_ms: number | null;
  text: string;
}

/** An ID tag line, `[key:value]`; a `[#...]` comment has the key `#`. */
export interface LyricsTag {
  key: string;
  value: string;
}

/**
 * One line of a lyrics file. `raw` is the line as read and is what an untouched line is written as.
 * `stamps` are file times in ms; display time is stamp minus the document's `offset_ms`.
 */
export interface LyricsLine {
  raw: string;
  stamps: number[];
  words: LyricsWord[];
  text: string;
  tag: LyricsTag | null;
  edited: boolean;
  /** Null when the line ends like the file. */
  ending: LyricsLineEnding | null;
}

export interface LyricsMeta {
  ar: string | null;
  ti: string | null;
  al: string | null;
  by: string | null;
  length: string | null;
  other: LyricsTag[];
}

/** A parsed lyrics file. Mirrors LyricsDoc in lyrics/model.rs. */
export interface LyricsDoc {
  lines: LyricsLine[];
  meta: LyricsMeta;
  offset_ms: number;
  line_ending: LyricsLineEnding;
  final_newline: boolean;
  bom: boolean;
  /** The encoding_rs name of the source encoding ("UTF-8", "windows-1252", "GBK", ...). */
  encoding: string;
  encoding_origin: LyricsEncodingOrigin;
  /** True when decoding replaced malformed bytes, so a save would not give the same text back. */
  malformed: boolean;
  kind: LyricsKind;
}

/** Where lyrics came from: the `.lrc` beside the file or the file's own tags. */
export type LyricsSourceKind = "sidecar" | "tags";

/**
 * One lyrics source of a track. `name` is the sidecar's file name (null for tags), `lang` the ISO 639-2
 * code a tag frame declares. Mirrors LyricsSourceInfo in dto.rs.
 */
export interface LyricsSourceInfo {
  kind: LyricsSourceKind;
  name: string | null;
  lyrics: LyricsKind;
  lang: string | null;
  /** For a tag source, the field the lyrics were read from; absent or null otherwise. */
  field?: { key: string; lang: string | null; desc: string | null; occurrence: number } | null;
}

/**
 * A track's lyrics from `lyrics_for_track`. `doc` and `source` are null when there are none (also for an
 * offline folder, a missing file or a track that is not in the library); `others` are the remaining
 * sources in precedence order; `shared_stem` is true when another audio file in the folder has the same
 * stem and so the same sidecar. The detected encoding is `doc.encoding` and `doc.encoding_origin`.
 * `sidecar_hash` is the hash of the lyrics file's bytes as read, even when `doc` comes from the
 * tags, and null when there is no lyrics file; a save hands it back as the file it expects to
 * replace, whichever source is shown. `source_index` is the shown source's place in the precedence order
 * (`others` holds the rest in that order); absent reads as 0. `sidecar_doc` is the lyrics file's own
 * document when one exists but `doc` comes from another source (the file holds only tag lines, say);
 * absent reads as null. Mirrors LyricsView in dto.rs.
 */
export interface LyricsView {
  doc: LyricsDoc | null;
  source: LyricsSourceInfo | null;
  source_index?: number;
  others: LyricsSourceInfo[];
  shared_stem: boolean;
  editable: boolean;
  sidecar_doc?: LyricsDoc | null;
  sidecar_hash: string | null;
  /** The hash of the shown tag source's bytes; absent or null when no tag source is shown. */
  tag_hash?: string | null;
}

/**
 * A finished lyrics save: the opaque handle its undo is asked with, and whether the text was
 * converted to UTF-8 from the encoding it was read in. Mirrors LyricsSaveResult in dto.rs.
 */
export interface LyricsSaveResult {
  undoHandle: string;
  reencoded: boolean;
  /** Where the save landed; absent reads as the lyrics file only. */
  wrote?: LyricsWritten[];
}

/** Where a lyrics save can land: the .lrc beside the file, or the music file's own tags. */
export type LyricsWritten = "sidecar" | "tags";

/**
 * The files a lyrics save expects to find as the view read them: the .lrc's hash and the shown tag
 * source's hash, each null when there is none.
 */
export interface LyricsSaveExpect {
  sidecarHash: string | null;
  tagHash: string | null;
}

/**
 * Why a lyrics save or its undo was refused, the lead of the rejection string. `off` is the
 * Lyrics files switch, which "Allow and save" turns on; `denied` is a read-only lyrics file or
 * folder;
 * `changed` is a lyrics file other than the one the view read (changed, appeared or gone), or one
 * that no longer holds what the save wrote; `unavailable` is a track outside the library. The
 * others are the TrimFailure kinds, and a busy string passes through as for the trim. `format` is a
 * music file whose format cannot hold lyrics in its tags, and `refused` the write verifier stopping a
 * file it could not prove exact.
 */
export type LyricsWriteFailure = "off" | "format" | Exclude<TrimFailure, "inUse">;
