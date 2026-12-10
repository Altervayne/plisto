// -- Test Imports --
import { describe, expect, it } from "vitest";

// -- Unit Imports --
import { clickAngle, clickClearance, clickShape } from "./click";

// The Player and ambient rings, a corner tile's ring, and the smallest great wheel at both ends of the module range.
const CASES: [string, number, number][] = [
  ["Player", 2.8, 102],
  ["ambient", 3.3, 101],
  ["corner tile", 1.9, 53],
  ["smallest module, small wheel", 1.9, 30],
  ["largest module, small wheel", 3.4, 30],
];

describe("the click", () => {
  for (const [name, mu, N0] of CASES) {
    it(`never crosses a tooth over a full pitch (${name})`, () => {
      const hx = 600;
      const hy = 400;
      const R0 = N0 * mu;
      const a = -2.2;
      const k = clickShape(hx, hy, N0, mu, { a, px: hx + Math.cos(a - 0.2) * (R0 + 15 * mu), py: hy + Math.sin(a - 0.2) * (R0 + 15 * mu) });
      const pitch = (2 * Math.PI) / N0;
      let lo = Infinity;
      let hi = -Infinity;
      const tipR = (ang: number) => Math.hypot(k.ox - hx + Math.cos(ang) * k.len, k.oy - hy + Math.sin(ang) * k.len);
      for (let i = 0; i <= 200; i++) {
        const ring = (pitch * i) / 200;
        const ang = clickAngle(k, ring);
        const gap = clickClearance(k, ang, ring);
        expect(gap).toBeGreaterThan(0);
        // It rests on the teeth rather than hovering above them.
        expect(gap).toBeLessThan(0.5 * mu);
        lo = Math.min(lo, tipR(ang));
        hi = Math.max(hi, tipR(ang));
      }
      // The tip lifts over each tooth and drops into the gap.
      expect(hi - lo).toBeGreaterThan(1.5 * mu);
    });
  }
});
