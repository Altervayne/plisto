/*
 * Export notes for the cards in view, read in batches. One read costs about the same for one group as for
 * hundreds, so the groups that come into view gather for a short debounce and go out in one call, with at
 * most one call in flight; groups that arrive meanwhile wait for the next. A group is read again only when
 * its keeper or albums change, and a result for a request no longer wanted is dropped. A failed read is
 * tried once more after a short backoff, then left quietly empty.
 */

// -- Type Imports --
import type { AlbumMergeExportLine, AlbumMergeExportNote, AlbumMergeRequest } from "../../types";

/** How long the gathering waits after the last group came into view. */
export const NOTE_DEBOUNCE_MS = 300;

/** How long a failed read waits before its one retry. */
export const NOTE_RETRY_MS = 5000;

/** Reads per note key, the first included. */
const MAX_ATTEMPTS = 2;

const NO_LINES: AlbumMergeExportLine[] = [];

/** What an export note depends on: the keeper and the albums merged into it, in any order. */
export function exportNoteKey(request: AlbumMergeRequest): string {
  return `${request.keeper_id}|${[...request.twin_ids].sort((a, b) => a - b).join(",")}`;
}

export class NoteBatcher {
  // Per group key: the note key it wants now, and the request waiting for the next call.
  private wanted = new Map<string, string>();
  private queued = new Map<string, AlbumMergeRequest>();
  // Lines per note key, kept so a keeper switched back reads with no call.
  private notes = new Map<string, AlbumMergeExportLine[]>();
  private attempts = new Map<string, number>();
  private timer: ReturnType<typeof setTimeout> | null = null;
  private retries = new Set<ReturnType<typeof setTimeout>>();
  private inFlight = false;
  private disposed = false;
  private listeners = new Set<() => void>();

  constructor(
    private send: (requests: AlbumMergeRequest[]) => Promise<AlbumMergeExportNote[]>,
    private delayMs = NOTE_DEBOUNCE_MS,
  ) {}

  /** Asks for a group's note. A request whose key the group already wants is a no-op. */
  want(groupKey: string, request: AlbumMergeRequest): void {
    const key = exportNoteKey(request);
    if (this.wanted.get(groupKey) === key) return;
    this.wanted.set(groupKey, key);
    if (this.notes.has(key)) {
      this.queued.delete(groupKey);
      this.emit();
      return;
    }
    // One request per group, so a batch never names an album twice.
    this.queued.set(groupKey, request);
    this.schedule();
  }

  /** Stops every timer and ignores a call still in flight; the sheet calls it as it closes. */
  dispose(): void {
    this.disposed = true;
    if (this.timer != null) clearTimeout(this.timer);
    this.timer = null;
    this.retries.forEach((retry) => clearTimeout(retry));
    this.retries.clear();
    this.queued.clear();
    this.listeners.clear();
  }

  /** Forgets a group whose card left the sheet. */
  release(groupKey: string): void {
    this.wanted.delete(groupKey);
    this.queued.delete(groupKey);
  }

  /** The group's note lines for the key it wants now; empty until they land or when the read failed. */
  linesFor(groupKey: string): AlbumMergeExportLine[] {
    const key = this.wanted.get(groupKey);
    return (key != null ? this.notes.get(key) : undefined) ?? NO_LINES;
  }

  subscribe = (listener: () => void): (() => void) => {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  };

  private emit(): void {
    this.listeners.forEach((listener) => listener());
  }

  // Restarts the debounce; while a call is in flight the next one waits for it to settle.
  private schedule(): void {
    if (this.inFlight || this.disposed) return;
    if (this.timer != null) clearTimeout(this.timer);
    this.timer = setTimeout(() => void this.flush(), this.delayMs);
  }

  private async flush(): Promise<void> {
    this.timer = null;
    if (this.inFlight || this.queued.size === 0) return;
    const batch = [...this.queued];
    this.queued.clear();
    this.inFlight = true;
    for (const [, request] of batch) {
      const key = exportNoteKey(request);
      this.attempts.set(key, (this.attempts.get(key) ?? 0) + 1);
    }
    try {
      const notes = await this.send(batch.map(([, request]) => request));
      if (this.disposed) return;
      const byKeeper = new Map(notes.map((note) => [note.keeper_id, note.lines]));
      for (const [groupKey, request] of batch) {
        const key = exportNoteKey(request);
        if (this.wanted.get(groupKey) !== key) continue;
        this.notes.set(key, byKeeper.get(request.keeper_id) ?? NO_LINES);
      }
      this.emit();
    } catch {
      // A failed read leaves the notes empty; Merge never waits on them.
      if (!this.disposed) this.retryLater(batch);
    } finally {
      this.inFlight = false;
      if (this.queued.size > 0) this.schedule();
    }
  }

  // Queues the failed requests still wanted and short of their attempts once the backoff has passed.
  private retryLater(batch: [string, AlbumMergeRequest][]): void {
    const again = batch.filter(([, request]) => (this.attempts.get(exportNoteKey(request)) ?? 0) < MAX_ATTEMPTS);
    if (again.length === 0) return;
    const retry = setTimeout(() => {
      this.retries.delete(retry);
      for (const [groupKey, request] of again) {
        if (this.wanted.get(groupKey) === exportNoteKey(request)) this.queued.set(groupKey, request);
      }
      if (this.queued.size > 0) this.schedule();
    }, NOTE_RETRY_MS);
    this.retries.add(retry);
  }
}
