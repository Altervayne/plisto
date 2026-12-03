// -- Library Imports --
import { describe, expect, it } from "vitest";

// -- Local Imports --
import {
  addReading,
  HOLD_CAP_MS,
  HOLD_MARGIN_MS,
  knownCost,
  mountSlowMark,
  noteSlowStart,
  parseReadings,
  READINGS_KEPT,
  SLOW_START_KEY,
  slowMark,
  type SlowStartDeps,
  type SlowStartReadings,
} from "./slowStart";
import { SLOW_MS } from "./stageMount";

const TRAIN = "com.example.trains/train";
const BOARD = "com.example.trains/circuit-board";

describe("slow-start readings", () => {
  it("keys readings by kind and build", () => {
    let r: SlowStartReadings = {};
    r = addReading(r, TRAIN, "1.0|a|1", 4500);
    r = addReading(r, BOARD, "1.0|a|1", 4300);
    expect(knownCost(r, TRAIN, "1.0|a|1")).toBe(4500);
    expect(knownCost(r, BOARD, "1.0|a|1")).toBe(4300);
    expect(knownCost(r, "com.example.trains/other", "1.0|a|1")).toBeNull();
    expect(knownCost(r, TRAIN, "1.1|b|2")).toBeNull();
  });

  it("takes the max of the last readings, so a warm mount never shortens the cost", () => {
    let r: SlowStartReadings = {};
    for (const ms of [9000, 4800, 5100, 900]) r = addReading(r, TRAIN, "s", ms);
    expect(r[TRAIN]?.ms).toHaveLength(READINGS_KEPT);
    expect(knownCost(r, TRAIN, "s")).toBe(5100);
  });

  it("starts fresh under a new build", () => {
    let r: SlowStartReadings = {};
    r = addReading(r, TRAIN, "old", 5100);
    r = addReading(r, TRAIN, "new", 1200);
    expect(r[TRAIN]).toEqual({ sig: "new", ms: [1200] });
    expect(knownCost(r, TRAIN, "old")).toBeNull();
  });

  it("drops malformed stored entries", () => {
    const raw = JSON.stringify({
      [TRAIN]: { sig: "s", ms: [4500, "x", -1, 5000] },
      [BOARD]: { sig: 3, ms: [4000] },
      bad: null,
    });
    expect(parseReadings(raw)).toEqual({ [TRAIN]: { sig: "s", ms: [4500, 5000] } });
    expect(parseReadings("not json")).toEqual({});
    expect(parseReadings("[1,2]")).toEqual({});
    expect(parseReadings(null)).toEqual({});
  });
});

describe("slowMark", () => {
  it("keeps the plain slow mark with no reading", () => {
    expect(slowMark(null, true)).toBe(SLOW_MS);
  });

  it("holds for the reading plus the margin", () => {
    expect(slowMark(4500, true)).toBe(4500 + HOLD_MARGIN_MS);
  });

  it("caps the hold", () => {
    expect(slowMark(20_000, true)).toBe(HOLD_CAP_MS);
    expect(slowMark(HOLD_CAP_MS - HOLD_MARGIN_MS + 1, true)).toBe(HOLD_CAP_MS);
  });

  it("never falls before the plain slow mark", () => {
    expect(slowMark(500, true)).toBe(SLOW_MS);
  });

  it("keeps the plain slow mark with no outgoing kind", () => {
    expect(slowMark(4500, false)).toBe(SLOW_MS);
  });
});

function memoryStore(): Storage {
  const items = new Map<string, string>();
  return {
    get length() {
      return items.size;
    },
    clear: () => items.clear(),
    getItem: (key) => items.get(key) ?? null,
    key: (i) => [...items.keys()][i] ?? null,
    removeItem: (key) => void items.delete(key),
    setItem: (key, value) => void items.set(key, value),
  };
}

const throwing = {
  getItem: () => {
    throw new Error("denied");
  },
  setItem: () => {
    throw new Error("denied");
  },
} as unknown as Storage;

describe("session recording", () => {
  it("records only the first ready of a kind and build in a session", () => {
    const store = memoryStore();
    const deps: SlowStartDeps = { store: () => store, sig: () => "s1" };
    noteSlowStart("com.example.once", "com.example.once/cold", 4800, deps);
    noteSlowStart("com.example.once", "com.example.once/cold", 600, deps);
    expect(parseReadings(store.getItem(SLOW_START_KEY))["com.example.once/cold"]?.ms).toEqual([4800]);
    expect(mountSlowMark("com.example.once", "com.example.once/cold", true, deps)).toBe(4800 + HOLD_MARGIN_MS);
  });

  it("records again under a new build in the same session", () => {
    const store = memoryStore();
    let sig = "s1";
    const deps: SlowStartDeps = { store: () => store, sig: () => sig };
    noteSlowStart("com.example.rebuilt", "com.example.rebuilt/k", 4000, deps);
    sig = "s2";
    noteSlowStart("com.example.rebuilt", "com.example.rebuilt/k", 5000, deps);
    expect(parseReadings(store.getItem(SLOW_START_KEY))["com.example.rebuilt/k"]).toEqual({ sig: "s2", ms: [5000] });
  });

  it("falls back to the plain slow mark when storage throws or is missing", () => {
    const deps: SlowStartDeps = { store: () => throwing, sig: () => "s1" };
    expect(() => noteSlowStart("com.example.denied", "com.example.denied/k", 4800, deps)).not.toThrow();
    expect(mountSlowMark("com.example.denied", "com.example.denied/k", true, deps)).toBe(SLOW_MS);
    const none: SlowStartDeps = { store: () => null, sig: () => "s1" };
    expect(mountSlowMark("com.example.denied", "com.example.denied/k", true, none)).toBe(SLOW_MS);
  });

  it("keeps the plain slow mark for a plugin that is not listed", () => {
    const store = memoryStore();
    const deps: SlowStartDeps = { store: () => store, sig: () => null };
    noteSlowStart("com.example.gone", "com.example.gone/k", 4800, deps);
    expect(store.getItem(SLOW_START_KEY)).toBeNull();
    expect(mountSlowMark("com.example.gone", "com.example.gone/k", true, deps)).toBe(SLOW_MS);
  });
});
