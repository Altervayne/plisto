// -- Test Imports --
import { describe, expect, it } from "vitest";

// -- Unit Imports --
import { readPeaks } from "./peaksWire";

function wire(durationSecs: number, pairs: number[], count = pairs.length / 2): ArrayBuffer {
  const buf = new ArrayBuffer(12 + pairs.length);
  const view = new DataView(buf);
  view.setFloat64(0, durationSecs, true);
  view.setUint32(8, count, true);
  pairs.forEach((v, i) => view.setInt8(12 + i, v));
  return buf;
}

describe("readPeaks", () => {
  it("splits the pairs into min and max and converts the duration", () => {
    const peaks = readPeaks(wire(12.5, [-127, 127, -64, 32]));
    expect(peaks?.durationMs).toBe(12500);
    expect(Array.from(peaks!.min)).toEqual([-127, -64]);
    expect(Array.from(peaks!.max)).toEqual([127, 32]);
  });

  it("reads a zero-count body", () => {
    const peaks = readPeaks(wire(3, []));
    expect(peaks?.min.length).toBe(0);
    expect(peaks?.durationMs).toBe(3000);
  });

  it("refuses an empty, short or inconsistent buffer", () => {
    expect(readPeaks(new ArrayBuffer(0))).toBeNull();
    expect(readPeaks(new ArrayBuffer(11))).toBeNull();
    expect(readPeaks(wire(1, [1, 2], 2))).toBeNull();
    expect(readPeaks(wire(Number.NaN, [1, 2]))).toBeNull();
  });
});
