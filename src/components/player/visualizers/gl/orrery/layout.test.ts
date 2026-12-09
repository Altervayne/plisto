// -- Test Imports --
import { describe, expect, it } from "vitest";

// -- Unit Imports --
import { BODIES, firstPlaces, packOrbits, placementKeeps, planetMargin } from "./layout";
import { distToRect } from "./shapes";
import { fitGeometry } from "../renderer";
import { stageRects } from "../stageRects";
import { LAB_LAYOUTS, type LabLayoutId } from "../../../../../dev/visualizerLab/labScene";

// -- Type Imports --
import type { Room } from "./layout";
import type { Geometry } from "../kit";
import type { VisRect } from "../../../../../visRuntime/protocol";

const LAYOUTS: LabLayoutId[] = ["player", "player-corner", "ambient", "ambient-side", "ambient-corner", "ambient-anchor"];

function stageOf(id: LabLayoutId) {
  const layout = LAB_LAYOUTS[id];
  const size = { w: layout.width, h: layout.height, dpr: 1 };
  const geo: Geometry = {
    cover: [0, 0, 1, 1],
    radius: 16,
    coverShown: true,
    place: "center",
    tile: null,
    mask: null,
    floor: null,
    hush: [],
    controls: [],
  };
  fitGeometry(geo, layout, size.h, 1);
  const rects = stageRects(geo, size);
  const m = geo.mask;
  const mask: VisRect | null = m ? [m[0], rects.height - m[1] - m[3], m[2], m[3]] : null;
  const room: Room = {
    W: rects.width,
    H: rects.height,
    cover: rects.cover,
    radius: rects.radius,
    corner: rects.place === "corner",
    mask,
    floor: geo.floor == null ? null : rects.height - geo.floor,
  };
  return { rects, room };
}

describe("packOrbits", () => {
  for (const id of LAYOUTS) {
    it(`packs the orbits outward from the bezel in ${id}`, () => {
      const L = packOrbits(stageOf(id).room);
      expect(L.n).toBeGreaterThanOrEqual(6);
      expect(L.radii[0]).toBeGreaterThan(L.rb + L.ray);
      for (let j = 1; j < L.n; j++) expect(L.radii[j]).toBeGreaterThan(L.radii[j - 1]);
      for (let j = 0; j < L.n; j++) {
        expect(L.edges[j]).toBeLessThan(L.radii[j]);
        expect(L.edges[j + 1]).toBeGreaterThan(L.radii[j]);
      }
    });
  }

  it("drops Neptune first, then Uranus, then the belt, and nothing else", () => {
    const order = ["neptune", "uranus", "belt"];
    for (const id of LAYOUTS) {
      const L = packOrbits(stageOf(id).room);
      const dropped = BODIES.filter((_, i) => !L.ids.includes(i)).map((b) => b.id);
      expect(dropped).toEqual(order.slice(0, dropped.length).sort((p, q) => BODIES.findIndex((b) => b.id === p) - BODIES.findIndex((b) => b.id === q)));
    }
  });

  it("makes the medallion stand in for the cover in the corner place", () => {
    const L = packOrbits(stageOf("ambient-anchor").room);
    expect(L.corner).toBe(true);
    expect(L.medal).toBeCloseTo(400 * 0.3);
    expect(packOrbits(stageOf("ambient-side").room).medal).toBe(0);
  });
});

describe("firstPlaces", () => {
  for (const id of LAYOUTS) {
    it(`keeps every planet off the words, the controls and the tile in ${id}`, () => {
      const { rects, room } = stageOf(id);
      const L = packOrbits(room);
      const keep = placementKeeps(rects);
      const places = firstPlaces(L, keep);
      expect(places.size).toBe(L.ids.filter((i) => BODIES[i].cols).length);
      L.ids.forEach((i, j) => {
        const q = places.get(i);
        if (q === undefined) return;
        const x = L.cx + Math.cos(q) * L.radii[j];
        const y = L.cy + Math.sin(q) * L.radii[j];
        const m = planetMargin(L, j);
        for (const r of keep) expect(distToRect(x, y, r)).toBeGreaterThanOrEqual(m);
      });
    });
  }

  it("is the same on every run", () => {
    const { rects, room } = stageOf("player");
    const a = firstPlaces(packOrbits(room), placementKeeps(rects));
    const b = firstPlaces(packOrbits(room), placementKeeps(rects));
    expect([...a]).toEqual([...b]);
  });
});
