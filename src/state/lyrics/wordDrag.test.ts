// -- Test Imports --
import { describe, expect, it } from "vitest";

// -- Unit Imports --
import { boundaryRange, dragBoundary, wordGrips } from "./wordDrag";
import {
  endWordBefore,
  inLine,
  pendingMisfit,
  seedsOf,
  setBoundary,
  stampLineEnd,
  stampWord,
  wordRows,
} from "./wordTiming";
import { draftOf, dropStep, newDoc, rowLines, undo } from "../../lib/lyrics/draftModel";
import { unitsOf } from "../../lib/lyrics/wordMarks";

// -- Type Imports --
import type { DraftModel } from "../../lib/lyrics/draftModel";
import type { LyricsLine } from "../../types";

function lyric(text: string, stamps: number[] = []): LyricsLine {
  return { raw: `raw:${text}`, stamps, words: [], text, tag: null, edited: false, ending: null };
}

// Two timed lines: five words from 18.2 s, the next line at 23.5 s.
const HARBOUR = () =>
  draftOf({
    ...newDoc(),
    lines: [lyric("Harbour lights are coming on", [18_200]), lyric("home", [23_500])],
    offset_ms: 0,
    kind: "synced",
  });

const rowAt = (m: DraftModel) => wordRows(m)[0];
const unitsAt = (m: DraftModel) => unitsOf(rowAt(m).line);
const startsAt = (m: DraftModel) => unitsAt(m).map((u) => u.startMs);
const none = (m: DraftModel) => unitsAt(m).map(() => null);

function tap(m: DraftModel, times: number[]): DraftModel {
  return times.reduce((acc, ms, j) => stampWord(acc, rowAt(acc), unitsAt(acc), j, ms) ?? acc, m);
}

const TAPPED = () => tap(HARBOUR(), [18_300, 18_900, 19_600, 20_100, 20_800]);

describe("a word boundary's drag range", () => {
  it("runs between the stamped words around it, one step clear of each", () => {
    const m = TAPPED();
    expect(boundaryRange(rowAt(m), unitsAt(m), none(m), 2)).toEqual({
      min: { ms: 18_910, at: 18_900, why: "prevWordStart" },
      max: { ms: 20_090, at: 20_100, why: "nextWord" },
    });
  });

  it("leaves the line's own edges to the line handles", () => {
    const m = TAPPED();
    expect(boundaryRange(rowAt(m), unitsAt(m), none(m), 0)).toBeNull();
    expect(boundaryRange(rowAt(m), unitsAt(m), none(m), 5)).toBeNull();
    expect(wordGrips(rowAt(m), unitsAt(m), none(m)).map((g) => g.b)).toEqual([1, 2, 3, 4]);
  });

  it("starts at the line's stamp with no timed word before, and stops short of the next line", () => {
    const m0 = HARBOUR();
    const m = stampWord(m0, rowAt(m0), unitsAt(m0), 2, 19_600) as DraftModel;
    expect(boundaryRange(rowAt(m), unitsAt(m), none(m), 2)).toEqual({
      min: { ms: 18_210, at: 18_200, why: "ownStart" },
      max: { ms: 23_490, at: 23_500, why: "nextStart" },
    });
  });

  it("is held by the word before's end, and the last word by the line's closing end", () => {
    let m = tap(HARBOUR(), [18_300, 18_900, 19_600]);
    m = endWordBefore(m, rowAt(m), unitsAt(m), 2, 19_200) as DraftModel;
    const min = boundaryRange(rowAt(m), unitsAt(m), none(m), 2)?.min;
    expect(min).toEqual({ ms: 19_200, at: 19_200, why: "prevWordEnd" });
    const all = TAPPED();
    const closed = stampLineEnd(all, rowAt(all), unitsAt(all), 22_000) as DraftModel;
    expect(boundaryRange(rowAt(closed), unitsAt(closed), none(closed), 4)?.max).toEqual({
      ms: 21_990,
      at: 22_000,
      why: "ownEnd",
    });
  });

  it("stays inside the line when a word after it was stamped past the next line", () => {
    const m = tap(HARBOUR(), [18_300, 18_900, 19_600, 20_100, 24_000]);
    expect(boundaryRange(rowAt(m), unitsAt(m), none(m), 3)?.max).toEqual({ ms: 23_490, at: 23_500, why: "nextStart" });
  });

  it("lists seeded words, which a drag stamps one at a time", () => {
    const m = HARBOUR();
    const seeds = seedsOf(rowAt(m), unitsAt(m));
    expect(wordGrips(rowAt(m), unitsAt(m), seeds).map((g) => g.ms)).toEqual(seeds.slice(1));
    const r = dragBoundary(m, rowAt(m), unitsAt(m), seeds, 2, seeds[2] + 40);
    expect(startsAt(r.model).filter((s) => s != null)).toEqual([seeds[2] + 40]);
  });
});

describe("dragging a word boundary", () => {
  it("snaps to the file's step and holds at a bound, saying which", () => {
    const m = TAPPED();
    const row = rowAt(m);
    const units = unitsAt(m);
    expect(startsAt(dragBoundary(m, row, units, none(m), 2, 19_704).model)[2]).toBe(19_700);
    const late = dragBoundary(m, row, units, none(m), 2, 30_000);
    expect(late.stop?.why).toBe("nextWord");
    expect(startsAt(late.model)[2]).toBe(20_090);
    const early = dragBoundary(m, row, units, none(m), 1, 0);
    expect(early.stop?.why).toBe("prevWordStart");
    expect(startsAt(early.model)[1]).toBe(18_310);
  });

  it("never leaves the line, whatever the pointer asks", () => {
    const m = tap(HARBOUR(), [18_300, 18_900, 19_600, 20_100, 24_000]);
    for (const ms of [-5_000, 0, 18_000, 23_495, 23_500, 99_000]) {
      for (const b of [1, 2, 3, 4]) {
        const r = dragBoundary(m, rowAt(m), unitsAt(m), none(m), b, ms);
        expect(inLine(rowAt(m), startsAt(r.model)[b] as number)).toBe(true);
      }
    }
  });

  it("is one undo step: later moves fold into the step the first one pushed", () => {
    const m = TAPPED();
    const first = dragBoundary(m, rowAt(m), unitsAt(m), none(m), 2, 19_700);
    expect(first.step).not.toBeNull();
    expect(first.model.past).toHaveLength(m.past.length + 1);
    const a = first.model;
    const second = dragBoundary(a, rowAt(a), unitsAt(a), none(a), 2, 19_900, first.step);
    expect(second.step).toBeNull();
    expect(second.model.past).toHaveLength(a.past.length);
    expect(startsAt(second.model)[2]).toBe(19_900);
    expect(startsAt(undo(second.model))).toEqual(startsAt(m));
    // The line after keeps the file's own object.
    expect(rowLines(second.model)[1]).toBe(rowLines(m)[1]);
  });

  it("leaves no step when let go where it began", () => {
    const m = TAPPED();
    const first = dragBoundary(m, rowAt(m), unitsAt(m), none(m), 2, 19_900);
    const a = first.model;
    const back = dragBoundary(a, rowAt(a), unitsAt(a), none(a), 2, 19_600, first.step).model;
    const settled = dropStep(back, first.step);
    expect(settled.past).toHaveLength(m.past.length);
    expect(rowLines(settled)[0]).toBe(rowLines(m)[0]);
  });

  it("takes its own step once another edit came after the drag's", () => {
    const m = TAPPED();
    const first = dragBoundary(m, rowAt(m), unitsAt(m), none(m), 2, 19_700);
    const other = dragBoundary(first.model, rowAt(first.model), unitsAt(first.model), none(m), 3, 20_200);
    const b = other.model;
    const again = dragBoundary(b, rowAt(b), unitsAt(b), none(b), 2, 19_800, first.step);
    expect(again.step).not.toBeNull();
    expect(again.model.past).toHaveLength(m.past.length + 3);
  });
});

describe("pause ends around a word boundary", () => {
  // "lights" ends at 19.2 s, a pause before "are" at 19.6 s.
  const PAUSED = () => {
    const m = tap(HARBOUR(), [18_300, 18_900, 19_600]);
    return endWordBefore(m, rowAt(m), unitsAt(m), 2, 19_200) as DraftModel;
  };

  it("keep a word's start a step before its own pause end, for the drag and the keys alike", () => {
    const m = PAUSED();
    expect(boundaryRange(rowAt(m), unitsAt(m), none(m), 1)?.max).toEqual({ ms: 19_190, at: 19_200, why: "ownWordEnd" });
    const dragged = dragBoundary(m, rowAt(m), unitsAt(m), none(m), 1, 19_500);
    expect(dragged.stop?.why).toBe("ownWordEnd");
    expect(startsAt(dragged.model)[1]).toBe(19_190);
    const keyed = setBoundary(m, rowAt(m), unitsAt(m), none(m), 1, 19_500);
    expect(keyed.exact).toBe(false);
    expect(startsAt(keyed.model)[1]).toBe(19_190);
  });

  it("hold the word a pending end belongs to, and the word after it", () => {
    const m = tap(HARBOUR(), [18_300, 18_900]);
    const pending = { unit: 1, ms: 19_200 };
    const own = dragBoundary(m, rowAt(m), unitsAt(m), none(m), 1, 20_000, null, pending);
    expect(own.stop?.why).toBe("ownWordEnd");
    expect(startsAt(own.model)[1]).toBe(19_190);
    const keyed = setBoundary(m, rowAt(m), unitsAt(m), none(m), 1, 20_000, null, pending);
    expect(startsAt(keyed.model)[1]).toBe(19_190);
    const seeds = seedsOf(rowAt(m), unitsAt(m)).map((s, j) => (j === 2 ? s : null));
    const after = boundaryRange(rowAt(m), unitsAt(m), seeds, 2, pending)?.min;
    expect(after).toEqual({ ms: 19_200, at: 19_200, why: "prevWordEnd" });
  });

  it("drop a pending end its word now starts after, when the next word is stamped", () => {
    const m0 = tap(HARBOUR(), [18_300, 18_900]);
    const pending = { unit: 1, ms: 19_200 };
    // The word moved past its pending end by a path that does not hold it.
    const m = setBoundary(m0, rowAt(m0), unitsAt(m0), none(m0), 1, 20_000).model;
    expect(pendingMisfit(rowAt(m), unitsAt(m), pending)).toBe("beforeStart");
    const out = stampWord(m, rowAt(m), unitsAt(m), 2, 21_000, new Set(), pending) as DraftModel;
    expect(startsAt(out)[2]).toBe(21_000);
    expect(unitsAt(out)[1].endMs).toBeNull();
  });
});
