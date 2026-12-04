// -- Test Imports --
import { describe, expect, it } from "vitest";

// -- Unit Imports --
import {
  clearEnd,
  deleteRows,
  draftOf,
  dropStep,
  editText,
  endOf,
  endRange,
  insertGap,
  isDirty,
  isGapLine,
  isSynced,
  joinUp,
  newDoc,
  pasteText,
  pushedStep,
  redo,
  replaceRows,
  rowLines,
  seedLines,
  splitRow,
  stampEnd,
  stampLabel,
  stampRow,
  timedSlot,
  toDoc,
  undo,
  unstampedCount,
} from "./draftModel";

// -- Type Imports --
import type { DraftModel } from "./draftModel";
import type { LyricsDoc, LyricsLine } from "../../types";

/** A lyric line as the parser hands it: its raw text, unedited. */
function lyric(text: string, stamps: number[] = [], raw?: string): LyricsLine {
  const prefix = stamps.map((ms) => `[${stampLabel(ms)}]`).join("");
  return { raw: raw ?? `${prefix}${text}`, stamps, words: [], text, tag: null, edited: false, ending: null };
}

function tagLine(key: string, value: string): LyricsLine {
  return { raw: `[${key}:${value}]`, stamps: [], words: [], text: "", tag: { key, value }, edited: false, ending: null };
}

function doc(lines: LyricsLine[]): LyricsDoc {
  return { ...newDoc(), lines, kind: "synced" };
}

// A synced file: a title tag, three timed lines (one with the raw form `[0:12.4]`), and a gap.
const SYNCED = () =>
  doc([
    tagLine("ti", "Paper Lanterns"),
    lyric("Paper lanterns on the water", [12400], "[0:12.4]Paper lanterns on the water"),
    lyric("drifting where the harbour bends", [17850]),
    lyric("evry light a little letter", [23100]),
    lyric("", [34200]),
    lyric("Hold the string", [40050]),
  ]);

const texts = (m: DraftModel) => rowLines(m).map((l) => l.text);
const stamps = (m: DraftModel) => rowLines(m).map((l) => l.stamps);

describe("an untouched draft", () => {
  it("hands back every line as it was read, none flagged edited", () => {
    const base = SYNCED();
    const out = toDoc(draftOf(base));
    expect(out.lines).toEqual(base.lines);
    expect(out.lines.every((l, i) => l === base.lines[i] && !l.edited)).toBe(true);
    expect(isDirty(draftOf(base))).toBe(false);
  });

  it("is clean again when a line is typed back to what it was", () => {
    let m = draftOf(SYNCED());
    m = editText(m, 0, "Paper lanterns on the", 21);
    m = editText(m, 0, "Paper lanterns on the water", 27);
    expect(isDirty(m)).toBe(false);
    expect(toDoc(m).lines[1].raw).toBe("[0:12.4]Paper lanterns on the water");
  });

  it("only shows lyric lines as rows; the tag line rides along", () => {
    const m = draftOf(SYNCED());
    expect(texts(m)[0]).toBe("Paper lanterns on the water");
    expect(toDoc(editText(m, 0, "x", 1)).lines[0].tag).toEqual({ key: "ti", value: "Paper Lanterns" });
  });
});

describe("an edit inside a line", () => {
  it("keeps its stamp and flags only that line", () => {
    const m = editText(draftOf(SYNCED()), 2, "every light a little letter", 2);
    expect(stamps(m)[2]).toEqual([23100]);
    const lines = toDoc(m).lines;
    expect(lines.filter((l) => l.edited)).toHaveLength(1);
    expect(lines[3]).toMatchObject({ text: "every light a little letter", edited: true, stamps: [23100] });
  });

  it("drops the word stamp of the word it changed and keeps the others", () => {
    const words = { ...lyric("one two", [1000]), words: [{ time_ms: 1000, text: "one " }, { time_ms: 1500, text: "two" }] };
    const m = editText(draftOf(doc([words])), 0, "one three", 9);
    expect(rowLines(m)[0].words).toEqual([{ time_ms: 1000, text: "one three" }]);
    expect(rowLines(m)[0].stamps).toEqual([1000]);
  });

  it("brings the word stamps back when the text is typed back", () => {
    const words = { ...lyric("one two", [1000]), words: [{ time_ms: 1000, text: "one " }, { time_ms: 1500, text: "two" }] };
    const base = doc([words]);
    const typed = editText(editText(draftOf(base), 0, "one twoo", 8), 0, "one two", 7);
    expect(toDoc(typed).lines[0]).toBe(base.lines[0]);
    expect(isDirty(typed)).toBe(false);
  });
});

describe("a split", () => {
  it("keeps the stamp on the first part; the new line has none", () => {
    const m = splitRow(draftOf(SYNCED()), 1, 8);
    expect(texts(m).slice(1, 3)).toEqual(["drifting", " where the harbour bends"]);
    expect(stamps(m).slice(1, 3)).toEqual([[17850], []]);
    expect(rowLines(m)[2]).toMatchObject({ edited: true, ending: null, tag: null });
    expect(m.caret).toEqual({ row: 2, at: 0 });
  });

  it("replaces a selection first", () => {
    const m = splitRow(draftOf(SYNCED()), 4, 4, 9);
    expect(texts(m).slice(4, 6)).toEqual(["Hold", "string"]);
  });
});

describe("a join", () => {
  it("keeps the first line's stamp; the second's goes with it", () => {
    const m = joinUp(draftOf(SYNCED()), 2);
    expect(texts(m)[1]).toBe("drifting where the harbour bendsevry light a little letter");
    expect(stamps(m)[1]).toEqual([17850]);
    expect(stamps(m).flat()).not.toContain(23100);
    expect(m.caret).toEqual({ row: 1, at: "drifting where the harbour bends".length });
  });

  it("deletes an empty upper line instead, so the line below keeps its own time", () => {
    // Backspace at the start of "Hold the string" with the gap above it.
    const m = joinUp(draftOf(SYNCED()), 4);
    expect(texts(m)).not.toContain("");
    expect(rowLines(m)[3]).toMatchObject({ text: "Hold the string", stamps: [40050], edited: false });
    expect(stamps(m).flat()).not.toContain(34200);
  });
});

describe("a deleted line", () => {
  it("drops its stamp: emptied, then joined away", () => {
    let m = editText(draftOf(SYNCED()), 2, "", 0);
    m = joinUp(m, 2);
    expect(texts(m)).not.toContain("evry light a little letter");
    expect(stamps(m).flat()).not.toContain(23100);
    expect(stamps(m)[1]).toEqual([17850]);
  });
});

describe("a paste of several lines", () => {
  it("joins the first to the text before, keeps the row's stamp, and adds the rest unstamped", () => {
    const m = pasteText(draftOf(SYNCED()), 4, 5, 15, "the line\nand the kite\nhigh");
    expect(texts(m).slice(4)).toEqual(["Hold the line", "and the kite", "high"]);
    expect(stamps(m).slice(4)).toEqual([[40050], [], []]);
  });

  it("types one line inline", () => {
    const m = pasteText(draftOf(SYNCED()), 4, 15, 15, " tight");
    expect(texts(m)[4]).toBe("Hold the string tight");
  });
});

describe("undo", () => {
  it("brings back a deleted line with its text and stamp", () => {
    const start = draftOf(SYNCED());
    const joined = joinUp(start, 2);
    const back = undo(joined);
    expect(texts(back)).toEqual(texts(start));
    expect(stamps(back)).toEqual(stamps(start));
    expect(isDirty(back)).toBe(false);
    expect(back.caret).toEqual({ row: 2, at: 0 });
  });

  it("undoes a split, and redo splits again", () => {
    const start = draftOf(SYNCED());
    const split = splitRow(start, 0, 5);
    expect(texts(undo(split))).toEqual(texts(start));
    expect(texts(redo(undo(split)))).toEqual(texts(split));
  });

  it("takes a run of typing in one row back as one step", () => {
    let m = draftOf(SYNCED());
    m = editText(m, 0, "Paper lanterns on the water!", 28);
    m = editText(m, 0, "Paper lanterns on the water!!", 29);
    m = editText(m, 1, "drifting", 8);
    expect(m.past).toHaveLength(2);
    expect(texts(undo(undo(m)))).toEqual(texts(draftOf(SYNCED())));
  });

  it("does nothing with nothing to undo", () => {
    const m = draftOf(SYNCED());
    expect(undo(m)).toBe(m);
  });
});

describe("an empty file", () => {
  it("takes typing into its first row as a new line", () => {
    const m = editText(draftOf(newDoc()), 0, "Harbour lights", 14);
    expect(toDoc(m).lines).toEqual([
      { raw: "Harbour lights", stamps: [], words: [], text: "Harbour lights", tag: null, edited: true, ending: null },
    ]);
  });

  it("is seeded from the tags' lines as new lines, stamps kept", () => {
    const m = seedLines(draftOf(newDoc()), doc([lyric("one", [1000]), lyric("two")]));
    expect(texts(m)).toEqual(["one", "two"]);
    expect(stamps(m)).toEqual([[1000], []]);
    expect(rowLines(m).every((l) => l.edited)).toBe(true);
    expect(isDirty(m)).toBe(true);
    expect(isDirty(undo(m))).toBe(false);
  });
});

describe("the unstamped lines of a synced draft", () => {
  it("counts lines with text and no stamp, not blank lines", () => {
    let m = splitRow(draftOf(SYNCED()), 0, 5);
    m = splitRow(m, 0, 5);
    expect(isSynced(m)).toBe(true);
    expect(unstampedCount(m)).toBe(1);
  });

  it("is zero for plain lyrics", () => {
    expect(unstampedCount(draftOf(doc([lyric("a"), lyric("b")])))).toBe(0);
  });
});

describe("the gutter label", () => {
  it("rounds to the hundredth and widens past 99 minutes", () => {
    expect(stampLabel(23105)).toBe("00:23.11");
    expect(stampLabel(-50)).toBe("00:00.00");
    expect(stampLabel(6_000_000)).toBe("100:00.00");
  });
});

describe("pasted LRC text", () => {
  it("never stays literal on a stamped row: at its start the pasted stamps replace the row's", () => {
    const m = pasteText(draftOf(SYNCED()), 4, 0, 15, "[00:20.00]X");
    expect(rowLines(m)[4]).toMatchObject({ text: "X", stamps: [20000] });
    expect(texts(m).join("")).not.toContain("[");
  });

  it("drops pasted stamps inside a line; the row keeps its own", () => {
    const m = pasteText(draftOf(SYNCED()), 4, 4, 4, "[00:20.00] tight");
    expect(rowLines(m)[4]).toMatchObject({ text: "Hold tight the string", stamps: [40050] });
  });

  it("reads stamps on every pasted line, drops tag lines, and keeps a section heading", () => {
    const m = pasteText(draftOf(newDoc()), 0, 0, 0, "[ti:Song]\n[00:01.5]one\n[Chorus]\n[00:02:10][00:09.123]two");
    expect(texts(m)).toEqual(["one", "[Chorus]", "two"]);
    expect(stamps(m)).toEqual([[1500], [], [2100, 9123]]);
  });

  it("moves pasted stamps by the pasted offset, so they show at the same time under the draft's", () => {
    const m = pasteText(draftOf(newDoc()), 0, 0, 0, "[offset:+500]\n[00:10.00]one");
    expect(stamps(m)).toEqual([[9500]]);
  });
});

describe("seeding from the tags", () => {
  it("keeps the tags' offset and word stamps", () => {
    const words = {
      ...lyric("one two", [1000]),
      words: [
        { time_ms: 1000, text: "one " },
        { time_ms: 1500, text: "two" },
      ],
    };
    const m = seedLines(draftOf(newDoc()), { ...doc([words]), offset_ms: 300 });
    expect(m.offsetMs).toBe(300);
    expect(toDoc(m).offset_ms).toBe(300);
    expect(rowLines(m)[0].words).toEqual(words.words);
    expect(undo(m).offsetMs).toBe(0);
  });

  it("keeps the file's offset when the tags' lines are untimed", () => {
    const m = seedLines(draftOf({ ...newDoc(), offset_ms: 120 }), { ...doc([lyric("one")]), kind: "plain" });
    expect(m.offsetMs).toBe(120);
  });
});

describe("a range of rows", () => {
  it("is deleted with its stamps in one step, the tag line kept", () => {
    const m = deleteRows(draftOf(SYNCED()), 1, 3);
    expect(texts(m)).toEqual(["Paper lanterns on the water", "Hold the string"]);
    expect(stamps(m)).toEqual([[12400], [40050]]);
    expect(toDoc(m).lines[0].tag).toEqual({ key: "ti", value: "Paper Lanterns" });
    expect(m.past).toHaveLength(1);
    expect(texts(undo(m))).toEqual(texts(draftOf(SYNCED())));
  });

  it("is replaced by typed text as one new untimed line; rows outside keep their stamps", () => {
    const m = replaceRows(draftOf(SYNCED()), 2, 1, "x");
    expect(texts(m)).toEqual(["Paper lanterns on the water", "x", "", "Hold the string"]);
    expect(stamps(m)).toEqual([[12400], [], [34200], [40050]]);
    expect(m.caret).toEqual({ row: 1, at: 1 });
  });

  it("covering every row is replaced by a paste, the file's tags kept", () => {
    const m = replaceRows(draftOf(SYNCED()), 0, 4, "a\nb");
    expect(texts(m)).toEqual(["a", "b"]);
    expect(stamps(m)).toEqual([[], []]);
    expect(toDoc(m).lines[0].tag?.key).toBe("ti");
  });

  it("cleared entirely leaves an empty plain draft with no gap stamps", () => {
    const m = deleteRows(draftOf(SYNCED()), 0, 4);
    expect(rowLines(m)).toEqual([]);
    expect(isSynced(m)).toBe(false);
    expect(toDoc(m).lines.every((l) => l.tag != null)).toBe(true);
  });
});

describe("a split and a join against word stamps", () => {
  const WORDS = () =>
    doc([
      {
        ...lyric("one two three", [1000]),
        words: [
          { time_ms: 1000, text: "one " },
          { time_ms: 1500, text: "two " },
          { time_ms: 2000, text: "three" },
        ],
      },
    ]);

  it("carries the lower part's word stamps onto the new line", () => {
    const m = splitRow(draftOf(WORDS()), 0, 8);
    expect(rowLines(m)[0].words).toEqual([
      { time_ms: 1000, text: "one " },
      { time_ms: 1500, text: "two " },
    ]);
    expect(rowLines(m)[1]).toMatchObject({ text: "three", stamps: [], words: [{ time_ms: 2000, text: "three" }] });
  });

  it("round-trips: joining the parts back is the line as read", () => {
    const base = WORDS();
    const m = joinUp(splitRow(draftOf(base), 0, 8), 1);
    expect(toDoc(m).lines[0]).toBe(base.lines[0]);
    expect(isDirty(m)).toBe(false);
  });
});

describe("a gap placed by time", () => {
  const FILE = () => draftOf(doc([lyric("a", [1250]), lyric("b", [3000]), lyric("c", [5000]), lyric("loose")]));

  it("lands after the line it follows in time, not at the highlighted row", () => {
    const m = FILE();
    const next = insertGap(m, 0, 2840);
    expect(texts(next)).toEqual(["a", "", "b", "c", "loose"]);
    expect(stamps(next)[1]).toEqual([2840]);
  });

  it("keeps the caret on the highlighted line, shifted down when the gap lands above it", () => {
    const m = FILE();
    expect(insertGap(m, 2, 2840).caret?.row).toBe(3);
    expect(insertGap(m, 0, 4000).caret?.row).toBe(0);
    expect(insertGap(m, 1, 1250 + 10).caret?.row).toBe(2);
  });

  it("goes after the last timed line, before the untimed ones, when the highlight is an untimed line", () => {
    const m = FILE();
    const next = insertGap(m, 3, 9000);
    expect(texts(next)).toEqual(["a", "b", "c", "", "loose"]);
    expect(next.caret?.row).toBe(4);
  });

  it("goes before the first timed line when nothing is at or before it", () => {
    const next = insertGap(FILE(), 1, 500);
    expect(texts(next)).toEqual(["", "a", "b", "c", "loose"]);
  });

  it("falls back to the highlighted row in a file with no timed line", () => {
    const m = draftOf(doc([lyric("x"), lyric("y")]));
    expect(timedSlot(m, 4000, 1)).toBe(1);
    const next = insertGap(m, 1, 4000);
    expect(texts(next)).toEqual(["x", "", "y"]);
    expect(next.caret?.row).toBe(2);
  });

  it("places a tie after the later line in file order", () => {
    const m = draftOf(doc([lyric("a", [2000]), lyric("b", [2000]), lyric("c", [3000])]));
    expect(timedSlot(m, 2000, 0)).toBe(2);
  });

  it("places by the greatest stamp at or before the time in an out-of-order file", () => {
    const m = draftOf(doc([lyric("late", [9000]), lyric("early", [1000]), lyric("mid", [5000])]));
    expect(timedSlot(m, 6000, 0)).toBe(3);
    expect(timedSlot(m, 1500, 0)).toBe(2);
  });

  it("is one undo step that restores the draft, and leaves untouched lines their origin objects", () => {
    const m = FILE();
    const next = insertGap(m, 0, 2840);
    expect(next.past).toHaveLength(1);
    expect(next.past[0].caret.row).toBe(0);
    rowLines(next)
      .filter((l) => l.text !== "")
      .forEach((l, i) => expect(l).toBe(m.base.lines[i]));
    expect(rowLines(undo(next))).toEqual(rowLines(m));
  });
});

// A line at 1 s ended at 2 s, then a line at 4 s.
const ENDED = () => draftOf(doc([lyric("a", [1000]), lyric("", [2000]), lyric("b", [4000])]));

describe("a line end", () => {
  it("counts a stamped line with no text, spaces included, as a gap", () => {
    expect(isGapLine(lyric("", [1000]))).toBe(true);
    expect(isGapLine(lyric("  ", [1000]))).toBe(true);
    expect(isGapLine(lyric(""))).toBe(false);
    expect(isGapLine(lyric("a", [1000]))).toBe(false);
  });

  it("is the gap right after a line, later than its one stamp", () => {
    expect(endOf(ENDED(), 0)).toBe(1);
    const tagged = draftOf(doc([lyric("a", [1000]), tagLine("ar", "x"), lyric("", [2000])]));
    expect(endOf(tagged, 0)).toBe(2);
  });

  it("leaves every other gap standing on its own", () => {
    const standalone = (lines: LyricsLine[]) => {
      const m = draftOf(doc(lines));
      return rowLines(m).every((_, row) => endOf(m, row) == null);
    };
    // An intro gap, a gap after an untimed line, at or before its line, after a line with several stamps.
    expect(standalone([lyric("", [500]), lyric("a", [1000])])).toBe(true);
    expect(standalone([lyric("a"), lyric("", [2000])])).toBe(true);
    expect(standalone([lyric("a", [2000]), lyric("", [2000])])).toBe(true);
    expect(standalone([lyric("a", [2000]), lyric("", [1500])])).toBe(true);
    expect(standalone([lyric("a", [1000, 9000]), lyric("", [2000])])).toBe(true);
    // A second blank in a row: the first ends the line, the second stands alone.
    const twice = draftOf(doc([lyric("a", [1000]), lyric("", [2000]), lyric("", [2500])]));
    expect(endOf(twice, 0)).toBe(1);
    expect(endOf(twice, 1)).toBeNull();
  });

  it("is inserted right after the line, as an added blank timed line, the caret staying put", () => {
    const m = draftOf(doc([lyric("a", [1000]), lyric("b", [4000])]));
    const next = stampEnd(m, 0, 2500, 1);
    expect(rowLines(next).map((l) => [l.text, l.stamps])).toEqual([
      ["a", [1000]],
      ["", [2500]],
      ["b", [4000]],
    ]);
    expect(next.entries[1].origin).toBeNull();
    expect(next.entries[0].line).toBe(m.base.lines[0]);
    // The highlighted line b moved one row down with it.
    expect(next.caret).toEqual({ row: 2, at: 0 });
    expect(next.past).toHaveLength(1);
    expect(rowLines(undo(next))).toEqual(rowLines(m));
  });

  it("moves an existing end, and settles back to the file line when moved back", () => {
    const m = ENDED();
    const moved = stampEnd(m, 0, 2500);
    expect(rowLines(moved)[1].stamps).toEqual([2500]);
    expect(moved.entries).toHaveLength(3);
    const back = stampEnd(moved, 0, 2000);
    expect(back.entries[1].line).toBe(m.base.lines[1]);
    expect(isDirty(back)).toBe(false);
    expect(stampEnd(m, 0, 2000)).toBe(m);
  });

  it("is refused before its start, at or past the next stamp, and on a line that cannot take one", () => {
    const m = ENDED();
    expect(stampEnd(m, 0, 1000)).toBe(m);
    expect(stampEnd(m, 0, 900)).toBe(m);
    expect(stampEnd(m, 0, 4000)).toBe(m);
    expect(stampEnd(m, 0, 4500)).toBe(m);
    const untimed = draftOf(doc([lyric("a"), lyric("b", [4000])]));
    expect(stampEnd(untimed, 0, 2000)).toBe(untimed);
    const repeated = draftOf(doc([lyric("a", [1000, 9000]), lyric("b", [4000])]));
    expect(stampEnd(repeated, 0, 2000)).toBe(repeated);
    expect(endRange(m, 1)).toBeNull();
    expect(endRange(m, 0)).toEqual({ from: 1000, to: 4000 });
    expect(endRange(m, 2)).toEqual({ from: 4000, to: null });
  });

  it("joins the step it names with merge, and takes its own without", () => {
    const m = draftOf(doc([lyric("a"), lyric("b")]));
    const started = stampRow(m, 0, 1000, 1);
    const merged = stampEnd(started, 0, 1800, 1, pushedStep(m, started));
    expect(merged.past).toHaveLength(1);
    expect(rowLines(undo(merged))).toEqual(rowLines(m));
    const own = stampEnd(started, 0, 1800, 1);
    expect(own.past).toHaveLength(2);
    expect(rowLines(undo(own))).toEqual(rowLines(started));
  });

  it("lets a moved start join the step it names with merge", () => {
    const m = ENDED();
    const first = stampRow(m, 0, 1200, 0);
    const step = pushedStep(m, first);
    expect(step).toBe(first.past[0]);
    const merged = stampRow(first, 0, 1400, 0, step);
    expect(pushedStep(first, merged)).toBeNull();
    expect(merged.past).toHaveLength(1);
    expect(merged.caret).toEqual({ row: 0, at: 0 });
    expect(rowLines(undo(merged))).toEqual(rowLines(m));
    expect(stampRow(first, 0, 1400, 0).past).toHaveLength(2);
    // Merged back to the file's time, the line is the file's own object again.
    const back = stampRow(merged, 0, 1000, 0, step);
    expect(back.entries[0].line).toBe(m.base.lines[0]);
    expect(isDirty(back)).toBe(false);
  });

  it("never folds into a step another edit pushed, or one an undo took back", () => {
    const m = ENDED();
    const first = stampRow(m, 0, 1200, 0);
    const step = pushedStep(m, first);
    // Another edit came between: the gesture's step is no longer the last.
    const other = stampRow(first, 2, 4500, 2);
    expect(stampRow(other, 0, 1400, 0, step).past).toHaveLength(3);
    expect(stampEnd(other, 0, 2500, 0, step).past).toHaveLength(3);
    // A step an undo took back is gone, and so is a step the gesture never pushed.
    expect(stampRow(undo(first), 0, 1400, 0, step).past).toHaveLength(1);
    expect(stampRow(other, 0, 1400, 0, null).past).toHaveLength(3);
    expect(pushedStep(first, undo(first))).toBeNull();
  });

  it("is cleared in one step, and on a gap row the gap goes", () => {
    const m = ENDED();
    const cleared = clearEnd(m, 0);
    expect(rowLines(cleared).map((l) => l.text)).toEqual(["a", "b"]);
    expect(cleared.caret).toEqual({ row: 0, at: 0 });
    expect(rowLines(undo(cleared))).toEqual(rowLines(m));
    const intro = draftOf(doc([lyric("", [500]), lyric("a", [1000])]));
    expect(rowLines(clearEnd(intro, 0)).map((l) => l.text)).toEqual(["a"]);
    const bare = draftOf(doc([lyric("a", [1000]), lyric("b", [4000])]));
    expect(clearEnd(bare, 0)).toBe(bare);
  });

  it("goes with a start stamped at or past it, in the same step", () => {
    const m = ENDED();
    const restamped = stampRow(m, 0, 2000, 2);
    expect(rowLines(restamped).map((l) => [l.text, l.stamps])).toEqual([
      ["a", [2000]],
      ["b", [4000]],
    ]);
    expect(restamped.caret).toEqual({ row: 1, at: 0 });
    expect(restamped.past).toHaveLength(1);
    expect(rowLines(undo(restamped))).toEqual(rowLines(m));
    expect(rowLines(stampRow(m, 0, 1500, 2))[1].stamps).toEqual([2000]);
  });

  it("never folds a blank with several stamps, so no end edit can lose its other breaks", () => {
    // A compressed LRC blank: two breaks on one line.
    const m = draftOf(doc([lyric("a", [10000]), lyric("", [12000, 70000]), lyric("b", [20000]), lyric("c", [72000])]));
    expect(endOf(m, 0)).toBeNull();
    // The 12 s break is the next stamp, so an end goes before it.
    expect(stampEnd(m, 0, 13000)).toBe(m);
    const ended = stampEnd(m, 0, 11000);
    expect(rowLines(ended).map((l) => l.stamps)).toEqual([[10000], [11000], [12000, 70000], [20000], [72000]]);
    expect(ended.entries[2].line).toBe(m.base.lines[1]);
    expect(clearEnd(m, 0)).toBe(m);
    expect(clearEnd(m, 1)).toBe(m);
    const restamped = stampRow(m, 0, 15000, 2);
    expect(restamped.entries[1].line).toBe(m.base.lines[1]);
    expect(rowLines(restamped)).toHaveLength(4);
  });

  it("keeps an untouched file with blank timed lines byte for byte", () => {
    const m = ENDED();
    toDoc(m).lines.forEach((l, i) => expect(l).toBe(m.base.lines[i]));
  });
});

describe("dropping a gesture's step", () => {
  it("restores the draft before it while it is the last step, and nothing to redo", () => {
    const m = ENDED();
    const moved = stampRow(m, 0, 1200, 0);
    const step = pushedStep(m, moved);
    const dropped = dropStep(moved, step);
    expect(dropped.past).toHaveLength(0);
    expect(dropped.future).toHaveLength(0);
    expect(stamps(dropped)).toEqual(stamps(m));
  });

  it("leaves the draft alone once another step came after it", () => {
    const m = ENDED();
    const moved = stampRow(m, 0, 1200, 0);
    const step = pushedStep(m, moved);
    const later = stampRow(moved, 2, 4200, 2);
    expect(dropStep(later, step)).toBe(later);
    expect(dropStep(later, null)).toBe(later);
  });
});
