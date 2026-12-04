// -- Test Imports --
import { describe, expect, it } from "vitest";

// -- Unit Imports --
import {
  PREROLL_MS,
  WORD_MIN_MS,
  endWordBefore,
  pendingEndBefore,
  fits,
  keepSeeds,
  lineEndMs,
  loopOf,
  seedsOf,
  setBoundary,
  stampLineEnd,
  stampWord,
  untimedWords,
  heldSplitsOf,
  wordRows,
} from "./wordTiming";
import { stampLine, timingRows } from "./timing";
import { draftOf, editText, isDirty, newDoc, rowLines, toDoc, undo } from "../../lib/lyrics/draftModel";
import { unitsOf } from "../../lib/lyrics/wordMarks";
import { buildSweep } from "../player/karaokeSweep";

// -- Type Imports --
import type { DraftModel } from "../../lib/lyrics/draftModel";
import type { LyricsDoc, LyricsLine, LyricsWord } from "../../types";

function lyric(text: string, stamps: number[] = [], words: LyricsWord[] = []): LyricsLine {
  return { raw: `raw:${text}`, stamps, words, text, tag: null, edited: false, ending: null };
}

function doc(lines: LyricsLine[], offsetMs = 0): LyricsDoc {
  return { ...newDoc(), lines, offset_ms: offsetMs, kind: "synced" };
}

// Harbour Lights after its line pass: three timed lines, a gap, and a line after it.
const HARBOUR = (offsetMs = 0) =>
  draftOf(
    doc(
      [
        lyric("Harbour lights are coming on", [18_200]),
        lyric("someone hums a half-remembered song", [23_500]),
        lyric("", [28_800]),
        lyric("home", [33_000]),
      ],
      offsetMs,
    ),
  );

const rowAt = (m: DraftModel, i: number) => wordRows(m)[i];
const last = <T,>(items: readonly T[]): T | undefined => items[items.length - 1];
const unitsAt = (m: DraftModel, i: number) => unitsOf(rowAt(m, i).line);
const startsAt = (m: DraftModel, i: number) => unitsAt(m, i).map((u) => u.startMs);

// Taps Enter for each time in `times`, word after word, from the line's first word.
function tap(m: DraftModel, i: number, times: number[]): DraftModel {
  return times.reduce((acc, ms, j) => stampWord(acc, rowAt(acc, i), unitsAt(acc, i), j, ms) ?? acc, m);
}

describe("the Words pass lines", () => {
  it("are the timed lines with text, each ending at the next stamp in the song", () => {
    const rows = wordRows(HARBOUR());
    expect(rows.map((r) => r.line.text)).toEqual([
      "Harbour lights are coming on",
      "someone hums a half-remembered song",
      "home",
    ]);
    // The gap's stamp ends the line before it.
    expect(rows.map((r) => r.nextMs)).toEqual([23_500, 28_800, null]);
  });

  it("loop from a second before the line to its end", () => {
    const m = HARBOUR();
    expect(loopOf(rowAt(m, 0), unitsAt(m, 0))).toEqual({ fromMs: 18_200 - PREROLL_MS, toMs: 23_500 });
  });

  it("stop a line at its end, the blank timed line after it", () => {
    const m = HARBOUR();
    expect(lineEndMs(rowAt(m, 1), unitsAt(m, 1))).toBe(28_800);
    expect(loopOf(rowAt(m, 1), unitsAt(m, 1)).toMs).toBe(28_800);
  });
});

describe("word tap-along", () => {
  it("stamps each word at the play head plus the offset, in one undo step each", () => {
    const m = tap(HARBOUR(200), 0, [18_300, 18_900, 19_600]);
    expect(startsAt(m, 0)).toEqual([18_500, 19_100, 19_800, null, null]);
    expect(rowLines(m)[0].edited).toBe(true);
    expect(startsAt(undo(m), 0)).toEqual([18_500, 19_100, null, null, null]);
  });

  it("allows a word in the pre-roll, before the line's stamp, and keeps the line stamp", () => {
    const m = tap(HARBOUR(), 0, [17_600]);
    expect(startsAt(m, 0)[0]).toBe(17_600);
    expect(rowLines(m)[0].stamps).toEqual([18_200]);
  });

  it("refuses a stamp before the pre-roll or out of order with its neighbours", () => {
    const m = tap(HARBOUR(), 0, [18_300, 18_900]);
    const row = rowAt(m, 0);
    const units = unitsAt(m, 0);
    expect(stampWord(m, row, units, 0, 17_000)).toBeNull();
    expect(stampWord(m, row, units, 2, 18_900 + WORD_MIN_MS - 10)).toBeNull();
    // Re-stamping the first word after the second one is out of order.
    expect(stampWord(m, row, units, 0, 19_000)).toBeNull();
  });

  it("ignores a stamp stepped back over, so the word before it can land later", () => {
    const m = tap(HARBOUR(), 0, [18_300, 18_900, 19_600]);
    const row = rowAt(m, 0);
    const units = unitsAt(m, 0);
    expect(fits(row, units, 1, 19_700)).toBe(false);
    const again = stampWord(m, row, units, 1, 19_700, new Set([1, 2]));
    expect(again && startsAt(again, 0)).toEqual([18_300, 19_700, 19_600, null, null]);
  });

  it("ends the word before the highlight for a pause, never past the next stamped word", () => {
    const m = tap(HARBOUR(), 0, [18_300, 18_900]);
    const ended = endWordBefore(m, rowAt(m, 0), unitsAt(m, 0), 1, 18_700);
    expect(ended && unitsAt(ended, 0)[0].endMs).toBe(18_700);
    expect(endWordBefore(m, rowAt(m, 0), unitsAt(m, 0), 1, 19_000)).toBeNull();
    expect(endWordBefore(m, rowAt(m, 0), unitsAt(m, 0), 3, 20_000)).toBeNull();
  });
});

describe("a line's last word", () => {
  it("ends at the next line's stamp unless the line has a closing stamp", () => {
    const m = tap(HARBOUR(), 0, [18_300, 18_900, 19_600, 20_100, 20_800]);
    expect(lineEndMs(rowAt(m, 0), unitsAt(m, 0))).toBe(23_500);
    const closed = stampLineEnd(m, rowAt(m, 0), unitsAt(m, 0), 22_000);
    expect(closed && lineEndMs(rowAt(closed, 0), unitsAt(closed, 0))).toBe(22_000);
    expect(closed && last(rowLines(closed)[0].words)).toEqual({ time_ms: 22_000, text: "" });
  });

  it("is cut at the next line's stamp when held past it", () => {
    const m = tap(HARBOUR(), 0, [18_300, 18_900, 19_600, 20_100, 20_800]);
    const late = stampLineEnd(m, rowAt(m, 0), unitsAt(m, 0), 24_000);
    expect(late && last(unitsAt(late, 0))?.endMs).toBeNull();
    expect(stampLineEnd(m, rowAt(m, 0), unitsAt(m, 0), 20_800)).toBeNull();
  });
});

describe("spread then nudge", () => {
  it("seeds the words from the line's stamp to its end, by characters", () => {
    const m = HARBOUR();
    const seeds = seedsOf(rowAt(m, 2), unitsAt(m, 2));
    // "home" is the last line: one unit, seeded on the line's stamp.
    expect(seeds).toEqual([33_000]);
    const first = seedsOf(rowAt(m, 0), unitsAt(m, 0));
    expect(first[0]).toBe(18_200);
    expect(first.every((ms, j) => j === 0 || ms > first[j - 1])).toBe(true);
    expect(first.every((ms) => ms % 10 === 0)).toBe(true);
  });

  it("keeps every seed in one step", () => {
    const m = HARBOUR();
    const seeds = seedsOf(rowAt(m, 0), unitsAt(m, 0));
    const kept = keepSeeds(m, rowAt(m, 0), unitsAt(m, 0), seeds) as DraftModel;
    expect(startsAt(kept, 0)).toEqual(seeds);
    expect(undo(kept).entries).toBe(m.entries);
  });

  it("refuses to keep a seed outside its line", () => {
    // Line 10.00, next 14.00: seeds carried past the next stamp never reach the file.
    const m = draftOf(doc([lyric("one two three four", [10_000]), lyric("next", [14_000])]));
    const row = rowAt(m, 0);
    expect(keepSeeds(m, row, unitsAt(m, 0), [14_000, 14_500, 15_500, 16_500])).toBeNull();
    expect(keepSeeds(m, row, unitsAt(m, 0), [10_000, 11_000, 12_000, 13_990])).not.toBeNull();
  });

  it("drops a pending end that lies outside the line", () => {
    const m = tap(draftOf(doc([lyric("one two", [10_000]), lyric("next", [14_000])])), 0, [10_000]);
    const row = rowAt(m, 0);
    const out = stampWord(m, row, unitsAt(m, 0), 1, 9_000, new Set(), { unit: 0, ms: 8_000 });
    expect(out && unitsAt(out, 0)[0].endMs).toBeNull();
  });

  it("moves one boundary between its neighbours and says when it was held", () => {
    const m = HARBOUR();
    const seeds = seedsOf(rowAt(m, 0), unitsAt(m, 0));
    const moved = setBoundary(m, rowAt(m, 0), unitsAt(m, 0), seeds, 1, seeds[1] + 50);
    expect(moved.exact).toBe(true);
    expect(startsAt(moved.model, 0)[1]).toBe(seeds[1] + 50);
    // Only the moved word is written; the other seeds stay seeds.
    expect(startsAt(moved.model, 0).filter((s) => s != null)).toHaveLength(1);
    const held = setBoundary(m, rowAt(m, 0), unitsAt(m, 0), seeds, 1, seeds[2] + 500);
    expect(held.exact).toBe(false);
    expect(startsAt(held.model, 0)[1]).toBe(seeds[2] - WORD_MIN_MS);
  });

  it("moves the line's end no later than the next line", () => {
    const m = tap(HARBOUR(), 0, [18_300, 18_900, 19_600, 20_100, 20_800]);
    const units = unitsAt(m, 0);
    const end = setBoundary(m, rowAt(m, 0), units, units.map(() => null), units.length, 25_000);
    expect(end.exact).toBe(false);
    expect(last(unitsAt(end.model, 0))?.endMs).toBeNull();
  });
});

describe("word stamps and the rest of the draft", () => {
  it("move with their line when the line stamp moves", () => {
    const m = tap(HARBOUR(), 0, [18_300, 18_900]);
    const moved = stampLine(m, timingRows(m), 0, 18_700);
    expect(startsAt(moved, 0).slice(0, 2)).toEqual([18_800, 19_400]);
  });

  it("leave every line they never touched as it was read", () => {
    const base = doc([lyric("one two", [1000], [{ time_ms: 1000, text: "one " }, { time_ms: 1500, text: "two" }]), lyric("three", [3000])]);
    const m = draftOf(base);
    const out = toDoc(tap(m, 1, [3000]));
    expect(out.lines[0]).toBe(base.lines[0]);
    expect(out.lines[1].edited).toBe(true);
    expect(isDirty(draftOf(base))).toBe(false);
  });

  it("are what karaoke sweeps", () => {
    const m = tap(HARBOUR(), 1, [23_600, 24_100, 24_800, 25_000, 26_100]);
    const sweep = buildSweep(rowLines(m)[1], 23_500, 28_800, 0);
    expect(sweep.map((w) => [w.text.trim(), w.from])).toEqual([
      ["someone", 23_600],
      ["hums", 24_100],
      ["a", 24_800],
      ["half-remembered", 25_000],
      ["song", 26_100],
    ]);
    expect(last(sweep)?.to).toBe(28_800);
  });

  it("name the words an edit left untimed", () => {
    const m = tap(HARBOUR(), 0, [18_300, 18_900, 19_600, 20_100, 20_800]);
    const fixed = editText(m, 0, "Harbour lights are comming on", 20);
    expect(untimedWords(fixed)).toEqual([{ row: 0, count: 1, first: 3 }]);
    expect(untimedWords(HARBOUR())).toEqual([]);
  });
});

// The canonical line the serializer writes for an edited line, and its word parse, as `serialize.rs` and
// `lrc.rs` do: `[mm:ss.xx]` stamps, then `<mm:ss.xx>` before each timed segment.
const two = (n: number) => String(n).padStart(2, "0");
const lrcTime = (ms: number) => {
  const cs = Math.floor((Math.max(ms, 0) + 5) / 10);
  return `${two(Math.floor(cs / 6000))}:${two(Math.floor(cs / 100) % 60)}.${two(cs % 100)}`;
};
const renderLine = (l: LyricsLine) =>
  l.stamps.map((ms) => `[${lrcTime(ms)}]`).join("") +
  (l.words.length === 0 ? l.text : l.words.map((w) => (w.time_ms == null ? "" : `<${lrcTime(w.time_ms)}>`) + w.text).join(""));
// Like `parse_time`: minutes, one or two second digits, then one to three fraction digits after "." or ":".
const MARK = /(<\d{1,9}:\d{1,2}(?:[.:]\d{1,3})?>)/;
function parseWords(body: string): LyricsWord[] {
  const out: LyricsWord[] = [];
  let cur: LyricsWord = { time_ms: null, text: "" };
  for (const part of body.split(MARK)) {
    const m = /^<(\d+):(\d+)(?:[.:](\d+))?>$/.exec(part);
    if (m) {
      if (cur.time_ms != null || cur.text !== "") out.push(cur);
      const frac = m[3] ? Number(m[3]) * 10 ** (3 - m[3].length) : 0;
      cur = { time_ms: Number(m[1]) * 60_000 + Number(m[2]) * 1000 + frac, text: "" };
    } else cur.text += part;
  }
  if (cur.time_ms != null || cur.text !== "") out.push(cur);
  return out;
}

describe("a doc with words through the serializer", () => {
  it("hands every untouched line back unedited, so it is written byte for byte", () => {
    const enhanced = lyric("one two", [1000], [{ time_ms: 1000, text: "one " }, { time_ms: 1500, text: "two" }]);
    const base = doc([{ ...enhanced, raw: "[00:01.00]<00:01.00>one <00:01.50>two" }, lyric("three four", [3000])]);
    const out = toDoc(tap(draftOf(base), 1, [3000, 3400]));
    expect(out.lines[0]).toBe(base.lines[0]);
    expect(out.lines[0].edited).toBe(false);
    expect(out.lines.filter((l) => l.edited)).toHaveLength(1);
  });

  it("writes an edited line in the canonical form, which reads back as the same words", () => {
    let m = tap(HARBOUR(), 1, [23_650, 24_100, 25_000]);
    expect(endWordBefore(m, rowAt(m, 1), unitsAt(m, 1), 3, 25_500)).toBeNull();
    m = endWordBefore(m, rowAt(m, 1), unitsAt(m, 1), 2, 24_900) ?? m;
    const line = toDoc(m).lines[1];
    const text = renderLine(line);
    expect(text).toBe("[00:23.50]<00:23.65>someone <00:24.10>hums<00:24.90> <00:25.00>a half-remembered song");
    expect(parseWords(text.replace(/^\[[^\]]*\]/, ""))).toEqual(line.words);
  });
});

describe("the test parse of word markers", () => {
  it("reads one to three fraction digits and a ':' separator, as the file parser does", () => {
    expect(parseWords("<00:01.5>a<00:02:250>b<1:03>c").map((w) => w.time_ms)).toEqual([1500, 2250, 63_000]);
  });
});

// "[00:12.00] <00:12.04> When <00:12.16> the <00:12.82> truth", then the next line.
const SPACED = () =>
  draftOf(
    doc([
      lyric("  When  the  truth", [12_000], [
        { time_ms: null, text: " " },
        { time_ms: 12_040, text: " When " },
        { time_ms: 12_160, text: " the " },
        { time_ms: 12_820, text: " truth" },
      ]),
      lyric("next line", [15_000]),
    ]),
  );

describe("a line with its markers on the spaces", () => {
  it("restamps one word and keeps every other stamp where the file had it", () => {
    const m = stampWord(SPACED(), rowAt(SPACED(), 0), unitsAt(SPACED(), 0), 1, 12_300);
    expect(m && rowLines(m)[0].words).toEqual([
      { time_ms: null, text: " " },
      { time_ms: 12_040, text: " When " },
      { time_ms: 12_300, text: " the " },
      { time_ms: 12_820, text: " truth" },
    ]);
  });

  it("keeps the untouched words' stamps through a typo fix in Text mode", () => {
    const m = editText(SPACED(), 0, "  Whem  the  truth", 6);
    expect(startsAt(m, 0)).toEqual([null, 12_160, 12_820]);
    expect(untimedWords(m)).toEqual([{ row: 0, count: 1, first: 0 }]);
  });

  it("counts as fully timed when read", () => {
    expect(startsAt(SPACED(), 0)).toEqual([12_040, 12_160, 12_820]);
    expect(untimedWords(stampWord(SPACED(), rowAt(SPACED(), 0), unitsAt(SPACED(), 0), 1, 12_300) as DraftModel)).toEqual([]);
  });
});

describe("two quick taps", () => {
  it("stamps words a hundredth apart, the file's own precision", () => {
    const m = tap(HARBOUR(), 0, [18_300, 18_340, 18_350]);
    expect(startsAt(m, 0).slice(0, 3)).toEqual([18_300, 18_340, 18_350]);
    expect(stampWord(m, rowAt(m, 0), unitsAt(m, 0), 3, 18_350)).toBeNull();
  });
});

describe("splits the editor holds", () => {
  it("let go once the row holds other text", () => {
    const m = HARBOUR();
    const held = new Map([[0, { text: "Harbour lights are coming on", at: [3] }]]);
    expect(heldSplitsOf(held, rowAt(m, 0))).toEqual([3]);
    const moved = editText(m, 0, "Harbour lights are on", 21);
    expect(heldSplitsOf(held, rowAt(moved, 0))).toEqual([]);
  });
});

describe("a pause before a word with no stamp yet", () => {
  // "Harbour" stamped, then Shift+Enter in the pause before "lights", which has no stamp.
  const SETUP = () => {
    const m = tap(HARBOUR(), 0, [18_300]);
    const units = unitsAt(m, 0);
    expect(endWordBefore(m, rowAt(m, 0), units, 1, 18_700)).toBeNull();
    const pending = pendingEndBefore(m, units, 1, 18_700);
    expect(pending).toEqual({ unit: 0, ms: 18_700 });
    return { m, units, pending };
  };

  it("is written with the next word's stamp, as one undo step", () => {
    const { m, units, pending } = SETUP();
    const both = stampWord(m, rowAt(m, 0), units, 1, 18_900, new Set(), pending) as DraftModel;
    const [harbour, lights] = unitsAt(both, 0);
    expect([harbour.startMs, harbour.endMs, lights.startMs]).toEqual([18_300, 18_700, 18_900]);
    expect(renderLine(rowLines(both)[0])).toBe("[00:18.20]<00:18.30>Harbour<00:18.70> <00:18.90>lights are coming on");
    expect(undo(both).entries).toBe(m.entries);
  });

  it("is dropped when the next word starts before it", () => {
    const { m, units, pending } = SETUP();
    const early = stampWord(m, rowAt(m, 0), units, 1, 18_600, new Set(), pending) as DraftModel;
    expect(unitsAt(early, 0)[0].endMs).toBeNull();
    expect(unitsAt(early, 0)[1].startMs).toBe(18_600);
  });

  it("is not written when another word is stamped, as when the line is left", () => {
    const { m, units, pending } = SETUP();
    const other = stampWord(m, rowAt(m, 0), units, 2, 19_500, new Set(), pending) as DraftModel;
    expect(unitsAt(other, 0)[0].endMs).toBeNull();
    expect(pendingEndBefore(m, units, 5, 22_000)).toBeNull();
  });
});
