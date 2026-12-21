// -- Test Imports --
import { describe, expect, it } from "vitest";

// -- Unit Imports --
import { layoutNet } from "./layout";
import { WAVES, routeWaves, tones } from "./waves";
import { makeGrid } from "../shared/coverPlay";

// -- Type Imports --
import type { NetGeo } from "./layout";
import type { VisRect } from "../../../../../visRuntime/protocol";

const STAGES: Record<string, [number, number, NetGeo]> = {
  player: [1000, 680, { tile: [330, 90, 340, 340], floor: 600, hush: [[300, 450, 400, 28], [320, 484, 360, 20]] }],
  "player corner": [1000, 680, { tile: [184, 48, 96, 96], floor: 600, hush: [[294, 62, 220, 16], [294, 82, 300, 52]] }],
  "ambient side": [1280, 800, { tile: [170, 125, 400, 400], floor: 657, hush: [[650, 239, 440, 171]] }],
  "ambient corner": [1280, 800, { tile: [48, 45, 104, 104], floor: 657, hush: [[170, 45, 300, 104]] }],
  "a small window": [560, 520, { tile: [170, 60, 220, 220], floor: 440, hush: [[140, 300, 280, 40]] }],
  "a wide stage": [2560, 1300, { tile: [980, 200, 600, 600], floor: 1130, hush: [[900, 830, 760, 90]] }],
};

const hits = (r: VisRect, x: number, y: number) => x > r[0] && x < r[0] + r[2] && y > r[1] && y < r[1] + r[3];

describe.each(Object.entries(STAGES))("the network on %s", (_, [w, h, geo]) => {
  const net = layoutNet(w, h, geo);

  it("keeps every lane off the words and above the controls", () => {
    for (const lane of net.lanes) {
      for (const q of lane) {
        for (let i = 1; i < q.pts.length; i++) {
          for (let u = 0; u <= 1; u += 0.05) {
            const x = q.pts[i - 1].x + (q.pts[i].x - q.pts[i - 1].x) * u;
            const y = q.pts[i - 1].y + (q.pts[i].y - q.pts[i - 1].y) * u;
            expect(geo.hush.some((r) => hits(r, x, y))).toBe(false);
            expect(y).toBeLessThan(geo.floor ?? h);
          }
        }
      }
    }
  });

  it("runs each lane without a break, in travel and on the stage, except behind the tile", () => {
    for (const lane of net.lanes) {
      expect(lane.length).toBeGreaterThan(0);
      for (let i = 1; i < lane.length; i++) {
        const a = lane[i - 1].pts[lane[i - 1].pts.length - 1];
        const b = lane[i].pts[0];
        if (a.x < geo.tile[0] + geo.tile[2] / 2 && b.x > geo.tile[0] + geo.tile[2] / 2) continue;
        expect(Math.hypot(a.x - b.x, a.y - b.y, a.s - b.s)).toBeLessThan(0.01);
      }
      for (const q of lane) for (let i = 1; i < q.pts.length; i++) expect(q.pts[i].s).toBeGreaterThan(q.pts[i - 1].s);
    }
  });

  it("puts every step in order along the way, the ones out of sight behind the tile", () => {
    let at = -1e9;
    for (const p of net.placed) {
      for (const x of p.x) expect(x).toBeGreaterThanOrEqual(at);
      at = Math.max(...p.x);
      if (!p.y) expect(p.x.every((x) => x > geo.tile[0] && x < geo.tile[0] + geo.tile[2])).toBe(true);
    }
  });

  it("hands every wave out in order of brightness", () => {
    const g = makeGrid(Uint8ClampedArray.from({ length: 64 * 64 * 4 }, (_, i) => (i * 7919) % 256), 64, WAVES, net.n);
    const tone = tones(g, false);
    const wave = routeWaves(net, tone, false)[3];
    const lanes = wave.map((r) => r.lane[r.lane.length - 1]);
    expect([...lanes].sort((a, b) => a - b)).toEqual(Array.from({ length: net.n }, (_, i) => i));
    const light = (s: string) => {
      const [r, gr, b] = s.slice(5).split(",").map(Number);
      return 0.2126 * r + 0.7152 * gr + 0.0722 * b;
    };
    const out = [...wave].sort((a, b) => a.lane[a.lane.length - 1] - b.lane[b.lane.length - 1]).map((r) => light(r.fill));
    for (let i = 1; i < out.length; i++) expect(out[i]).toBeGreaterThan(out[i - 1] - 3);
  });
});
