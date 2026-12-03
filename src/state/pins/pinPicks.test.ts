// -- Test Imports --
import { describe, expect, it } from "vitest";

// -- Unit Imports --
import { distinctPicks, planPicks } from "./pinPicks";

// -- Type Imports --
import type { PinItemRow } from "../../types";
import type { PinPick } from "./pinPicks";

const track = (id: number): PinPick => ({ kind: "track", id });
const album = (id: number): PinPick => ({ kind: "album", id });
const row = (id: number, pin_id: number, track_id: number | null, album_id: number | null): PinItemRow => ({
  id,
  pin_id,
  track_id,
  album_id,
  position: id,
});

describe("planPicks", () => {
  const items = [row(1, 1, 10, null), row(2, 1, null, 5), row(3, 2, 11, null)];

  it("takes everything into an empty box", () => {
    expect(planPicks(items, 9, [track(10), album(5)])).toEqual({ missing: [track(10), album(5)], total: 2 });
  });

  it("adds nothing when the box holds the pick", () => {
    expect(planPicks(items, 1, [track(10)])).toEqual({ missing: [], total: 1 });
    expect(planPicks(items, 1, [album(5)])).toEqual({ missing: [], total: 1 });
  });

  it("takes only the missing picks of a mixed selection", () => {
    expect(planPicks(items, 1, [track(10), track(11), album(5)])).toEqual({ missing: [track(11)], total: 3 });
  });

  it("reads a track and an album with the same id as different things", () => {
    expect(planPicks(items, 1, [track(5), album(10)]).missing).toEqual([track(5), album(10)]);
  });

  it("ignores another box's items and repeated picks", () => {
    expect(planPicks(items, 1, [track(11), track(11)])).toEqual({ missing: [track(11)], total: 1 });
    expect(distinctPicks([track(1), track(1), album(1)])).toEqual([track(1), album(1)]);
  });
});
