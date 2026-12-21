// -- Test Imports --
import { describe, expect, it } from "vitest";

// -- Unit Imports --
import { YARN, YARN_COUNT } from "./dyes";
import { makeDraft } from "./draft";

// -- Type Imports --
import type { DraftPlan } from "./draft";

const FULL: DraftPlan = { ends: 201, passes: 192, centre: 60, axis: 100, calm: null, bold: YARN.wool };
const STRIPED: DraftPlan = { ends: 200, passes: 72, centre: 40, axis: 99, calm: [58, 142], bold: YARN.wool };

describe("draft", () => {
  it("gives every crossing a yarn and a band", () => {
    for (const p of [FULL, STRIPED]) {
      const d = makeDraft(p);
      expect(d.yarn).toHaveLength(p.ends * p.passes);
      expect(Math.max(...d.yarn)).toBeLessThan(YARN_COUNT);
      expect(Math.max(...d.band)).toBeLessThan(24);
    }
  });

  it("mirrors the great medallion about its axis", () => {
    const d = makeDraft(FULL);
    for (let k = 1; k < 60; k++) {
      const o = FULL.centre * FULL.ends + FULL.axis;
      expect(d.yarn[o + k]).toBe(d.yarn[o - k]);
    }
  });

  it("keeps the calm stripe to the two grounds, inside its binding", () => {
    const d = makeDraft(STRIPED);
    for (let r = 0; r < STRIPED.passes; r++) {
      for (let q = 58 + 6; q < 142 - 6; q++) expect(d.yarn[r * STRIPED.ends + q]).toBeLessThanOrEqual(YARN.tone);
    }
  });

  it("puts pattern on most of the cloth outside the stripe", () => {
    const d = makeDraft(FULL);
    const shown = d.yarn.filter((y) => y > YARN.outline).length;
    expect(shown / d.yarn.length).toBeGreaterThan(0.45);
  });

  it("opens a slit only where two yarns meet", () => {
    const d = makeDraft(FULL);
    let slits = 0;
    d.slit.forEach((s, o) => {
      if (!s) return;
      slits++;
      expect(d.yarn[o]).not.toBe(d.yarn[o - 1]);
    });
    expect(slits).toBeGreaterThan(100);
  });
});
