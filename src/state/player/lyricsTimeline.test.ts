// -- Test Imports --
import { describe, expect, it } from "vitest";

// -- Unit Imports --
import { GAP_DOTS_MS, buildTimeline, lineAt, nextLineIn } from "./lyricsTimeline";

// -- Type Imports --
import type { LyricsDoc, LyricsLine } from "../../types";

const line = (text: string, stamps: number[] = []): LyricsLine => ({
  raw: text,
  stamps,
  words: [],
  text,
  tag: null,
  edited: false,
  ending: null,
});

const tagLine = (key: string, value: string): LyricsLine => ({
  ...line(`[${key}:${value}]`),
  text: "",
  tag: { key, value },
});

const doc = (lines: LyricsLine[], offset_ms = 0): LyricsDoc => ({
  lines,
  meta: { ar: null, ti: null, al: null, by: null, length: null, other: [] },
  offset_ms,
  line_ending: "lf",
  final_newline: true,
  bom: false,
  encoding: "UTF-8",
  encoding_origin: "utf8",
  malformed: false,
  kind: "synced",
});

const texts = (d: LyricsDoc) => buildTimeline(d).rows.map((r) => r.text);

describe("buildTimeline", () => {
  it("sorts unsorted lines by time", () => {
    const d = doc([line("c", [30000]), line("a", [10000]), line("b", [20000])]);
    expect(texts(d)).toEqual(["a", "b", "c"]);
    expect(buildTimeline(d).times).toEqual([10000, 20000, 30000]);
  });

  it("expands a multi-stamp line to one row per stamp", () => {
    const d = doc([line("verse", [5000]), line("chorus", [10000, 30000]), line("bridge", [20000])]);
    expect(texts(d)).toEqual(["verse", "chorus", "bridge", "chorus"]);
    const keys = buildTimeline(d).rows.map((r) => r.key);
    expect(new Set(keys).size).toBe(keys.length);
  });

  it("applies the offset: a positive one shows lines earlier", () => {
    const d = doc([line("a", [10000]), line("b", [20000])], 500);
    expect(buildTimeline(d).times).toEqual([9500, 19500]);
  });

  it("leaves tag lines and blank unstamped lines out", () => {
    const d = doc([tagLine("ti", "Paper Lanterns"), line("a", [1000]), line(""), line("b", [2000])]);
    expect(texts(d)).toEqual(["a", "b"]);
  });

  it("shows an unstamped line after the line it follows in the file, with no time", () => {
    const d = doc([line("b", [20000]), line("untimed"), line("a", [10000])]);
    const { rows, times } = buildTimeline(d);
    expect(rows.map((r) => r.text)).toEqual(["a", "b", "untimed"]);
    expect(rows[2].timeMs).toBeNull();
    expect(times).toEqual([10000, 20000]);
  });

  it("marks a timed empty line as a gap", () => {
    const d = doc([line("a", [1000]), line("", [5000]), line("b", [9000])]);
    expect(buildTimeline(d).rows.map((r) => r.gap)).toEqual([false, true, false]);
  });
});

describe("line ends and pauses", () => {
  it("ends a line at the gap right after it", () => {
    const { rows } = buildTimeline(doc([line("a", [1000]), line("", [2000]), line("b", [9000])]));
    expect(rows.map((r) => [r.text, r.endMs])).toEqual([
      ["a", 2000],
      ["", null],
      ["b", null],
    ]);
  });

  it("drops a pause shorter than the threshold from rows, times and timed rows", () => {
    const t = buildTimeline(doc([line("a", [1000]), line("", [2000]), line("b", [2000 + GAP_DOTS_MS - 10])]));
    expect(t.rows.map((r) => r.text)).toEqual(["a", "b"]);
    expect(t.rows[0].endMs).toBe(2000);
    expect(t.times).toEqual([1000, 2000 + GAP_DOTS_MS - 10]);
    expect(t.timedRows).toEqual([0, 1]);
  });

  it("keeps a pause of exactly the threshold, and a trailing one", () => {
    const exact = buildTimeline(doc([line("a", [1000]), line("", [2000]), line("b", [2000 + GAP_DOTS_MS])]));
    expect(exact.rows.map((r) => r.gap)).toEqual([false, true, false]);
    const trailing = buildTimeline(doc([line("a", [1000]), line("", [2000])]));
    expect(trailing.rows.map((r) => r.gap)).toEqual([false, true]);
    expect(trailing.rows[0].endMs).toBe(2000);
  });

  it("keeps the ended line current through a short pause, the gap row through a long one", () => {
    const short = buildTimeline(doc([line("a", [1000]), line("", [2000]), line("b", [3500])]));
    expect(short.rows[lineAt(short, 2500)].text).toBe("a");
    const long = buildTimeline(doc([line("a", [1000]), line("", [2000]), line("b", [8000])]));
    expect(long.rows[lineAt(long, 2500)].gap).toBe(true);
  });

  it("ends no line with a gap after an untimed line or at the line time, nor with a second blank", () => {
    const after = buildTimeline(doc([line("a", [1000]), line("loose"), line("", [2000]), line("b", [9000])]));
    expect(after.rows.map((r) => r.endMs)).toEqual([null, null, null, null]);
    const same = buildTimeline(doc([line("a", [1000]), line("", [1000]), line("b", [9000])]));
    expect(same.rows[0].endMs).toBeNull();
    const twice = buildTimeline(doc([line("a", [1000]), line("", [2000]), line("", [6000]), line("b", [9500])]));
    expect(twice.rows.map((r) => [r.text, r.endMs])).toEqual([
      ["a", 2000],
      ["", null],
      ["", null],
      ["b", null],
    ]);
  });

  it("ends no line with a blank of several stamps, nor a line of several stamps", () => {
    const multiGap = buildTimeline(doc([line("a", [10000]), line("", [12000, 70000]), line("b", [20000]), line("c", [72000])]));
    expect(multiGap.rows.every((r) => r.endMs == null)).toBe(true);
    const multiLine = buildTimeline(doc([line("a", [1000, 30000]), line("", [2000]), line("b", [9000])]));
    expect(multiLine.rows.every((r) => r.endMs == null)).toBe(true);
  });

  it("counts a whitespace-only timed line as a gap", () => {
    const { rows } = buildTimeline(doc([line("a", [1000]), line("  ", [2000]), line("b", [9000])]));
    expect(rows[0].endMs).toBe(2000);
    expect(rows[1].gap).toBe(true);
  });
});

describe("lineAt", () => {
  const d = doc([
    line("bridge", [20000]),
    line("chorus", [10000, 30000]),
    line("untimed"),
    line("verse", [5000]),
  ]);
  const timeline = buildTimeline(d);
  const at = (ms: number) => {
    const row = lineAt(timeline, ms);
    return row < 0 ? null : timeline.rows[row].text;
  };

  it("finds the last timed row at or before the position", () => {
    // Display order: verse 5, chorus 10, untimed (after the chorus it follows), bridge 20, chorus 30.
    expect(at(4999)).toBeNull();
    expect(at(5000)).toBe("verse");
    expect(at(12000)).toBe("chorus");
    expect(at(20000)).toBe("bridge");
    expect(at(31000)).toBe("chorus");
    expect(lineAt(timeline, 31000)).toBe(4);
    expect(lineAt(timeline, 15000)).toBe(1);
  });

  it("never lands on an unstamped row", () => {
    for (let ms = 0; ms < 40000; ms += 500) {
      const row = lineAt(timeline, ms);
      if (row >= 0) expect(timeline.rows[row].timeMs).not.toBeNull();
    }
  });

  it("gives the wait until the next line, and null after the last", () => {
    expect(nextLineIn(timeline, 0)).toBe(5000);
    expect(nextLineIn(timeline, 12000)).toBe(8000);
    expect(nextLineIn(timeline, 30000)).toBeNull();
  });
});
