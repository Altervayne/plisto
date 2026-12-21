// -- Test Imports --
import { describe, expect, it } from "vitest";

// -- Unit Imports --
import { planKilim } from "./plan";

// -- Type Imports --
import type { MockGeo, MockStage } from "../shared/mockStage";
import type { VisRect } from "../../../../../visRuntime/protocol";

function stage(w: number, h: number, dpr: number, tile: VisRect, hush: VisRect[], place: MockGeo["place"], cover = tile): MockStage {
  const geo: MockGeo = { cover, radius: 12, text: hush[0], avoid: [], place, tile, tileRadius: 12, hush, floor: h - 80, mask: null, controls: [] };
  return { w, h, dpr, layout: "player", light: 0, palette: [], ground: [0, 0, 0], geo };
}

const CENTRE = stage(1000, 680, 1, [330, 90, 340, 340], [[300, 450, 400, 28], [320, 484, 360, 20]], "center");
const CORNER = stage(1000, 680, 1, [184, 48, 96, 96], [[294, 62, 220, 16], [294, 82, 300, 52]], "corner", [340, 180, 320, 320]);
const SIDE = stage(1280, 800, 2, [170, 125, 400, 400], [[650, 239, 440, 171]], "center");

describe("kilim plan", () => {
  it("covers the stage in whole backing pixels", () => {
    for (const s of [CENTRE, CORNER, SIDE]) {
      const p = planKilim(s);
      expect(Number.isInteger(p.end) && Number.isInteger(p.row)).toBe(true);
      expect(p.x0).toBeLessThanOrEqual(0);
      expect(p.x0 + p.draft.ends * p.end).toBeGreaterThanOrEqual(p.w);
      expect(p.top).toBeLessThan(p.start);
    }
  });

  it("runs the calm stripe under every word below or beside a centred tile", () => {
    for (const s of [CENTRE, SIDE]) {
      const p = planKilim(s);
      const [a, b] = p.draft.calm ?? [0, 0];
      for (const r of s.geo.hush) {
        expect((p.x0 + a * p.end) / s.dpr).toBeLessThan(r[0] - 8);
        expect((p.x0 + b * p.end) / s.dpr).toBeGreaterThan(r[0] + r[2] + 8);
      }
    }
  });

  it("keeps the cloth below the words in the corner and leaves their threads without ink", () => {
    const p = planKilim(CORNER);
    expect(p.draft.calm).toBeNull();
    expect(p.top).toBeGreaterThan(144);
    const at = Math.floor((400 - p.x0) / p.end);
    expect(p.plain[at]).toBeGreaterThan(134);
    expect(p.plain[p.draft.ends - 1]).toBe(0);
  });

  it("leaves pattern on both sides of a very wide text block", () => {
    const p = planKilim(stage(1280, 800, 1, [48, 45, 104, 104], [[170, 45, 300, 104], [0, 300, 1280, 200]], "corner", [440, 125, 400, 400]));
    const [a, b] = p.draft.calm ?? [0, 0];
    expect(a).toBeGreaterThan(20);
    expect(b).toBeLessThan(p.draft.ends - 20);
  });
});
