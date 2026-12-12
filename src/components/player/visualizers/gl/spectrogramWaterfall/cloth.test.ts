// -- Test Imports --
import { describe, expect, it } from "vitest";

// -- Unit Imports --
import { BANDS, ROWS, ROW_RATE, createCloth, levelAt, stepCloth } from "./cloth";
import { rowAge } from "./ribbon";
import { restSignal } from "../../../../../state/player/visualSignal";

// -- Type Imports --
import type { Cloth, ClothSignal } from "./cloth";

const sig = (v: number, beat = 0): ClothSignal => ({ ...restSignal(), bands: new Float32Array(BANDS).fill(v), beat });

function run(m: Cloth, s: ClothSignal, secs: number, dt: number) {
  const n = Math.round(secs / dt);
  for (let i = 0; i < n; i++) stepCloth(m, s, i * dt, dt, false);
}

describe("stepCloth rows", () => {
  it("pushes rows at the fixed rate counted from dt, whatever the frame length", () => {
    const heads = [1 / 60, 1 / 30, 1 / 120].map((dt) => {
      const m = createCloth();
      run(m, sig(0.5), 1, dt);
      return (ROWS - m.head) % ROWS;
    });
    for (const h of heads) expect(h).toBe(ROW_RATE);
  });

  it("draws the same history from the same frames", () => {
    const a = createCloth();
    const b = createCloth();
    for (const m of [a, b]) {
      for (let i = 0; i < 90; i++) stepCloth(m, sig(0.2 + 0.7 * ((i * 7) % 10) / 10), i / 60, 1 / 60, false);
    }
    expect(Array.from(a.rows)).toEqual(Array.from(b.rows));
    expect(a.head).toBe(b.head);
    expect(a.acc).toBe(b.acc);
  });

  it("pushes nothing at dt 0 and keeps the ring in bounds after a long stall", () => {
    const m = createCloth();
    stepCloth(m, sig(0.5), 0, 0, false);
    expect(m.head).toBe(0);
    stepCloth(m, sig(0.5), 0, 60, false);
    expect(m.head).toBeGreaterThanOrEqual(0);
    expect(m.head).toBeLessThan(ROWS);
    expect(m.acc).toBeLessThan(1);
  });

  it("seeds the whole history for a still, and starts empty when live", () => {
    const still = createCloth();
    stepCloth(still, sig(0.8), 0, 0, true);
    expect(levelAt(still, 200, 5)).toBeGreaterThan(0.5);
    const live = createCloth();
    stepCloth(live, sig(0.8), 0, 0, false);
    expect(levelAt(live, 200, 5)).toBe(0);
  });
});

describe("a swelling", () => {
  it("is read from older rows as time passes, so it travels away from the cover", () => {
    const m = createCloth();
    for (let i = 0; i < 12; i++) stepCloth(m, sig(0.1), i / 60, 1 / 60, false);
    stepCloth(m, sig(1), 0.2, 1 / 24, false);
    for (let i = 0; i < 3; i++) stepCloth(m, sig(0.1), 0.2 + i / 60, 1 / 24, false);
    // The share of the arm where the swelling shows: the largest level over the samples.
    const peak = () => {
      let at = 0;
      let top = -1;
      for (let j = 0; j <= 150; j++) {
        const l = levelAt(m, rowAge(120, 0.85, j / 150, m.acc), 0);
        if (l > top) {
          top = l;
          at = j;
        }
      }
      return at;
    };
    const first = peak();
    for (let i = 0; i < 6; i++) stepCloth(m, sig(0.1), 1 + i / 60, 1 / 24, false);
    expect(peak()).toBeGreaterThan(first);
  });

  it("sits at an older row further along the arm", () => {
    let last = -1;
    for (let j = 0; j <= 150; j++) {
      const a = rowAge(300, 1.4, j / 150, 0.3);
      expect(a).toBeGreaterThanOrEqual(last);
      last = a;
    }
  });
});
