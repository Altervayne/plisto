// -- Test Imports --
import { describe, expect, it } from "vitest";

// -- Unit Imports --
import { LOTS, YARN, YARN_COUNT, dyeLots, dyeYarns, fromLch, hueGap, toLch } from "./dyes";
import { makeGrid } from "../shared/coverPlay";

const S = 32;

/** An S x S cover from a colour per pixel, as a grid. */
function cover(at: (x: number, y: number) => [number, number, number]) {
  const d = new Uint8ClampedArray(S * S * 4);
  for (let y = 0; y < S; y++) for (let x = 0; x < S; x++) d.set([...at(x, y), 255], (y * S + x) * 4);
  return makeGrid(d, S, S, S);
}

describe("dyes", () => {
  it("goes to OKLCh and back", () => {
    const c = fromLch(toLch(180, 60, 40));
    expect(c[0]).toBeCloseTo(180, 0);
    expect(c[1]).toBeCloseTo(60, 0);
    expect(c[2]).toBeCloseTo(40, 0);
  });

  it("takes its first dye from the hue that fills the cover and finds a rare second one", () => {
    const y = dyeYarns(cover((x, j) => (x < 3 && j < 6 ? [230, 60, 40] : [30, 70, 190])), true);
    expect(hueGap(y[YARN.main][2], toLch(30, 70, 190)[2])).toBeLessThan(0.2);
    expect(hueGap(y[YARN.second][2], toLch(230, 60, 40)[2])).toBeLessThan(0.4);
  });

  it("weaves a grey cover in undyed wool", () => {
    for (const dark of [true, false]) {
      const y = dyeYarns(cover((x) => [x * 6, x * 6, x * 6]), dark);
      expect(y).toHaveLength(YARN_COUNT);
      for (const c of y) expect(c[1]).toBeLessThan(0.06);
    }
  });

  it("keeps a dark cloth's wool well clear of its ground whatever the cover", () => {
    for (const c of [[4, 4, 6], [250, 250, 250], [30, 70, 190]] as [number, number, number][]) {
      const y = dyeYarns(cover(() => c), true);
      expect(y[YARN.wool][0] - y[YARN.ground][0]).toBeGreaterThan(0.5);
      expect(y[YARN.main][0] - y[YARN.ground][0]).toBeGreaterThan(0.2);
    }
  });

  it("brightens each lot of a dye and keeps one lot of the grounds", () => {
    const lots = dyeLots(dyeYarns(cover(() => [30, 70, 190]), true));
    const sum = (y: number, t: number) => lots[(y * LOTS + t) * 3] + lots[(y * LOTS + t) * 3 + 1] + lots[(y * LOTS + t) * 3 + 2];
    for (let t = 1; t < LOTS; t++) {
      expect(sum(YARN.main, t)).toBeGreaterThan(sum(YARN.main, t - 1));
      expect(sum(YARN.ground, t)).toBe(sum(YARN.ground, 0));
    }
  });
});
