// -- Test Imports --
import { describe, expect, it } from "vitest";

// -- Unit Imports --
import { boxRows } from "./lyricBoxRows";

// -- Type Imports --
import type { LyricRow, LyricsTimeline } from "./lyricsTimeline";

const row = (text: string, timeMs: number | null, gap = false): LyricRow => ({
  key: `${text}:${timeMs}`,
  line: 0,
  text,
  timeMs,
  gap,
  endMs: null,
});

const timelineOf = (rows: LyricRow[]): LyricsTimeline => ({ rows, times: [], timedRows: [] });

const texts = (rows: LyricRow[]) => rows.map((r) => r.text);

describe("boxRows", () => {
  const song = timelineOf([row("a", 0), row("b", 1), row("c", 2), row("d", 3), row("e", 4), row("f", 5)]);

  it("gives the previous line, the current one and three next-up lines mid-song", () => {
    const r = boxRows(song, 2);
    expect(r.prev?.text).toBe("b");
    expect(r.current?.text).toBe("c");
    expect(texts(r.next)).toEqual(["d", "e", "f"]);
  });

  it("lists the first three lines as next-up before the first line", () => {
    const r = boxRows(song, -1);
    expect(r.prev).toBeNull();
    expect(r.current).toBeNull();
    expect(texts(r.next)).toEqual(["a", "b", "c"]);
  });

  it("has no previous line on the first line", () => {
    expect(boxRows(song, 0).prev).toBeNull();
  });

  it("lists fewer than three next-up lines near the end", () => {
    const r = boxRows(song, 4);
    expect(texts(r.next)).toEqual(["f"]);
    expect(boxRows(song, 5).next).toEqual([]);
  });

  it("skips gaps in the previous and next-up lines", () => {
    const t = timelineOf([row("a", 0), row("", 1, true), row("b", 2), row("", 3, true), row("c", 4), row("d", 5)]);
    const r = boxRows(t, 2);
    expect(r.prev?.text).toBe("a");
    expect(texts(r.next)).toEqual(["c", "d"]);
  });

  it("keeps a gap as the current line", () => {
    const t = timelineOf([row("a", 0), row("", 1, true), row("b", 2)]);
    const r = boxRows(t, 1);
    expect(r.current?.gap).toBe(true);
    expect(r.prev?.text).toBe("a");
    expect(texts(r.next)).toEqual(["b"]);
  });

  it("lists untimed rows like any other", () => {
    const t = timelineOf([row("a", 0), row("loose", null), row("b", 2)]);
    expect(texts(boxRows(t, 0).next)).toEqual(["loose", "b"]);
  });
});
