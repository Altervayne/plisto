// -- Test Imports --
import { describe, expect, it } from "vitest";

// -- Unit Imports --
import {
  deltaWait,
  keepEqualRows,
  mergeDelta,
  mergeRowsById,
  NO_DELTA,
  offlineRootIds,
  orgNeedsReload,
  PACE_AFTER_IDS,
  QUIET_DELTA_INTERVAL_MS,
  sameRow,
  summaryFromSync,
} from "./librarySync";

// -- Type Imports --
import type { TrackRow } from "../types";

const row = (id: number, title = `t${id}`) => ({ id, title }) as unknown as TrackRow;

describe("mergeDelta", () => {
  it("unions ids in arrival order", () => {
    const once = mergeDelta(NO_DELTA, { ids: [3, 1] });
    expect(mergeDelta(once, { ids: [1, 7] })).toEqual({ ids: [3, 1, 7], reload: false });
  });

  it("lets a reload swallow every id, before or after it", () => {
    const reload = mergeDelta({ ids: [1], reload: false }, { reload: true });
    expect(reload).toEqual({ ids: [], reload: true });
    expect(mergeDelta(reload, { ids: [2] })).toEqual({ ids: [], reload: true });
  });
});

describe("mergeRowsById", () => {
  it("replaces rows in place and appends new ids", () => {
    const merged = mergeRowsById([row(1), row(2)], [row(2, "new"), row(5)]);
    expect(merged.map((r) => r.id)).toEqual([1, 2, 5]);
    expect(merged[1]).toMatchObject({ title: "new" });
  });

  it("is idempotent", () => {
    const fresh = [row(2, "new"), row(5)];
    const once = mergeRowsById([row(1), row(2)], fresh);
    expect(mergeRowsById(once, fresh)).toEqual(once);
  });

  it("keeps the reference of every unchanged row, and the list when nothing changed", () => {
    const rows = [row(1), row(2)];
    const merged = mergeRowsById(rows, [row(1), row(2, "new")]);
    expect(merged[0]).toBe(rows[0]);
    expect(merged[1]).not.toBe(rows[1]);
    expect(mergeRowsById(rows, [row(1), row(2)])).toBe(rows);
  });
});

describe("deltaWait", () => {
  it("applies at once outside a session and for a session's first delta", () => {
    expect(deltaWait(1000, 900, false, PACE_AFTER_IDS)).toBe(0);
    expect(deltaWait(1000, null, true, PACE_AFTER_IDS)).toBe(0);
  });

  it("keeps a small session at the backend's cadence", () => {
    expect(deltaWait(3000, 1000, true, PACE_AFTER_IDS - 1)).toBe(0);
  });

  it("paces a large running session to one application per interval", () => {
    expect(deltaWait(3000, 1000, true, PACE_AFTER_IDS)).toBe(QUIET_DELTA_INTERVAL_MS - 2000);
    expect(deltaWait(1000 + QUIET_DELTA_INTERVAL_MS, 1000, true, PACE_AFTER_IDS)).toBe(0);
  });
});

describe("sameRow", () => {
  it("compares fields, and array fields item by item", () => {
    expect(sameRow({ a: 1, g: [1, 2] }, { a: 1, g: [1, 2] })).toBe(true);
    expect(sameRow({ a: 1, g: [1, 2] }, { a: 1, g: [2, 1] })).toBe(false);
    expect(sameRow({ a: 1 }, { a: 1, b: null })).toBe(false);
  });
});

describe("keepEqualRows", () => {
  const key = (r: { id: number }) => r.id;

  it("returns the old list when every row and the order match", () => {
    const prev = [{ id: 1, v: "a" }, { id: 2, v: "b" }];
    expect(keepEqualRows(prev, [{ id: 1, v: "a" }, { id: 2, v: "b" }], key)).toBe(prev);
  });

  it("keeps unchanged rows in the new order and takes changed ones", () => {
    const prev = [{ id: 1, v: "a" }, { id: 2, v: "b" }];
    const next = keepEqualRows(prev, [{ id: 2, v: "b" }, { id: 1, v: "z" }], key);
    expect(next).not.toBe(prev);
    expect(next[0]).toBe(prev[1]);
    expect(next[1]).toEqual({ id: 1, v: "z" });
  });
});

describe("orgNeedsReload", () => {
  const full = (id: number, over: Partial<TrackRow> = {}) =>
    ({ id, source_path: "/m/" + id, missing_at: null, scanned_at: 1, genre_ids: [], ...over }) as TrackRow;
  const filed = new Set([1]);

  it("ignores a filed track whose membership columns did not change", () => {
    expect(orgNeedsReload([full(1)], [full(1, { scanned_at: 2, raw_genre: "x" })], filed)).toBe(false);
  });

  it("reloads when a filed track went missing, came back, or changed a membership column", () => {
    expect(orgNeedsReload([full(1)], [full(1, { missing_at: 5 })], filed)).toBe(true);
    expect(orgNeedsReload([full(1, { missing_at: 5 })], [full(1)], filed)).toBe(true);
    expect(orgNeedsReload([full(1)], [full(1, { raw_title: "t" })], filed)).toBe(true);
    expect(orgNeedsReload([full(1)], [full(1, { genre_ids: [3] })], filed)).toBe(true);
  });

  it("reloads for a filed track new to the list, never for an unfiled one", () => {
    expect(orgNeedsReload([], [full(1)], filed)).toBe(true);
    expect(orgNeedsReload([full(2)], [full(2, { missing_at: 5 })], filed)).toBe(false);
  });
});

describe("summaryFromSync", () => {
  it("maps the session totals and marks them as a sync summary", () => {
    const s = summaryFromSync({
      inserted: 2,
      updated: 1,
      missing: 3,
      returned: 1,
      deferred: 4,
      errors: 1,
      issues: 5,
      new_issues: 2,
      offline_roots: [9],
    });
    expect(s).toMatchObject({
      source: "sync",
      total: 0,
      seen: 0,
      inserted: 2,
      updated: 1,
      removed: 0,
      missing: 3,
      returned: 1,
      deferred: 4,
      errors: 1,
      issues: 5,
      new_issues: 2,
      cancelled: false,
      offline_roots: [9],
    });
  });
});

describe("offlineRootIds", () => {
  it("flags a root the sync reports offline, or the last summary skipped", () => {
    const states = [
      { id: 1, mode: "watching" as const },
      { id: 2, mode: "offline" as const },
      { id: 3, mode: "polling" as const },
    ];
    expect(offlineRootIds(states, [3]).sort()).toEqual([2, 3]);
    expect(offlineRootIds(states, [])).toEqual([2]);
  });
});
