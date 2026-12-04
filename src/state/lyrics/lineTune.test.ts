// -- Test Imports --
import { describe, expect, it } from "vitest";

// -- Unit Imports --
import {
  BURST_MS,
  burstStep,
  defaultEnd,
  endBounds,
  lineSpan,
  startBounds,
  tuneEnd,
  tuneStart,
  typeStart,
} from "./lineTune";
import { draftOf, dropStep, isDirty, newDoc, rowLines, stampRow, toDoc, undo } from "../../lib/lyrics/draftModel";

// -- Type Imports --
import type { DraftModel } from "../../lib/lyrics/draftModel";
import type { LyricsDoc, LyricsLine, LyricsWord } from "../../types";

function lyric(text: string, stamps: number[] = [], words: LyricsWord[] = []): LyricsLine {
  return { raw: `raw:${text}`, stamps, words, text, tag: null, edited: false, ending: null };
}

function doc(lines: LyricsLine[], offsetMs = 0): LyricsDoc {
  return { ...newDoc(), lines, offset_ms: offsetMs, kind: "synced" };
}

const draft = (lines: LyricsLine[], offsetMs = 0) => draftOf(doc(lines, offsetMs));

const SONG_MS = 10000;
const opts = { durationMs: SONG_MS };

// a at 1 s ended at 2 s; b at 4 s with word stamps at 4 s and 4.6 s; c at 6 s; d unstamped.
const SONG = () =>
  draft([
    lyric("a", [1000]),
    lyric("", [2000]),
    lyric("so keep", [4000], [
      { time_ms: 4000, text: "so " },
      { time_ms: 4600, text: "keep" },
    ]),
    lyric("c", [6000]),
    lyric("d"),
  ]);

const times = (m: DraftModel) => rowLines(m).map((l) => l.stamps);
const wordTimes = (m: DraftModel, row: number) => rowLines(m)[row].words.map((w) => w.time_ms);

describe("a start's bounds", () => {
  it("meet the gap before it, and stop a step plus the word stamps short of the next line", () => {
    expect(startBounds(SONG(), 2, SONG_MS)).toEqual({
      min: { ms: 2000, at: 2000, why: "prevEnd" },
      max: { ms: 5390, at: 6000, why: "nextStart" },
    });
  });

  it("start at the song start and stop a step short of the line's own end", () => {
    expect(startBounds(SONG(), 0, SONG_MS)).toEqual({
      min: { ms: 0, at: 0, why: "songStart" },
      max: { ms: 1990, at: 2000, why: "ownEnd" },
    });
  });

  it("keep a step after the previous line's start, and run to the song end after the last stamp", () => {
    expect(startBounds(SONG(), 3, SONG_MS)).toEqual({
      min: { ms: 4010, at: 4000, why: "prevStart" },
      max: { ms: 10000, at: 10000, why: "songEnd" },
    });
  });

  it("span the whole song on an unstamped line", () => {
    expect(startBounds(SONG(), 4, SONG_MS)).toEqual({
      min: { ms: 0, at: 0, why: "songStart" },
      max: { ms: 10000, at: 10000, why: "songEnd" },
    });
  });

  it("read the stamps by time, so out-of-order lines hold too", () => {
    const m = draft([lyric("x", [5000]), lyric("y", [3000]), lyric("z", [8000])]);
    expect(startBounds(m, 1, SONG_MS)).toEqual({
      min: { ms: 0, at: 0, why: "songStart" },
      max: { ms: 4990, at: 5000, why: "nextStart" },
    });
    expect(startBounds(m, 2, SONG_MS).min).toEqual({ ms: 5010, at: 5000, why: "prevStart" });
  });

  it("count a line's other stamps, and hold a gap row the same way", () => {
    const repeated = draft([lyric("r", [1000, 9000]), lyric("s", [5000])]);
    expect(startBounds(repeated, 0, SONG_MS).max).toEqual({ ms: 4990, at: 5000, why: "nextStart" });
    expect(startBounds(repeated, 1, SONG_MS).max).toEqual({ ms: 8990, at: 9000, why: "nextStart" });
    const intro = draft([lyric("", [500]), lyric("a", [1000])]);
    expect(startBounds(intro, 0, SONG_MS).max).toEqual({ ms: 990, at: 1000, why: "nextStart" });
    expect(startBounds(intro, 1, SONG_MS).min).toEqual({ ms: 500, at: 500, why: "prevEnd" });
  });

  it("stop at the nearer of the own end and a stamp between them", () => {
    // y's stamp sits between a's start and its end, out of order.
    const m = draft([lyric("a", [1000]), lyric("", [3000]), lyric("y", [2000])]);
    expect(startBounds(m, 0, SONG_MS).max).toEqual({ ms: 1990, at: 2000, why: "nextStart" });
  });
});

describe("an end's bounds", () => {
  it("keep a step after the start and before the next stamp", () => {
    expect(endBounds(SONG(), 0, SONG_MS)).toEqual({
      min: { ms: 1010, at: 1000, why: "ownStart" },
      max: { ms: 3990, at: 4000, why: "nextStart" },
    });
  });

  it("keep a step after the last word stamp, the closing word end included", () => {
    expect(endBounds(SONG(), 2, SONG_MS)?.min).toEqual({ ms: 4610, at: 4000, why: "ownStart" });
    const closed = draft([
      lyric("so", [4000], [
        { time_ms: 4000, text: "so" },
        { time_ms: 4500, text: "" },
      ]),
    ]);
    expect(endBounds(closed, 0, SONG_MS)?.min.ms).toBe(4510);
  });

  it("run a step short of the song end after the last stamp", () => {
    expect(endBounds(SONG(), 3, SONG_MS)?.max).toEqual({ ms: 9990, at: 10000, why: "songEnd" });
  });

  it("do not exist on a gap, an unstamped line, or a line with several stamps", () => {
    expect(endBounds(SONG(), 1, SONG_MS)).toBeNull();
    expect(endBounds(SONG(), 4, SONG_MS)).toBeNull();
    expect(endBounds(draft([lyric("r", [1000, 9000])]), 0, SONG_MS)).toBeNull();
  });
});

describe("tuning a start", () => {
  it("moves the line and its word stamps, leaving every other line the file's own", () => {
    const m = SONG();
    const { model, stop } = tuneStart(m, 2, 4503, opts);
    expect(stop).toBeNull();
    expect(times(model)[2]).toEqual([4500]);
    expect(wordTimes(model, 2)).toEqual([4500, 5100]);
    [0, 1, 3, 4].forEach((i) => expect(toDoc(model).lines[i]).toBe(m.base.lines[i]));
    expect(model.past).toHaveLength(1);
  });

  it("is held at each neighbour and says which", () => {
    const early = tuneStart(SONG(), 2, 1500, opts);
    expect(times(early.model)[2]).toEqual([2000]);
    expect(early.stop?.why).toBe("prevEnd");
    const late = tuneStart(SONG(), 2, 5800, opts);
    expect(times(late.model)[2]).toEqual([5390]);
    expect(wordTimes(late.model, 2)).toEqual([5390, 5990]);
    expect(late.stop).toEqual({ ms: 5390, at: 6000, why: "nextStart" });
    expect(tuneStart(SONG(), 0, 2500, opts).stop?.why).toBe("ownEnd");
    expect(tuneStart(SONG(), 3, 20000, opts).stop?.why).toBe("songEnd");
  });

  it("is no step when the value does not change", () => {
    const m = SONG();
    expect(tuneStart(m, 2, 4000, opts).model).toBe(m);
    expect(tuneStart(m, 2, 4004, opts).model).toBe(m);
  });

  it("makes a whole drag one undo step with merge", () => {
    const m = SONG();
    const first = tuneStart(m, 2, 4200, opts);
    expect(first.step).toBe(first.model.past[0]);
    const second = tuneStart(first.model, 2, 4400, { ...opts, merge: first.step });
    expect(second.step).toBeNull();
    const next = tuneStart(second.model, 2, 4300, { ...opts, merge: first.step }).model;
    expect(next.past).toHaveLength(1);
    expect(times(next)[2]).toEqual([4300]);
    expect(rowLines(undo(next))).toEqual(rowLines(m));
  });

  it("settles back to the file line when tuned back", () => {
    const m = SONG();
    const there = tuneStart(m, 2, 4500, opts);
    const back = tuneStart(there.model, 2, 4000, { ...opts, merge: there.step }).model;
    expect(back.entries[2].line).toBe(m.base.lines[2]);
    expect(isDirty(back)).toBe(false);
  });

  it("leaves no undo step for a drag let go where it began", () => {
    const m = SONG();
    const there = tuneStart(m, 2, 4500, opts);
    const back = tuneStart(there.model, 2, 4000, { ...opts, merge: there.step }).model;
    const settled = dropStep(back, there.step);
    expect(settled.past).toHaveLength(m.past.length);
    expect(settled.future).toHaveLength(0);
    expect(settled.entries[2].line).toBe(m.base.lines[2]);
  });

  it("stamps an unstamped line anywhere in the song", () => {
    const { model, stop } = tuneStart(SONG(), 4, 500, opts);
    expect(stop).toBeNull();
    expect(times(model)[4]).toEqual([500]);
  });

  it("leaves a line with no room where it is", () => {
    // b sits a step after a, a step before c: nowhere to go.
    const m = draft([lyric("a", [1000]), lyric("b", [1010]), lyric("c", [1020])]);
    const { model, stop } = tuneStart(m, 1, 1200, opts);
    expect(model).toBe(m);
    expect(stop?.why).toBe("nextStart");
  });

  it("runs to 99:59.99 while the length is unknown", () => {
    const { model, stop } = tuneStart(SONG(), 3, 50000, { durationMs: 0 });
    expect(stop).toBeNull();
    expect(times(model)[3]).toEqual([50000]);
    const far = tuneEnd(SONG(), 3, 1e12, { durationMs: 0 });
    expect(far.stop).toEqual({ ms: 5999980, at: 5999990, why: "songEnd" });
  });

  it("never folds a gesture into a step another edit pushed", () => {
    // Enter stamps row 4; a drag on row 0 starts on the current value, so its first move is no step.
    const entered = stampRow(SONG(), 4, 8000, 4);
    const first = tuneStart(entered, 0, 1000, opts);
    expect(first.step).toBeNull();
    const second = tuneStart(first.model, 0, 1200, { ...opts, merge: first.step });
    expect(second.model.past).toHaveLength(2);
    expect(times(undo(second.model))).toEqual(times(entered));
    // A step from an earlier gesture, with an Enter since, is not joined either.
    const old = tuneStart(SONG(), 0, 1200, opts);
    const later = stampRow(old.model, 4, 8000, 4);
    expect(tuneStart(later, 0, 1400, { ...opts, merge: old.step }).model.past).toHaveLength(3);
  });
});

describe("the offset", () => {
  it("moves the song end and start into file time", () => {
    // +5 s: play 0 to 10 s is file 5 s to 15 s.
    const later = draft([lyric("a", [6000])], 5000);
    expect(startBounds(later, 0, SONG_MS)).toEqual({
      min: { ms: 5000, at: 5000, why: "songStart" },
      max: { ms: 15000, at: 15000, why: "songEnd" },
    });
    expect(endBounds(later, 0, SONG_MS)?.max.ms).toBe(14990);
    expect(times(tuneStart(later, 0, 14000, opts).model)[0]).toEqual([14000]);
    // -5 s: play 0 to 10 s is file 0 to 5 s.
    const earlier = draft([lyric("a", [1000])], -5000);
    expect(startBounds(earlier, 0, SONG_MS)).toEqual({
      min: { ms: 0, at: 0, why: "songStart" },
      max: { ms: 5000, at: 5000, why: "songEnd" },
    });
    expect(tuneEnd(earlier, 0, 8000, opts).stop?.why).toBe("songEnd");
    expect(lineSpan(earlier, 0, SONG_MS).endMs).toBe(5000);
  });
});

describe("a line already outside its bounds", () => {
  it("moves back toward them, never further out", () => {
    // Two lines on one stamp: the second sits below its min, a step after the first.
    const twins = draft([lyric("a", [1000]), lyric("b", [1000])]);
    const down = tuneStart(twins, 1, 990, opts);
    expect(down.model).toBe(twins);
    expect(down.stop?.why).toBe("prevStart");
    expect(times(tuneStart(twins, 1, 1010, opts).model)[1]).toEqual([1010]);
    // A stamp past the end of a 60 s song.
    const past = draft([lyric("a", [70000])]);
    const out = tuneStart(past, 0, 70100, { durationMs: 60000 });
    expect(out.model).toBe(past);
    expect(out.stop?.why).toBe("songEnd");
    expect(times(tuneStart(past, 0, 69900, { durationMs: 60000 }).model)[0]).toEqual([69900]);
  });
});

describe("word stamps before the start", () => {
  it("hold the start so none falls below 0, and a drag there and back is the file again", () => {
    const m = draft([
      lyric("so keep", [1000], [
        { time_ms: 500, text: "so " },
        { time_ms: 1200, text: "keep" },
      ]),
    ]);
    expect(startBounds(m, 0, SONG_MS).min).toEqual({ ms: 500, at: 0, why: "songStart" });
    const there = tuneStart(m, 0, 200, opts);
    expect(there.stop?.why).toBe("songStart");
    expect(wordTimes(there.model, 0)).toEqual([0, 700]);
    const back = tuneStart(there.model, 0, 1000, { ...opts, merge: there.step }).model;
    expect(wordTimes(back, 0)).toEqual([500, 1200]);
    expect(back.entries[0].line).toBe(m.base.lines[0]);
    expect(isDirty(back)).toBe(false);
  });
});

describe("word times held outside the file", () => {
  // Line 10.00, next 14.00, four seeds at 10.00 to 13.00: offsets 0 to 3000 from the start.
  const held = [0, 1000, 2000, 3000];
  const line = () => draft([lyric("one two three four", [10_000]), lyric("next", [14_000])]);

  it("keep a start from carrying them past the next stamp", () => {
    const base = line();
    const long = { durationMs: 60_000 };
    expect(startBounds(base, 0, 60_000, held).max.ms).toBe(14_000 - 10 - 3000);
    const r = tuneStart(base, 0, 13_500, { ...long, held });
    expect(times(r.model)[0]).toEqual([10_990]);
    expect(r.stop?.why).toBe("nextStart");
    // Without them the start goes where it is asked.
    expect(times(tuneStart(base, 0, 13_500, long).model)[0]).toEqual([13_500]);
  });

  it("keep an end after them", () => {
    const base = line();
    expect(endBounds(base, 0, 60_000, held)?.min.ms).toBe(13_010);
  });
});

describe("a gap that ends a line", () => {
  it("tunes as that line's end, held after its word stamps", () => {
    const m = SONG();
    // Row 1 is a's end; b's end would be a new row, so give b one.
    const ended = tuneEnd(m, 2, 5000, opts).model;
    expect(startBounds(ended, 3, SONG_MS)).toEqual(endBounds(ended, 2, SONG_MS));
    const held = tuneStart(ended, 3, 4300, opts);
    expect(held.stop?.why).toBe("ownStart");
    expect(times(held.model)[3]).toEqual([4610]);
    expect(held.model.caret).toEqual({ row: 3, at: 0 });
  });
});

describe("tuning an end", () => {
  it("moves the end, held after the start and before the next line", () => {
    const moved = tuneEnd(SONG(), 0, 2500, opts);
    expect(moved.stop).toBeNull();
    expect(times(moved.model)[1]).toEqual([2500]);
    expect(tuneEnd(SONG(), 0, 500, opts).stop).toEqual({ ms: 1010, at: 1000, why: "ownStart" });
    const late = tuneEnd(SONG(), 0, 5000, opts);
    expect(times(late.model)[1]).toEqual([3990]);
    expect(late.stop?.why).toBe("nextStart");
  });

  it("leaves the word stamps where they are", () => {
    const { model } = tuneEnd(SONG(), 2, 5000, opts);
    expect(wordTimes(model, 2)).toEqual([4000, 4600]);
  });

  it("adds an end on the last line, held at the song end, the caret staying on the line", () => {
    const { model, stop } = tuneEnd(SONG(), 3, 20000, opts);
    expect(stop?.why).toBe("songEnd");
    expect(times(model)[4]).toEqual([9990]);
    expect(model.caret).toEqual({ row: 3, at: 0 });
  });

  it("makes a drag one undo step with merge, and an unchanged end no step", () => {
    const m = SONG();
    const first = tuneEnd(m, 0, 2200, opts);
    const next = tuneEnd(first.model, 0, 2600, { ...opts, merge: first.step }).model;
    expect(next.past).toHaveLength(1);
    expect(rowLines(undo(next))).toEqual(rowLines(m));
    expect(tuneEnd(m, 0, 2000, opts).model).toBe(m);
  });

  it("stays put on a row that cannot take an end", () => {
    const m = SONG();
    expect(tuneEnd(m, 1, 3000, opts)).toEqual({ model: m, stop: null, step: null });
  });
});

describe("a typed start", () => {
  it("at or past the line's end drops the end in one step", () => {
    const m = SONG();
    const past = typeStart(m, 0, 2500, opts);
    expect(past.endDropped).toBe(true);
    expect(past.stop).toBeNull();
    expect(rowLines(past.model).map((l) => [l.text, l.stamps])).toEqual([
      ["a", [2500]],
      ["so keep", [4000]],
      ["c", [6000]],
      ["d", []],
    ]);
    expect(past.model.past).toHaveLength(1);
    expect(rowLines(undo(past.model))).toEqual(rowLines(m));
    expect(typeStart(m, 0, 2000, opts).endDropped).toBe(true);
  });

  it("past the end is still held before the next line", () => {
    const { model, stop, endDropped } = typeStart(SONG(), 0, 5000, opts);
    expect(endDropped).toBe(true);
    expect(times(model)[0]).toEqual([3990]);
    expect(stop?.why).toBe("nextStart");
  });

  it("past the end takes the line's word stamps along, held before the next line", () => {
    const m = draft([
      lyric("so keep", [1000], [
        { time_ms: 1000, text: "so " },
        { time_ms: 4000, text: "keep" },
      ]),
      lyric("", [5000]),
      lyric("next", [8000]),
    ]);
    const typed = typeStart(m, 0, 5500, opts);
    expect(typed.endDropped).toBe(true);
    expect(typed.stop?.why).toBe("nextStart");
    expect(times(typed.model)).toEqual([[4990], [8000]]);
    expect(wordTimes(typed.model, 0)).toEqual([4990, 7990]);
    expect(typed.model.past).toHaveLength(1);
    expect(typed.step).toBe(typed.model.past[0]);
    expect(rowLines(undo(typed.model))).toEqual(rowLines(m));
  });

  it("before the end tunes as a drag does", () => {
    const typed = typeStart(SONG(), 0, 1500, opts);
    expect(typed.endDropped).toBe(false);
    expect(times(typed.model).slice(0, 2)).toEqual([[1500], [2000]]);
    expect(typeStart(SONG(), 3, 20000, opts).stop?.why).toBe("songEnd");
  });
});

describe("the end Add end places", () => {
  it("sits a little after the start, short of the next stamp", () => {
    expect(defaultEnd(SONG(), 3, SONG_MS)).toBe(9500);
    expect(defaultEnd(draft([lyric("a", [1000]), lyric("b", [3000])]), 0, SONG_MS)).toBe(2800);
  });

  it("keeps a step after the start in a crowded spot, and is null with no room", () => {
    expect(defaultEnd(draft([lyric("a", [1000]), lyric("b", [1100])]), 0, SONG_MS)).toBe(1010);
    expect(defaultEnd(draft([lyric("a", [1000]), lyric("b", [1010])]), 0, SONG_MS)).toBeNull();
    expect(defaultEnd(SONG(), 1, SONG_MS)).toBeNull();
  });

  it("keeps a step after the line's word stamps", () => {
    const m = draft([
      lyric("so keep", [4000], [
        { time_ms: 4000, text: "so " },
        { time_ms: 4600, text: "keep" },
      ]),
      lyric("c", [4700]),
    ]);
    expect(defaultEnd(m, 0, SONG_MS)).toBe(4610);
  });
});

describe("a nudge burst", () => {
  it("joins the same control on the same row within the burst window, while its step is the last", () => {
    const m = SONG();
    const nudged = tuneStart(m, 2, 4010, opts);
    const step = nudged.step!;
    const last = { key: "start", row: 2, at: 1000, step };
    const after = nudged.model;
    expect(burstStep(null, "start", 2, 1000, after)).toBeNull();
    expect(burstStep(last, "start", 2, 1000 + BURST_MS - 1, after)).toBe(step);
    expect(burstStep(last, "start", 2, 1000 + BURST_MS, after)).toBeNull();
    expect(burstStep(last, "end", 2, 1100, after)).toBeNull();
    expect(burstStep(last, "start", 3, 1100, after)).toBeNull();
    const merged = tuneStart(after, 2, 4020, { ...opts, merge: burstStep(last, "start", 2, 1100, after) });
    expect(merged.model.past).toHaveLength(1);
  });

  it("is broken by any other edit, an Enter or an undo", () => {
    const nudged = tuneStart(SONG(), 0, 1010, opts);
    const last = { key: "start", row: 0, at: 1000, step: nudged.step! };
    const entered = stampRow(nudged.model, 4, 8000, 4);
    expect(burstStep(last, "start", 0, 1100, entered)).toBeNull();
    expect(burstStep(last, "start", 0, 1100, undo(nudged.model))).toBeNull();
  });
});

describe("a line's span", () => {
  it("runs from the start to the end, or on to the next stamp or the song end", () => {
    const m = SONG();
    expect(lineSpan(m, 0, SONG_MS)).toEqual({ startMs: 1000, endMs: 2000, openRun: false, prev: null, nextMs: 4000 });
    expect(lineSpan(m, 2, SONG_MS)).toEqual({
      startMs: 4000,
      endMs: 6000,
      openRun: true,
      prev: { at: 2000, why: "prevEnd" },
      nextMs: 6000,
    });
    expect(lineSpan(m, 3, SONG_MS)).toEqual({
      startMs: 6000,
      endMs: 10000,
      openRun: true,
      prev: { at: 4000, why: "prevStart" },
      nextMs: null,
    });
    expect(lineSpan(m, 4, SONG_MS)).toEqual({ startMs: null, endMs: null, openRun: false, prev: null, nextMs: null });
  });
});
