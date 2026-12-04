// -- Test Imports --
import { describe, expect, it } from "vitest";

// -- Unit Imports --
import { boxSlots } from "./lyricBoxRows";

// -- Type Imports --
import type { LyricRow, LyricsTimeline } from "./lyricsTimeline";
import type { BoxSlot } from "./lyricBoxRows";

const row = (text: string, timeMs: number | null, gap = false): LyricRow => ({
  key: `${text}:${timeMs}`,
  line: 0,
  text,
  timeMs,
  gap,
  endMs: null,
});

const timelineOf = (rows: LyricRow[]): LyricsTimeline => ({ rows, times: [], timedRows: [] });

// Each slot as "role:text", to read a window at a glance.
const view = (t: LyricsTimeline, slots: BoxSlot[]) => slots.map((s) => `${s.role}:${t.rows[s.row].text || "~"}`);

describe("boxSlots", () => {
  const song = timelineOf(["a", "b", "c", "d", "e", "f", "g", "h"].map((x, i) => row(x, i)));

  it("gives the previous line, the current one, three next-up lines and the unseen rows either side", () => {
    expect(view(song, boxSlots(song, 3))).toEqual([
      "gone:b",
      "prev:c",
      "current:d",
      "next1:e",
      "next2:f",
      "next3:g",
      "coming:h",
    ]);
  });

  it("moves every row up one role on a one-step advance", () => {
    const before = new Map(boxSlots(song, 2).map((s) => [s.row, s.role]));
    const after = new Map(boxSlots(song, 3).map((s) => [s.row, s.role]));
    expect([...after].filter(([r]) => before.has(r))).toEqual([
      [1, "gone"],
      [2, "prev"],
      [3, "current"],
      [4, "next1"],
      [5, "next2"],
      [6, "next3"],
    ]);
    expect(before.get(3)).toBe("next1");
    expect(before.get(6)).toBe("coming");
  });

  it("lists the first lines as next-up before the first line", () => {
    expect(view(song, boxSlots(song, -1))).toEqual(["next1:a", "next2:b", "next3:c", "coming:d"]);
  });

  it("has no previous line on the first line", () => {
    expect(view(song, boxSlots(song, 0))).toEqual(["current:a", "next1:b", "next2:c", "next3:d", "coming:e"]);
  });

  it("runs out of next-up lines at the end of the song", () => {
    expect(view(song, boxSlots(song, 6))).toEqual(["gone:e", "prev:f", "current:g", "next1:h"]);
    expect(view(song, boxSlots(song, 7))).toEqual(["gone:f", "prev:g", "current:h"]);
  });

  it("skips gaps in every role but the current line", () => {
    const t = timelineOf([
      row("a", 0),
      row("", 1, true),
      row("b", 2),
      row("c", 3),
      row("", 4, true),
      row("d", 5),
      row("e", 6),
      row("f", 7),
    ]);
    expect(view(t, boxSlots(t, 3))).toEqual(["gone:a", "prev:b", "current:c", "idle:~", "next1:d", "next2:e", "next3:f"]);
  });

  it("keeps a gap as the current line and the gaps beside it unseen in its place", () => {
    const t = timelineOf([row("a", 0), row("", 1, true), row("b", 2), row("c", 3)]);
    expect(view(t, boxSlots(t, 0))).toEqual(["current:a", "idle:~", "next1:b", "next2:c"]);
    expect(view(t, boxSlots(t, 1))).toEqual(["prev:a", "current:~", "next1:b", "next2:c"]);
    expect(view(t, boxSlots(t, 2))).toEqual(["prev:a", "idle:~", "current:b", "next1:c"]);
  });

  it("holds an opening gap unseen before the first line", () => {
    const t = timelineOf([row("", 0, true), row("a", 1)]);
    expect(view(t, boxSlots(t, -1))).toEqual(["idle:~", "next1:a"]);
  });

  it("gives each row one role", () => {
    const t = timelineOf([row("a", 0), row("", 1, true), row("b", 2), row("", 3, true), row("c", 4)]);
    for (let r = -1; r < t.rows.length; r++) {
      const rows = boxSlots(t, r).map((s) => s.row);
      expect(new Set(rows).size).toBe(rows.length);
    }
  });

  it("lists untimed rows like any other", () => {
    const t = timelineOf([row("a", 0), row("loose", null), row("b", 2)]);
    expect(view(t, boxSlots(t, 0))).toEqual(["current:a", "next1:loose", "next2:b"]);
  });
});
