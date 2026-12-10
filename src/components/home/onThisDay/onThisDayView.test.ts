// -- Test Imports --
import { describe, expect, it } from "vitest";

// -- Unit Imports --
import { isEvening, onThisDayView } from "./onThisDayView";

// -- Type Imports --
import type { OnThisDay } from "../../../types";

const at = (y: number, m: number, d: number, h = 0, min = 0) => Math.floor(new Date(y, m - 1, d, h, min).getTime() / 1000);
const TODAY = { year: 2027, month: 12, day: 10 };

const read = (over: Partial<OnThisDay> = {}): OnThisDay => ({
  played: null,
  added: null,
  log_start: at(2026, 9, 12, 9),
  last_reset: null,
  ...over,
});

describe("played a year ago", () => {
  const played = {
    album_id: 7,
    plays: [
      { track_id: 1, played_at: at(2026, 12, 10, 21, 40), started_at: at(2026, 12, 10, 21, 10) },
      { track_id: 2, played_at: at(2026, 12, 10, 23, 30), started_at: null },
    ],
  };

  it("names the album with the span of its plays", () => {
    const view = onThisDayView(read({ played }), TODAY);
    expect(view).toMatchObject({ kind: "played", albumId: 7, fromAt: at(2026, 12, 10, 21, 10), toAt: at(2026, 12, 10, 23, 30), evening: true });
  });

  it("outranks an album filed that day", () => {
    const added = { album_id: 9, created_at: at(2026, 12, 10, 8), same_day: 1 };
    expect(onThisDayView(read({ played, added }), TODAY).kind).toBe("played");
  });

  it("reads a morning listen as day, not evening", () => {
    expect(isEvening(at(2026, 12, 10, 9, 0))).toBe(false);
    expect(isEvening(at(2026, 12, 10, 17, 59))).toBe(false);
    expect(isEvening(at(2026, 12, 10, 18, 0))).toBe(true);
    expect(isEvening(at(2026, 12, 10, 3, 59))).toBe(true);
  });
});

describe("added a year ago", () => {
  it("shows the first album filed when nothing was played", () => {
    const added = { album_id: 9, created_at: at(2026, 12, 10, 8), same_day: 14 };
    expect(onThisDayView(read({ added }), TODAY)).toEqual({ kind: "added", albumId: 9, createdAt: added.created_at, sameDay: 14 });
  });
});

describe("empty", () => {
  it("says when the box starts filling while the log is under a year old", () => {
    const view = onThisDayView(read(), { year: 2026, month: 12, day: 10 });
    expect(view).toEqual({
      kind: "empty",
      reason: "young",
      since: { year: 2026, month: 9, day: 12 },
      startsOn: { year: 2027, month: 9, day: 12 },
    });
  });

  it("starts on the log's first anniversary, not before", () => {
    const view = onThisDayView(read(), { year: 2027, month: 9, day: 11 });
    expect(view).toMatchObject({ reason: "young" });
    expect(onThisDayView(read(), { year: 2027, month: 9, day: 12 })).toMatchObject({ reason: "quiet", startsOn: null });
  });

  it("is a quiet day once the log is older than a year", () => {
    expect(onThisDayView(read(), TODAY)).toMatchObject({ kind: "empty", reason: "quiet" });
  });

  it("dates from the last reset when it is later than the first play", () => {
    const view = onThisDayView(read({ last_reset: at(2027, 3, 3, 10) }), { year: 2027, month: 12, day: 10 });
    expect(view).toMatchObject({ reason: "young", since: { year: 2027, month: 3, day: 3 }, startsOn: { year: 2028, month: 3, day: 3 } });
  });

  it("reads a reset with no plays since as the floor", () => {
    const view = onThisDayView(read({ log_start: null, last_reset: at(2027, 3, 3) }), TODAY);
    expect(view).toMatchObject({ reason: "young", startsOn: { year: 2028, month: 3, day: 3 } });
  });

  it("is young with no date when nothing was ever played", () => {
    expect(onThisDayView(read({ log_start: null }), TODAY)).toEqual({ kind: "empty", reason: "young", since: null, startsOn: null });
  });

  it("carries a first play on 29 February to the 28th a year on", () => {
    const view = onThisDayView(read({ log_start: at(2028, 2, 29, 12) }), { year: 2028, month: 12, day: 1 });
    expect(view).toMatchObject({ startsOn: { year: 2029, month: 2, day: 28 } });
  });
});
