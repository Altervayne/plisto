// -- Test Imports --
import { describe, expect, it } from "vitest";

// -- Unit Imports --
import { heldAt, heldOffsets, offsetFrom, seedsAt } from "./heldMarks";

// -- Type Imports --
import type { WordUnit } from "../../lib/lyrics/wordMarks";

const unit = (from: number, startMs: number | null): WordUnit => ({
  text: "w",
  from,
  to: from + 1,
  join: false,
  split: false,
  startMs,
  endMs: null,
});

describe("heldMarks", () => {
  it("reads a held time against a moved start, snapped to 10 ms", () => {
    const offset = offsetFrom(10_500, 10_000);
    expect(heldAt(offset, 10_000)).toBe(10_500);
    expect(heldAt(offset, 9_553)).toBe(10_050);
  });

  it("gives seeds only to units with no stamp", () => {
    const offsets = new Map([
      [0, 0],
      [2, 1000],
      [4, 2000],
    ]);
    expect(seedsAt([unit(0, 10_000), unit(2, null), unit(4, null)], offsets, 10_450)).toEqual([null, 11_450, 12_450]);
  });

  it("lists seeds and a pending end as offsets from the start", () => {
    expect(heldOffsets([null, 11_000, 12_000], 11_500, 10_000)).toEqual([1000, 2000, 1500]);
    expect(heldOffsets([null], null, 10_000)).toEqual([]);
  });
});
