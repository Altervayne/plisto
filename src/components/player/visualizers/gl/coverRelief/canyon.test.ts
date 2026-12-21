// -- Test Imports --
import { describe, expect, it } from "vitest";

// -- Unit Imports --
import { makeGrid } from "../shared/coverPlay";
import { cutAt, layCanyon, SHEETS } from "./canyon";
import { createLift, stepLift } from "./lift";
import { distanceTo, massAt, masksOf, massesOf } from "./masses";
import { dealInks, huesOf, toInk, toLab } from "./papers";

// -- Type Imports --
import type { Lie } from "./canyon";

const W = 64;

/** A dark cover with one red disc and one pale bar. */
function cover() {
  const px = new Uint8ClampedArray(W * W * 4);
  for (let y = 0; y < W; y++) {
    for (let x = 0; x < W; x++) {
      const disc = Math.hypot(x - 20, y - 22) < 12;
      const bar = x > 36 && x < 58 && y > 44 && y < 56;
      px.set(disc ? [220, 40, 40, 255] : bar ? [230, 225, 200, 255] : [20, 30, 60, 255], (y * W + x) * 4);
    }
  }
  return makeGrid(px, W, W, W);
}

function seeded() {
  let s = 7;
  return () => (s = (s * 16807) % 2147483647) / 2147483647;
}

/** Runs a spread search through in one go. */
function all<T>(g: Generator<void, T>): T {
  for (;;) {
    const s = g.next();
    if (s.done) return s.value;
  }
}

const forms = () => {
  const g = cover();
  return all(massesOf(masksOf(g.norm, g, huesOf(g).map((h) => h.rgb)), W));
};

const PLAYER: Lie = { w: 1000, h: 680, tile: [330, 90, 340, 340], words: [[300, 450, 400, 28], [320, 484, 360, 20], [184, 600, 632, 24]] };
const CORNER: Lie = { w: 1280, h: 800, tile: [48, 45, 104, 104], words: [[170, 45, 300, 104], [330, 657, 620, 35]] };

describe("masses", () => {
  it("measures the distance to the nearest set cell", () => {
    const d = distanceTo((i) => i === 0, 8);
    expect(d[0]).toBe(0);
    expect(d[7]).toBeCloseTo(7);
    expect(d[8 * 3 + 4]).toBeCloseTo(5);
  });

  it("finds the figures of a cover, solid inside and falling away outside", () => {
    const m = forms();
    expect(m.some((f) => Math.abs(f.area - (Math.PI * 144) / (W * W)) < 0.03)).toBe(true);
    for (const f of m) expect(massAt(f, 5, 0)).toBeLessThan(massAt(f, 2, 0));
    expect(massAt(m[0], 5, 5)).toBeLessThan(-3);
  });

  it("gives a flat cover a round of card, so there is always something to cut", () => {
    const g = makeGrid(new Uint8ClampedArray(W * W * 4).fill(128), W, W, W);
    const m = all(massesOf(masksOf(g.norm, g, huesOf(g).map((h) => h.rgb)), W));
    expect(m).toHaveLength(1);
    expect(massAt(m[0], 0, 0)).toBeGreaterThan(0.5);
  });
});

describe("papers", () => {
  it("takes a colour to OKLab and back", () => {
    const c = toInk(toLab(200, 90, 40)).map((v) => Math.round(v * 255));
    expect(c).toEqual([200, 90, 40]);
  });

  it("deals neighbouring sheets different colours and keeps the quiet ones to their tone", () => {
    const inks = dealInks(huesOf(cover()), [0.15, 0.5, 0.7, 0.4], [0]);
    for (let i = 1; i < inks.length; i++) expect(inks[i]).not.toEqual(inks[i - 1]);
    expect(toLab(inks[0][0] * 255, inks[0][1] * 255, inks[0][2] * 255)[0]).toBeCloseTo(0.15, 2);
  });
});

describe("the canyon", () => {
  it("keeps every sheet but the plinth off a large tile and its words", () => {
    const c = layCanyon(PLAYER, forms(), seeded());
    expect(c.apart).toBe(false);
    for (const r of [PLAYER.tile, ...PLAYER.words]) {
      for (const [x, y] of [[r[0], r[1]], [r[0] + r[2], r[1] + r[3]], [r[0] + r[2] / 2, r[1] + r[3] / 2]]) {
        for (let i = 1; i < SHEETS; i++) expect(cutAt(c, i, x, y)).toBeLessThan(0);
      }
    }
  });

  it("lays a small tile and its words on the top sheet and opens elsewhere, down to the floor", () => {
    const c = layCanyon(CORNER, forms(), seeded());
    expect(c.apart).toBe(true);
    for (const r of [CORNER.tile, ...CORNER.words]) expect(cutAt(c, SHEETS - 1, r[0] + r[2] / 2, r[1] + r[3] / 2)).toBeGreaterThan(0);
    expect(cutAt(c, SHEETS - 1, c.focus[0], c.focus[1])).toBeLessThan(0);
  });

  it("is the same canyon for the same cover and stage", () => {
    const a = layCanyon(PLAYER, forms(), seeded());
    const b = layCanyon(PLAYER, forms(), seeded());
    for (let i = 0; i < SHEETS; i++) expect(cutAt(a, i, 120, 300)).toBe(cutAt(b, i, 120, 300));
  });
});

describe("the lift", () => {
  const quiet = { dt: 1 / 60, loudness: 0.1, bands: new Array(24).fill(0.1), beat: 0, ledge: false };
  const run = (s: ReturnType<typeof createLift>, f: typeof quiet, n: number) => {
    for (let i = 0; i < n; i++) stepLift(s, f);
    return s;
  };

  it("stands wider and deeper when loud", () => {
    const low = run(createLift(), quiet, 300);
    const high = run(createLift(), { ...quiet, loudness: 0.9, bands: new Array(24).fill(0.7) }, 300);
    for (let i = 0; i < SHEETS; i++) {
      expect(high.slide[i]).toBeGreaterThan(low.slide[i]);
      expect(high.z[i]).toBeGreaterThan(low.z[i] * 1.8);
    }
  });

  it("sends a beat outward, each sheet cresting after the one below it, and comes to rest", () => {
    const s = run(createLift(), quiet, 300);
    const rest = Array.from(s.slide);
    stepLift(s, { ...quiet, beat: 1 });
    const crest = new Array(SHEETS).fill(0);
    const when = new Array(SHEETS).fill(0);
    for (let n = 0; n < 200; n++) {
      stepLift(s, quiet);
      for (let i = 0; i < SHEETS; i++) {
        if (s.slide[i] > crest[i]) {
          crest[i] = s.slide[i];
          when[i] = n;
        }
      }
    }
    for (let i = 0; i < SHEETS; i++) {
      expect(crest[i]).toBeGreaterThan(rest[i] + 0.02);
      if (i) expect(when[i]).toBeGreaterThan(when[i - 1]);
      expect(s.slide[i]).toBeCloseTo(rest[i], 3);
    }
  });
});
