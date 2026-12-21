// -- Test Imports --
import { describe, expect, it } from "vitest";

// -- Unit Imports --
import { throwFilm } from "./throw";

// -- Type Imports --
import type { Home } from "../shared/coverPlay";

const tile = (x: number, y: number, s: number): Home => ({ r: [x, y, s, s], x, y, w: s, h: s, cx: x + s / 2, cy: y + s / 2, rad: 12 });

describe("throwFilm", () => {
  it("throws two walls when the words stand under the tile", () => {
    expect(throwFilm({ hush: [[380, 460, 240, 60]] }, tile(330, 90, 340), 1000, 680).axis).toBe(0);
  });

  it("throws a floor and a ceiling when the words stand beside it", () => {
    expect(throwFilm({ hush: [[640, 220, 500, 200]] }, tile(140, 125, 400), 1280, 800).axis).toBe(1);
  });

  it("throws a floor from a small tile, whatever stands round it", () => {
    const t = throwFilm({ hush: [[160, 60, 300, 60]] }, tile(45, 45, 105), 1280, 800);
    expect(t.axis).toBe(1);
    expect(t.lanes).toBeGreaterThan(100);
  });
});
