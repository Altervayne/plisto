// -- Test Imports --
import { describe, expect, it } from "vitest";

// -- Unit Imports --
import { awayFromRed } from "./light";

function hueOf(c: number[]): number {
  const mx = Math.max(...c);
  const d = mx - Math.min(...c);
  let h = mx === c[0] ? ((c[1] - c[2]) / d) * 60 : mx === c[1] ? 120 + ((c[2] - c[0]) / d) * 60 : 240 + ((c[0] - c[1]) / d) * 60;
  if (h > 180) h -= 360;
  return h;
}

// A colour of hue h (degrees, red at 0) and saturation s, at value 220.
function ofHue(h: number, s: number): number[] {
  const a = (h + 360) % 360;
  const f = (n: number) => {
    const k = (n + a / 60) % 6;
    return 220 * (1 - s * Math.max(0, Math.min(k, 4 - k, 1)));
  };
  return [f(5), f(3), f(1)];
}

describe("awayFromRed", () => {
  it("turns a saturated red to amber", () => {
    const c = awayFromRed([224, 24, 24]);
    expect(c[0]).toBe(224);
    expect(c[1]).toBeCloseTo(140.67, 1);
    expect(c[2]).toBe(24);
    expect(hueOf(c)).toBeCloseTo(35, 5);
  });

  it("turns a red leaning to magenta to amber as well", () => {
    expect(hueOf(awayFromRed([200, 30, 60]))).toBeCloseTo(35, 5);
    expect(hueOf(awayFromRed([255, 0, 0]))).toBeCloseTo(35, 5);
  });

  it("moves a coral only a little", () => {
    const c = awayFromRed([232, 130, 90]);
    expect(c[0]).toBe(232);
    expect(c[1]).toBeCloseTo(153.14, 1);
    expect(c[2]).toBe(90);
  });

  it("keeps the value and the chroma", () => {
    const c = awayFromRed([224, 24, 24]);
    expect(Math.max(...c)).toBe(224);
    expect(Math.min(...c)).toBe(24);
  });

  it("leaves pale reds, greys and colours far from red as they are", () => {
    expect(awayFromRed([240, 200, 200])).toEqual([240, 200, 200]);
    expect(awayFromRed([128, 128, 128])).toEqual([128, 128, 128]);
    expect(awayFromRed([30, 90, 200])).toEqual([30, 90, 200]);
    expect(awayFromRed([40, 200, 60])).toEqual([40, 200, 60]);
  });

  it("turns a magenta-side hue past the zone toward magenta, never across red", () => {
    const c = awayFromRed(ofHue(-30, 0.75));
    expect(hueOf(c)).toBeLessThan(-30);
    expect(hueOf(c)).toBeGreaterThanOrEqual(-35);
    expect(hueOf(awayFromRed(ofHue(-21, 1)))).toBeLessThan(-33);
    expect(hueOf(awayFromRed(ofHue(-25, 0.65)))).toBeLessThanOrEqual(-25);
  });

  it("never gives a hue within 20 degrees of red at a saturation over 0.6, from either side", () => {
    for (let h = -40; h <= 40; h += 0.5) {
      for (let s = 0.61; s <= 1; s += 0.03) {
        const c = awayFromRed(ofHue(h, s));
        expect(Math.abs(hueOf(c))).toBeGreaterThanOrEqual(20 - 1e-6);
      }
    }
  });

  it("turns every saturated hue within 20 degrees of red to amber", () => {
    for (let h = -20; h <= 20; h += 2) {
      for (const s of [0.75, 0.9, 1]) expect(hueOf(awayFromRed(ofHue(h, s)))).toBeCloseTo(35, 5);
    }
  });
});
