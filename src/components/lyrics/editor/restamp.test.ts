// -- Test Imports --
import { describe, expect, it } from "vitest";

// -- Unit Imports --
import { liveRestamp } from "./restamp";

// -- Type Imports --
import type { TimingRow } from "../../../state/lyrics/timing";

const rowOf = (row: number, stamp?: number) =>
  ({ row, line: { stamps: stamp == null ? [] : [stamp] }, breakBefore: false, end: null }) as unknown as TimingRow;

const restamp = { row: 2, wasMs: 4000, stampMs: 4410, seq: 1 };

describe("liveRestamp", () => {
  it("stays while the row still holds the stamp it wrote", () => {
    expect(liveRestamp(restamp, [rowOf(1, 1000), rowOf(2, 4410)])).toBe(restamp);
  });

  it("drops once the stamp changed, as after an undo", () => {
    expect(liveRestamp(restamp, [rowOf(2, 4000)])).toBeNull();
    expect(liveRestamp(restamp, [rowOf(2)])).toBeNull();
  });

  it("drops when rows shifted or another track's rows are listed", () => {
    expect(liveRestamp(restamp, [rowOf(3, 4410)])).toBeNull();
    expect(liveRestamp(restamp, [rowOf(2, 9000)])).toBeNull();
    expect(liveRestamp(restamp, [])).toBeNull();
  });

  it("is null without a restamp", () => {
    expect(liveRestamp(null, [rowOf(2, 4410)])).toBeNull();
  });
});
