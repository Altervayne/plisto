// -- Test Imports --
import { describe, expect, it } from "vitest";

// -- Unit Imports --
import {
  NUDGE_MS,
  OFFSET_STEP_MS,
  fileStamp,
  firstUntimed,
  indexOfRow,
  nudgeLine,
  nudgeOffset,
  playTimeOf,
  stampGap,
  stampLine,
  stepBack,
  timingRows,
} from "./timing";
import { draftOf, isDirty, newDoc, redo, rowLines, toDoc, undo } from "../../lib/lyrics/draftModel";

// -- Type Imports --
import type { DraftModel } from "../../lib/lyrics/draftModel";
import type { LyricsDoc, LyricsLine, LyricsWord } from "../../types";

function lyric(text: string, stamps: number[] = [], words: LyricsWord[] = []): LyricsLine {
  return { raw: `raw:${text}`, stamps, words, text, tag: null, edited: false, ending: null };
}

function doc(lines: LyricsLine[], offsetMs = 0): LyricsDoc {
  return { ...newDoc(), lines, offset_ms: offsetMs, kind: lines.some((l) => l.stamps.length) ? "synced" : "plain" };
}

// Plain lyrics in two stanzas: a blank line between them is a stanza break, not a line to time.
const PLAIN = () =>
  draftOf(doc([lyric("Harbour lights are coming on"), lyric("one by one along the wall"), lyric(""), lyric("Every boat is coming home")]));

const stampsOf = (m: DraftModel) => rowLines(m).map((l) => l.stamps);

// The highlight after an edit, as the session reads it back from the caret.
const highlightAfter = (m: DraftModel) => indexOfRow(timingRows(m), m.caret?.row ?? 0);

describe("the timing list", () => {
  it("lists the lines with text or a stamp, a blank untimed line as a break before the next", () => {
    const rows = timingRows(PLAIN());
    expect(rows.map((r) => r.line.text)).toEqual([
      "Harbour lights are coming on",
      "one by one along the wall",
      "Every boat is coming home",
    ]);
    expect(rows.map((r) => r.row)).toEqual([0, 1, 3]);
    expect(rows.map((r) => r.breakBefore)).toEqual([false, false, true]);
  });

  it("starts on the first line with no time, else on the first line", () => {
    const half = draftOf(doc([lyric("a", [1000]), lyric("b"), lyric("c")]));
    expect(firstUntimed(timingRows(half))).toBe(1);
    const all = draftOf(doc([lyric("a", [1000]), lyric("b", [2000])]));
    expect(firstUntimed(timingRows(all))).toBe(0);
  });
});

describe("the offset math", () => {
  it("writes file time as the play head plus the offset, so the line shows at the play head", () => {
    expect(fileStamp(44_650, 0)).toBe(44_650);
    expect(fileStamp(44_650, 300)).toBe(44_950);
    expect(fileStamp(44_650, -300)).toBe(44_350);
    expect(playTimeOf(fileStamp(44_650, 300), 300)).toBe(44_650);
  });

  it("rounds to the hundredth the file writes and never goes below 0", () => {
    expect(fileStamp(12_344, 0)).toBe(12_340);
    expect(fileStamp(12_345, 0)).toBe(12_350);
    expect(fileStamp(200, -500)).toBe(0);
  });
});

describe("Enter", () => {
  it("stamps the highlighted line at the play head, marks it edited, and moves to the next line", () => {
    const m = PLAIN();
    const rows = timingRows(m);
    const next = stampLine(m, rows, 0, 18_200);
    expect(stampsOf(next)[0]).toEqual([18_200]);
    expect(rowLines(next)[0].edited).toBe(true);
    expect(highlightAfter(next)).toBe(1);
  });

  it("adds the draft's offset to the play head", () => {
    const m = draftOf(doc([lyric("a"), lyric("b")], 250));
    expect(stampsOf(stampLine(m, timingRows(m), 0, 10_000))[0]).toEqual([10_250]);
  });

  it("steps over a stanza break to the next stanza's first line", () => {
    const m = PLAIN();
    const next = stampLine(m, timingRows(m), 1, 23_450);
    expect(highlightAfter(next)).toBe(2);
    expect(next.caret?.row).toBe(3);
  });

  it("goes past the end after the last line, where Enter does nothing", () => {
    const m = PLAIN();
    const rows = timingRows(m);
    const done = stampLine(m, rows, 2, 30_000);
    expect(highlightAfter(done)).toBe(3);
    expect(stampLine(done, timingRows(done), 3, 31_000)).toBe(done);
  });

  it("re-stamps the first stamp of a line that has several and keeps the others", () => {
    const m = draftOf(doc([lyric("chorus", [10_000, 60_000])]));
    expect(stampsOf(stampLine(m, timingRows(m), 0, 11_000))[0]).toEqual([11_000, 60_000]);
  });

  it("moves a line's word stamps with it", () => {
    const words = [
      { time_ms: 10_000, text: "Harbour " },
      { time_ms: 10_400, text: "lights" },
    ];
    const m = draftOf(doc([lyric("Harbour lights", [10_000], words)]));
    const next = stampLine(m, timingRows(m), 0, 10_500);
    expect(rowLines(next)[0].words.map((w) => w.time_ms)).toEqual([10_500, 10_900]);
  });

  it("settles a line stamped back to its time as read, so it saves byte for byte", () => {
    const m = draftOf(doc([lyric("a", [1_000]), lyric("b", [2_000])]));
    const moved = stampLine(m, timingRows(m), 0, 1_500);
    const back = stampLine(moved, timingRows(moved), 0, 1_000);
    expect(rowLines(back)[0]).toBe(m.base.lines[0]);
    expect(isDirty(back)).toBe(false);
  });

  it("is one undo step: Ctrl+Z takes the stamp back and returns the highlight to its line", () => {
    const m = PLAIN();
    const stamped = stampLine(m, timingRows(m), 0, 18_200);
    const undone = undo(stamped);
    expect(stampsOf(undone)[0]).toEqual([]);
    expect(rowLines(undone)[0]).toBe(m.base.lines[0]);
    expect(highlightAfter(undone)).toBe(0);
    expect(stampsOf(redo(undone))[0]).toEqual([18_200]);
  });
});

describe("Shift+Enter", () => {
  it("inserts an empty timed line before the highlighted line, which stays highlighted", () => {
    const m = PLAIN();
    const next = stampGap(m, timingRows(m), 1, 21_000);
    const rows = timingRows(next);
    expect(rows.map((r) => r.line.text)).toEqual([
      "Harbour lights are coming on",
      "",
      "one by one along the wall",
      "Every boat is coming home",
    ]);
    expect(rows[1].line.stamps).toEqual([21_000]);
    expect(rows[1].line.edited).toBe(true);
    expect(highlightAfter(next)).toBe(2);
  });

  it("saves the gap as a new line and undoes in one step", () => {
    const m = PLAIN();
    const next = stampGap(m, timingRows(m), 0, 5_000);
    expect(toDoc(next).lines).toHaveLength(5);
    expect(rowLines(undo(next))).toEqual(rowLines(m));
  });
});

describe("Shift+Enter on a timed file", () => {
  it("lands the gap at its time, whichever line is highlighted", () => {
    const m = draftOf(doc([lyric("a", [1250]), lyric("b", [3000]), lyric("c", [5000])]));
    const next = stampGap(m, timingRows(m), 0, 2840);
    expect(timingRows(next).map((r) => r.line.stamps[0])).toEqual([1250, 2840, 3000, 5000]);
    expect(highlightAfter(next)).toBe(0);
  });
});

describe("Backspace", () => {
  it("moves the highlight up a line, never above the first", () => {
    expect(stepBack(3)).toBe(2);
    expect(stepBack(0)).toBe(0);
  });
});

describe("Alt+Up and Alt+Down", () => {
  it("move the highlighted line's stamp by a tenth of a second", () => {
    const m = draftOf(doc([lyric("a", [10_000]), lyric("b", [20_000])]));
    const rows = timingRows(m);
    expect(stampsOf(nudgeLine(m, rows, 1, NUDGE_MS))[1]).toEqual([20_100]);
    expect(stampsOf(nudgeLine(m, rows, 1, -NUDGE_MS))[1]).toEqual([19_900]);
  });

  it("keep the highlight on the nudged line", () => {
    const m = draftOf(doc([lyric("a", [10_000]), lyric("b", [20_000])]));
    expect(highlightAfter(nudgeLine(m, timingRows(m), 1, NUDGE_MS))).toBe(1);
  });

  it("clamp at 0, and a line already at 0 does not change", () => {
    const m = draftOf(doc([lyric("a", [50]), lyric("b", [0])]));
    const rows = timingRows(m);
    expect(stampsOf(nudgeLine(m, rows, 0, -NUDGE_MS))[0]).toEqual([0]);
    expect(nudgeLine(m, rows, 1, -NUDGE_MS)).toBe(m);
  });

  it("leave a line with no time alone", () => {
    const m = PLAIN();
    expect(nudgeLine(m, timingRows(m), 0, NUDGE_MS)).toBe(m);
  });
});

describe("Offset, whole song", () => {
  it("moves the draft's offset, not the stamps, in one undo step", () => {
    const m = draftOf(doc([lyric("a", [10_000])], 0));
    const rows = timingRows(m);
    const later = nudgeOffset(m, rows, 0, OFFSET_STEP_MS);
    expect(later.offsetMs).toBe(100);
    expect(stampsOf(later)[0]).toEqual([10_000]);
    expect(toDoc(later).offset_ms).toBe(100);
    expect(nudgeOffset(later, rows, 0, -2 * OFFSET_STEP_MS).offsetMs).toBe(-100);
    expect(undo(later).offsetMs).toBe(0);
  });

  it("keeps the highlight where it was", () => {
    const m = PLAIN();
    expect(highlightAfter(nudgeOffset(m, timingRows(m), 2, OFFSET_STEP_MS))).toBe(2);
  });

  it("stamps against the new offset afterwards", () => {
    const m = PLAIN();
    const shifted = nudgeOffset(m, timingRows(m), 0, 2 * OFFSET_STEP_MS);
    expect(stampsOf(stampLine(shifted, timingRows(shifted), 0, 1_000))[0]).toEqual([1_200]);
  });
});
