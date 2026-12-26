// -- Test Imports --
import { describe, expect, it, vi } from "vitest";

// -- Unit Imports --
import {
  addName,
  bareCount,
  changedRows,
  genresAfter,
  isTicked,
  openTab,
  pruneGenres,
  savePayload,
  setTicks,
  shownRows,
  startDraft,
  tabChanged,
  tabCount,
  tally,
  tickRow,
  tickState,
  toggleBare,
  toggleRows,
} from "./genreTicks";
import { dropTicks, leaveTicks, registerLeaveHold } from "./tickLeave";

const HOUSE = 1;
const DUB = 2;
const TECHNO = 3;

const rows = [
  { track_id: 10, genre_ids: [DUB, HOUSE] },
  { track_id: 11, genre_ids: [HOUSE] },
  { track_id: 12, genre_ids: [] as number[] },
  { track_id: 13, genre_ids: [] as number[] },
];
const start = () => startDraft(7, rows, HOUSE);

describe("tabs and counts", () => {
  it("opens the album's genres, the most common first, and any picked one last", () => {
    expect(tally(rows)).toEqual([
      { id: HOUSE, count: 2 },
      { id: DUB, count: 1 },
    ]);
    const draft = openTab(start(), TECHNO);
    expect(draft.tabs).toEqual([HOUSE, DUB, TECHNO]);
    expect(draft.open).toBe(TECHNO);
    expect(tabCount(draft, rows, TECHNO)).toBe(0);
  });

  it("counts the draft and marks only the genres that differ", () => {
    const draft = setTicks(start(), rows, [12], true);
    expect(tabCount(draft, rows, HOUSE)).toBe(3);
    expect(tabChanged(draft, rows, HOUSE)).toBe(true);
    expect(tabChanged(draft, rows, DUB)).toBe(false);
  });
});

describe("changed tracks", () => {
  it("is empty until a tick differs, and again once it is taken back", () => {
    expect(changedRows(start(), rows)).toEqual([]);
    const ticked = setTicks(start(), rows, [12], true);
    expect(changedRows(ticked, rows).map((r) => r.track_id)).toEqual([12]);
    expect(changedRows(setTicks(ticked, rows, [12], false), rows)).toEqual([]);
  });

  it("keeps a track's order and puts an added genre last", () => {
    let draft = setTicks(openTab(start(), TECHNO), rows, [10], true);
    draft = setTicks(draft, rows, [10], false, DUB);
    draft = setTicks(draft, rows, [10], true, DUB);
    expect(genresAfter(draft, rows[0])).toEqual([DUB, HOUSE, TECHNO]);
  });

  it("saves the changed tracks alone, and a typed name only when a track holds it", () => {
    let draft = addName(start(), "Techno");
    draft = addName(draft, "Unused");
    draft = setTicks(draft, rows, [11], true, -1);
    expect(savePayload(draft, rows)).toEqual({
      tracks: [{ track_id: 11, genre_ids: [HOUSE, -1] }],
      newGenres: [{ key: -1, name: "Techno" }],
    });
  });

  it("reads the ticks against the library as it now stands", () => {
    const draft = setTicks(start(), rows, [12], true);
    const moved = [{ track_id: 11, genre_ids: [DUB] }, { track_id: 12, genre_ids: [DUB] }];
    expect(savePayload(draft, moved).tracks).toEqual([{ track_id: 12, genre_ids: [DUB, HOUSE] }]);
  });

  it("forgets a genre that left the vocabulary", () => {
    const draft = setTicks(openTab(start(), TECHNO), rows, [12], true);
    const pruned = pruneGenres(draft, new Set([HOUSE, DUB]));
    expect(pruned.tabs).toEqual([HOUSE, DUB]);
    expect(pruned.open).toBe(HOUSE);
    expect(changedRows(pruned, rows)).toEqual([]);
  });
});

describe("ticking", () => {
  it("ticks a run from the last click with shift, in the clicked row's state", () => {
    let draft = tickRow(openTab(start(), TECHNO), rows, 11, false);
    draft = tickRow(draft, rows, 13, true);
    expect(rows.map((r) => isTicked(draft, r))).toEqual([false, true, true, true]);
    draft = tickRow(draft, rows, 12, true);
    expect(rows.map((r) => isTicked(draft, r))).toEqual([false, true, false, false]);
  });

  it("ticks a disc's rows, mixed counting as not ticked", () => {
    const disc = rows.slice(1, 3);
    expect(tickState(start(), disc)).toBe("mixed");
    const all = toggleRows(start(), rows, disc);
    expect(tickState(all, disc)).toBe(true);
    expect(tickState(toggleRows(all, rows, disc), disc)).toBe(false);
    expect(isTicked(all, rows[0])).toBe(true);
  });

  it("keeps the rows without a genre in view while they are ticked", () => {
    let draft = toggleBare(start(), rows);
    draft = setTicks(draft, rows, [12], true);
    expect(shownRows(draft, rows).map((r) => r.track_id)).toEqual([12, 13]);
    expect(bareCount(draft, rows)).toBe(1);
    expect(shownRows(toggleBare(draft, rows), rows)).toHaveLength(4);
  });
});

describe("leaving", () => {
  it("runs the move unless the draft holds it back", () => {
    const go = vi.fn();
    let held = false;
    const drop = vi.fn();
    registerLeaveHold({ hold: () => held, drop });
    leaveTicks(go);
    held = true;
    leaveTicks(go);
    expect(go).toHaveBeenCalledTimes(1);
    dropTicks();
    expect(drop).toHaveBeenCalledTimes(1);
  });
});
