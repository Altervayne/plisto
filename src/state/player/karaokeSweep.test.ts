// -- Test Imports --
import { describe, expect, it } from "vitest";

// -- Unit Imports --
import { buildSweep, LAST_LINE_MS, sweepOfRow, sweepProgress } from "./karaokeSweep";
import { buildTimeline } from "./lyricsTimeline";

// -- Type Imports --
import type { LyricsDoc, LyricsLine, LyricsWord } from "../../types";

const line = (text: string, stamps: number[], words: LyricsWord[] = []): LyricsLine => ({
  raw: text,
  stamps,
  words,
  text,
  tag: null,
  edited: false,
  ending: null,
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

describe("buildSweep from word stamps", () => {
  const words: LyricsWord[] = [
    { time_ms: 1000, text: "Hold " },
    { time_ms: 1500, text: "on " },
    { time_ms: 3000, text: "tight" },
  ];

  it("fills each word from its own stamp to the next, the last to the next line", () => {
    const sweep = buildSweep(line("Hold on tight", [1000], words), 1000, 5000, 0);
    expect(sweep.map((w) => [w.from, w.to])).toEqual([
      [1000, 1500],
      [1500, 3000],
      [3000, 5000],
    ]);
    expect(sweep.map((w) => w.text)).toEqual(["Hold ", "on ", "tight"]);
  });

  it("ends the last word at a closing marker", () => {
    const closed = [...words, { time_ms: 3800, text: "" }];
    const sweep = buildSweep(line("Hold on tight", [1000], closed), 1000, 5000, 0);
    expect(sweep[2]).toMatchObject({ from: 3000, to: 3800 });
    expect(sweep).toHaveLength(3);
  });

  it("ends a word at an empty marker after it, as at a marker before a space", () => {
    const ended: LyricsWord[] = [
      { time_ms: 1000, text: "one" },
      { time_ms: 1400, text: "" },
      { time_ms: 1600, text: " two" },
    ];
    const sweep = buildSweep(line("one two", [1000], ended), 1000, 5000, 0);
    expect(sweep.map((w) => [w.text, w.from, w.to])).toEqual([
      ["one", 1000, 1400],
      ["", 1400, 1600],
      [" two", 1600, 5000],
    ]);
  });

  it("applies the file offset to the word stamps", () => {
    const sweep = buildSweep(line("Hold on tight", [1000], words), 900, 5000, 100);
    expect(sweep[0].from).toBe(900);
    expect(sweep[1].from).toBe(1400);
  });

  it("shifts the words of a repeated line with the stamp it shows at", () => {
    const sweep = buildSweep(line("Hold on tight", [1000, 9000], words), 9000, 12000, 0);
    expect(sweep[0].from).toBe(9000);
    expect(sweep[1].from).toBe(9500);
  });

  it("spreads an unstamped word by characters between its stamped neighbours", () => {
    const mixed: LyricsWord[] = [
      { time_ms: 1000, text: "ab " },
      { time_ms: null, text: "cd " },
      { time_ms: null, text: "ef " },
      { time_ms: 4000, text: "gh" },
    ];
    const sweep = buildSweep(line("ab cd ef gh", [1000], mixed), 1000, 6000, 0);
    expect(sweep.map((w) => w.from)).toEqual([1000, 2000, 3000, 4000]);
    expect(sweep[2].to).toBe(4000);
  });

  it("starts a leading unstamped word at the line start", () => {
    const lead: LyricsWord[] = [
      { time_ms: null, text: "oh " },
      { time_ms: 2000, text: "yes" },
    ];
    const sweep = buildSweep(line("oh yes", [1000], lead), 1000, 4000, 0);
    expect(sweep[0]).toMatchObject({ from: 1000, to: 2000 });
  });

  it("never lets a word start before the one ahead of it", () => {
    const back: LyricsWord[] = [
      { time_ms: 3000, text: "a " },
      { time_ms: 2000, text: "b" },
    ];
    const sweep = buildSweep(line("a b", [1000], back), 1000, 5000, 0);
    expect(sweep[1].from).toBeGreaterThanOrEqual(sweep[0].from);
    expect(sweep[1].to).toBeGreaterThanOrEqual(sweep[1].from);
  });
});

describe("buildSweep without word stamps", () => {
  it("spreads the line from its stamp to the next by characters", () => {
    const sweep = buildSweep(line("aa bbbb", [1000]), 1000, 3000, 0);
    expect(sweep.map((w) => w.text)).toEqual(["aa ", "bbbb"]);
    // Three characters of seven fall to the first word.
    expect(sweep[0].from).toBe(1000);
    expect(sweep[0].to).toBeCloseTo(1000 + (2000 * 3) / 7);
    expect(sweep[1].to).toBe(3000);
  });

  it("gives the last line, with no next stamp, a fixed span", () => {
    const sweep = buildSweep(line("the end", [9000]), 9000, null, 0);
    expect(sweep[sweep.length - 1].to).toBe(9000 + LAST_LINE_MS);
  });

  it("has no words for an empty line", () => {
    expect(buildSweep(line("", [1000]), 1000, 2000, 0)).toEqual([]);
  });
});

describe("sweepOfRow", () => {
  const d = doc([line("one two", [1000]), line("", [3000]), line("last", [7000])]);
  const timeline = buildTimeline(d);

  it("ends a line at the next timed row", () => {
    expect(sweepOfRow(d, timeline, 0)[1].to).toBe(3000);
  });

  it("gives a gap and an out-of-range row no words", () => {
    expect(sweepOfRow(d, timeline, 1)).toEqual([]);
    expect(sweepOfRow(d, timeline, -1)).toEqual([]);
  });

  it("gives the last row the fixed span", () => {
    expect(sweepOfRow(d, timeline, 2)[0].to).toBe(7000 + LAST_LINE_MS);
  });

  it("ends a line at its end through a short pause, which is no row", () => {
    const short = doc([line("one two", [1000]), line("", [2500]), line("next", [4000])]);
    const shortTimeline = buildTimeline(short);
    expect(shortTimeline.rows.map((r) => r.text)).toEqual(["one two", "next"]);
    expect(sweepOfRow(short, shortTimeline, 0)[1].to).toBe(2500);
  });

  it("lets a closing word marker end the line before its end", () => {
    const words: LyricsWord[] = [
      { time_ms: 1000, text: "one " },
      { time_ms: 1500, text: "two" },
      { time_ms: 2000, text: "" },
    ];
    const closed = doc([line("one two", [1000], words), line("", [2500]), line("next", [4000])]);
    expect(sweepOfRow(closed, buildTimeline(closed), 0)[1].to).toBe(2000);
  });
});

describe("sweepProgress", () => {
  const sweep = buildSweep(line("aa bb", [1000]), 1000, 2000, 0);

  it("is 0 before the line, partial inside and 1 after", () => {
    expect(sweepProgress(sweep, 500, false)).toEqual([0, 0]);
    const mid = sweepProgress(sweep, 1300, false);
    expect(mid[0]).toBeGreaterThan(0);
    expect(mid[0]).toBeLessThan(1);
    expect(mid[1]).toBe(0);
    expect(sweepProgress(sweep, 2500, false)).toEqual([1, 1]);
  });

  it("fills every word under reduced motion", () => {
    expect(sweepProgress(sweep, 0, true)).toEqual([1, 1]);
  });

  it("steps a zero-length word", () => {
    const flat = [{ text: "x", from: 1000, to: 1000 }];
    expect(sweepProgress(flat, 999, false)).toEqual([0]);
    expect(sweepProgress(flat, 1000, false)).toEqual([1]);
  });
});
