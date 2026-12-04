// -- Test Imports --
import { describe, expect, it } from "vitest";

// -- Unit Imports --
import { wordLane } from "./wordLane";

// -- Type Imports --
import type { WordUnit } from "../../../lib/lyrics/wordMarks";
import type { WordLaneInput } from "./wordLane";

const unit = (text: string, from: number, startMs: number | null, endMs: number | null = null): WordUnit => ({
  text,
  from,
  to: from + text.length,
  join: false,
  split: false,
  startMs,
  endMs,
});

const UNITS = [unit("one", 0, 10_000), unit("by", 4, 10_500), unit("one", 7, null)];

const lane = (over: Partial<WordLaneInput> = {}) =>
  wordLane({
    units: UNITS,
    seeds: [null, null, null],
    stale: new Set(),
    pendingEnd: null,
    cur: 0,
    lineEndMs: 12_000,
    offsetMs: 0,
    endLabel: "End of line",
    ...over,
  });

describe("wordLane", () => {
  it("runs each stamped unit to the next timed one, the last to the line's end", () => {
    const { blocks } = lane({ seeds: [null, null, 11_000] });
    expect(blocks.map((b) => [b.startMs, b.endMs])).toEqual([
      [10_000, 10_500],
      [10_500, 11_000],
      [11_000, 12_000],
    ]);
    expect(blocks.map((b) => b.seed)).toEqual([false, false, true]);
  });

  it("skips a unit with neither stamp nor seed", () => {
    const { blocks } = lane();
    expect(blocks).toHaveLength(2);
    expect(blocks[1].endMs).toBe(12_000);
  });

  it("keeps a stepped-back stamp, marked stale, and runs the unit before it past it", () => {
    const { blocks } = lane({ stale: new Set([1]) });
    expect(blocks[0].endMs).toBe(12_000);
    expect(blocks[1].stale).toBe(true);
  });

  it("ends a unit at its own end mark, or at a pending end", () => {
    const own = lane({ units: [unit("a", 0, 1000, 1400), unit("b", 2, 2000)], seeds: [null, null], lineEndMs: 3000 });
    expect(own.blocks[0].endMs).toBe(1400);
    const pending = lane({ pendingEnd: { unit: 0, ms: 10_300 } });
    expect(pending.blocks[0]).toMatchObject({ endMs: 10_300, pending: true });
  });

  it("draws in play time and tips the highlighted boundary", () => {
    const shifted = lane({ offsetMs: 200, cur: 1 });
    expect(shifted.blocks[0].startMs).toBe(9800);
    expect(shifted.focus).toEqual({ ms: 10_300, text: "by" });
    expect(lane({ cur: 3 }).focus).toEqual({ ms: 12_000, text: "End of line" });
    expect(lane({ cur: 2 }).focus).toBeNull();
  });
});

