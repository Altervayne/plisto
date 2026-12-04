/*
 * The pure rules behind the background library sync on the frontend: merging fetched rows into the
 * track list by id, folding delta payloads into one pending set, pacing their application while a
 * session runs, deciding when the organization must reload, and reading a session's totals as a scan
 * summary. Merges keep the old reference of every row that did not change, so memoised views skip it.
 * Kept free of the store so each rule is tested on its own.
 */

// -- Type Imports --
import type {
  LibraryDelta,
  LibrarySyncSummary,
  RootWatchState,
  ScanSummary,
  TrackRow,
} from "../types";

/** Where a summary came from: a blocking scan's own result, or a background session's totals. */
export type SummarySource = "blocking" | "sync";

/** A scan summary tagged with its origin, since the two read differently on the summary line. */
export type LibrarySummary = ScanSummary & {
  source: SummarySource;
  /** Issues new to a background session; a blocking scan leaves it unset. */
  new_issues?: number;
};

/** The deltas gathered but not yet applied: row ids to fetch, or a full reload. */
export interface PendingDelta {
  ids: number[];
  reload: boolean;
}

export const NO_DELTA: PendingDelta = { ids: [], reload: false };

/** Folds one `library:delta` payload into the pending set. A reload swallows the ids it would refetch. */
export function mergeDelta(pending: PendingDelta, delta: LibraryDelta): PendingDelta {
  if ("reload" in delta || pending.reload) return { ids: [], reload: true };
  const seen = new Set(pending.ids);
  const ids = [...pending.ids];
  for (const id of delta.ids) {
    if (!seen.has(id)) {
      seen.add(id);
      ids.push(id);
    }
  }
  return { ids, reload: false };
}

/** The shortest gap between two delta applications once a quiet session is paced. */
export const QUIET_DELTA_INTERVAL_MS = 8000;

/**
 * How many ids a session applies before its deltas are paced. A watcher session for a few albums stays
 * under it and keeps the backend's own cadence; a pass re-reading the library crosses it in its first
 * flushes, which is where each application starts to cost a visible hitch.
 */
export const PACE_AFTER_IDS = 500;

/**
 * How long a delta waits before it applies: nothing outside a quiet session, for its first delta, or
 * while it has applied fewer than PACE_AFTER_IDS ids; else the rest of the interval since the last
 * application.
 */
export function deltaWait(
  now: number,
  lastApplied: number | null,
  sessionRunning: boolean,
  appliedIds: number,
): number {
  if (!sessionRunning || lastApplied == null || appliedIds < PACE_AFTER_IDS) return 0;
  return Math.max(0, lastApplied + QUIET_DELTA_INTERVAL_MS - now);
}

/** Two plain rows are equal when every field is; an array field compares element by element. */
export function sameRow(a: object, b: object): boolean {
  const ra = a as Record<string, unknown>;
  const rb = b as Record<string, unknown>;
  let fields = 0;
  for (const key in ra) {
    fields += 1;
    const x = ra[key];
    const y = rb[key];
    if (x === y) continue;
    if (!Array.isArray(x) || !Array.isArray(y) || x.length !== y.length) return false;
    for (let i = 0; i < x.length; i++) if (x[i] !== y[i]) return false;
  }
  return fields === Object.keys(rb).length;
}

/**
 * `next` with each row equal to its `prev` namesake swapped for the old reference, or `prev` itself
 * when nothing differs, order included. A reload of unchanged rows then re-renders nothing.
 */
export function keepEqualRows<T extends object>(
  prev: T[],
  next: T[],
  keyOf: (row: T) => string | number,
): T[] {
  if (prev.length === 0) return next;
  const byKey = new Map(prev.map((r) => [keyOf(r), r]));
  let same = prev.length === next.length;
  const kept = next.map((row, i) => {
    const old = byKey.get(keyOf(row));
    const pick = old !== undefined && sameRow(old, row) ? old : row;
    if (pick !== prev[i]) same = false;
    return pick;
  });
  return same ? prev : kept;
}

/**
 * The track list with `fresh` rows in place: a row whose id is already listed replaces it where it
 * stands, a new id is appended. An unchanged row keeps its reference, and the list itself is returned
 * when nothing changed, so applying the same rows again gives the same list.
 */
export function mergeRowsById(rows: TrackRow[], fresh: TrackRow[]): TrackRow[] {
  if (fresh.length === 0) return rows;
  const byId = new Map(fresh.map((r) => [r.id, r]));
  let changed = false;
  const merged = rows.map((r) => {
    const next = byId.get(r.id);
    if (!next) return r;
    byId.delete(r.id);
    if (sameRow(r, next)) return r;
    changed = true;
    return next;
  });
  for (const r of byId.values()) {
    merged.push(r);
    changed = true;
  }
  return changed ? merged : rows;
}

// The track columns the organization snapshot carries for a filed track. Size and mtime stand in for
// the embedded-art flag, which the track rows do not carry.
const ORG_FIELDS = [
  "source_path",
  "filename",
  "duration_secs",
  "raw_title",
  "raw_artist",
  "raw_disc_no",
  "title_edit",
  "artist_edit",
  "disc_edit",
  "missing_at",
  "size_bytes",
  "mtime",
] as const satisfies readonly (keyof TrackRow)[];

/**
 * Whether the organization must reload for `fresh` rows replacing `before`: a filed track that is new
 * to the list, or whose membership columns or genres changed. Unfiled tracks never touch it.
 */
export function orgNeedsReload(before: TrackRow[], fresh: TrackRow[], filed: Set<number>): boolean {
  const changed = fresh.filter((r) => filed.has(r.id));
  if (changed.length === 0) return false;
  const ids = new Set(changed.map((r) => r.id));
  const old = new Map<number, TrackRow>();
  for (const r of before) if (ids.has(r.id)) old.set(r.id, r);
  return changed.some((r) => {
    const prev = old.get(r.id);
    if (!prev) return true;
    if (prev === r) return false;
    if (ORG_FIELDS.some((f) => prev[f] !== r[f])) return true;
    return !sameRow({ g: prev.genre_ids }, { g: r.genre_ids });
  });
}

/**
 * A background session's totals as a summary. A session walks only what changed, so it carries no
 * library-wide file counts, and it never removes rows.
 */
export function summaryFromSync(s: LibrarySyncSummary): LibrarySummary {
  return {
    source: "sync",
    total: 0,
    seen: 0,
    inserted: s.inserted,
    updated: s.updated,
    skipped: 0,
    removed: 0,
    missing: s.missing,
    returned: s.returned,
    errors: s.errors,
    issues: s.issues,
    new_issues: s.new_issues,
    cancelled: false,
    offline_roots: s.offline_roots,
    deferred: s.deferred,
  };
}

/** The roots to flag offline: the ones the sync reports unreachable now, plus the last summary's. */
export function offlineRootIds(states: RootWatchState[], lastSummary: number[]): number[] {
  const ids = new Set(lastSummary);
  for (const s of states) if (s.mode === "offline") ids.add(s.id);
  return [...ids];
}
