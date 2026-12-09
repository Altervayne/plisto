// -- Test Imports --
import { describe, expect, it } from "vitest";

// -- Unit Imports --
import { DROP_AT, crankOf, followRects, plateRect, wantedRects, wordCastings } from "./furniture";
import { packOrbits } from "./layout";
import { fitGeometry } from "../renderer";
import { stageRects } from "../stageRects";
import { LAB_LAYOUTS, isAmbientLayout, type LabLayout, type LabLayoutId } from "../../../../../dev/visualizerLab/labScene";

// -- Type Imports --
import type { Casting, HeldRect, Part } from "./furniture";
import type { Geometry } from "../kit";
import type { StageRects } from "../stageRects";
import type { VisRect } from "../../../../../visRuntime/protocol";

const LAYOUTS: LabLayoutId[] = ["player", "player-corner", "ambient", "ambient-side", "ambient-corner", "ambient-anchor"];

function rectsOf(layout: LabLayout): StageRects {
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
  return stageRects(geo, size);
}

/** The layout with its title block (the last hush rect) resized: short, long on two lines, or with no album line. */
function withTitle(id: LabLayoutId, title: "short" | "long" | "no-album"): LabLayout {
  const base = LAB_LAYOUTS[id];
  const hush = base.hush.map((r): VisRect => [...r]);
  const t = hush[hush.length - 1];
  if (title === "short") hush[hush.length - 1] = [t[0], t[1], 120, t[3]];
  else if (title === "long") hush[hush.length - 1] = [t[0], t[1], Math.max(t[2], 420), t[3] + 46];
  else hush[hush.length - 1] = [t[0], t[1], t[2], Math.max(16, t[3] - 22)];
  return { ...base, hush };
}

/** Furniture held at full presence on a stage, as on the first frame. */
function settled(rects: StageRects, ambient: boolean) {
  const held = new Map<string, HeldRect>();
  followRects(held, wantedRects(rects, ambient), 1 / 60, true);
  return held;
}

const scaleOf = (rects: StageRects) => packOrbits({ W: rects.width, H: rects.height, cover: rects.cover, radius: rects.radius, corner: rects.place === "corner", mask: null, floor: null }).s;

/** The bounding box of a casting's bars. */
function barsBox(c: Casting): VisRect {
  const bars = c.parts.filter((p): p is Extract<Part, { bar: true }> => p.bar);
  const x0 = Math.min(...bars.map((b) => b.x));
  const y0 = Math.min(...bars.map((b) => b.y));
  const x1 = Math.max(...bars.map((b) => b.x + b.w));
  const y1 = Math.max(...bars.map((b) => b.y + b.h));
  return [x0, y0, x1 - x0, y1 - y0];
}

const encloses = (outer: VisRect, inner: VisRect, mx: number, my: number) =>
  outer[0] <= inner[0] - mx + 1e-6 &&
  outer[1] <= inner[1] - my + 1e-6 &&
  outer[0] + outer[2] >= inner[0] + inner[2] + mx - 1e-6 &&
  outer[1] + outer[3] >= inner[1] + inner[3] + my - 1e-6;

describe("word plates", () => {
  for (const id of LAYOUTS) {
    for (const title of ["short", "long", "no-album"] as const) {
      it(`enclose every block of words by the margins in ${id} with a ${title} title`, () => {
        const rects = rectsOf(withTitle(id, title));
        const s = scaleOf(rects);
        const casts = wordCastings(settled(rects, isAmbientLayout(id)), s);
        const boxes = casts.map(barsBox);
        for (const r of rects.hush) {
          expect(boxes.some((b) => encloses(b, r, 15 * s + 3, 8 * s + 1))).toBe(true);
        }
      });
    }
  }

  it("join the tile frame as one casting in the corner place", () => {
    for (const id of ["player-corner", "ambient-anchor"] as const) {
      for (const title of ["short", "long", "no-album"] as const) {
        const rects = rectsOf(withTitle(id, title));
        const s = scaleOf(rects);
        const casts = wordCastings(settled(rects, isAmbientLayout(id)), s);
        expect(casts).toHaveLength(1);
        const tile = rects.tile;
        expect(tile).not.toBeNull();
        if (!tile) return;
        const bars = casts[0].parts.filter((p): p is Extract<Part, { bar: true }> => p.bar);
        // The tile's frame, and one bar per block of words running in from under it.
        expect(bars.some((b) => Math.abs(b.x - (tile[0] - 7 * s)) < 1e-9 && Math.abs(b.w - (tile[2] + 14 * s)) < 1e-9)).toBe(true);
        expect(bars.filter((b) => b.x === tile[0] + tile[2] - 4)).toHaveLength(rects.hush.length);
      }
    }
  });

  it("stand alone in the centered place", () => {
    const rects = rectsOf(LAB_LAYOUTS.player);
    const casts = wordCastings(settled(rects, false), scaleOf(rects));
    expect(casts).toHaveLength(rects.hush.length);
    for (const c of casts) expect(c.screws).toHaveLength(2);
  });

  it("follow a title change, faster outward than inward", () => {
    const rects = rectsOf(LAB_LAYOUTS["ambient-side"]);
    const held = settled(rects, true);
    const [x, y, w, h] = rects.hush[0];
    const grown: StageRects = { ...rects, hush: [[x - 40, y, w + 80, h]] };
    followRects(held, wantedRects(grown, true), 1 / 60, false);
    const out = held.get("hush0")?.r ?? [0, 0, 0, 0];
    const outShare = (x - out[0]) / 40;
    const shrunk: StageRects = { ...rects, hush: [[x + 40, y, w - 80, h]] };
    const held2 = settled(rects, true);
    followRects(held2, wantedRects(shrunk, true), 1 / 60, false);
    const back = held2.get("hush0")?.r ?? [0, 0, 0, 0];
    const inShare = (back[0] - x) / 40;
    expect(outShare).toBeGreaterThan(0);
    expect(inShare).toBeGreaterThan(0);
    expect(outShare).toBeGreaterThan(inShare * 2);
  });
});

describe("the lyric box", () => {
  const box: VisRect = [440, 540, 400, 120];
  const plateOf = (rects: StageRects, ambient: boolean) => wantedRects({ ...rects, hush: [...rects.hush.slice(0, 1), box] }, ambient).get("hush1")?.plate;

  it("takes a plate in the ambient corner place, where karaoke shows it", () => {
    expect(plateOf(rectsOf(LAB_LAYOUTS["ambient-anchor"]), true)).toBe(true);
  });

  it("takes no plate in centered ambient", () => {
    expect(plateOf(rectsOf(LAB_LAYOUTS["ambient-side"]), true)).toBe(false);
    expect(plateOf(rectsOf(LAB_LAYOUTS["ambient-corner"]), true)).toBe(false);
  });

  it("leaves no plate behind it in centered ambient, while the title keeps its own", () => {
    const rects = rectsOf(LAB_LAYOUTS["ambient-side"]);
    const withBox: StageRects = { ...rects, hush: [rects.hush[0], box] };
    const s = scaleOf(withBox);
    const casts = wordCastings(settled(withBox, true), s);
    expect(casts).toHaveLength(1);
    expect(encloses(barsBox(casts[0]), rects.hush[0], 15 * s + 3, 8 * s + 1)).toBe(true);
  });

  it("is not in the Player, whose blocks of words all take plates", () => {
    const want = wantedRects(rectsOf(LAB_LAYOUTS.player), false);
    expect(want.get("hush0")?.plate).toBe(true);
    expect(want.get("hush1")?.plate).toBe(true);
  });
});

describe("the crank", () => {
  it("is drawn under the seek bar and the transport", () => {
    for (const id of LAYOUTS) {
      const rects = rectsOf(LAB_LAYOUTS[id]);
      const s = scaleOf(rects);
      const crank = crankOf(settled(rects, isAmbientLayout(id)), s);
      expect(crank).not.toBeNull();
      if (!crank) return;
      const seek = rects.controls.find((c) => c.role === "seek")?.rect ?? [0, 0, 0, 0];
      const tr = rects.controls.find((c) => c.role === "transport")?.rect ?? [0, 0, 0, 0];
      const box = barsBox(crank.casting);
      expect(encloses(box, seek, 13 * s + 2, 7 * s + 1)).toBe(true);
      expect(encloses(box, tr, 11 * s + 2, 6 * s + 1)).toBe(true);
      expect(crank.px).toBeCloseTo(tr[0] + tr[2] / 2);
    }
  });

  it("needs both the seek bar and the transport", () => {
    const rects = rectsOf(LAB_LAYOUTS["ambient-side"]);
    const s = scaleOf(rects);
    for (const role of ["seek", "transport"]) {
      const without: StageRects = { ...rects, controls: rects.controls.filter((c) => c.role !== role) };
      expect(crankOf(settled(without, true), s)).toBeNull();
    }
  });

  it("casts nothing under the side control groups", () => {
    const want = wantedRects(rectsOf(LAB_LAYOUTS["ambient-side"]), true);
    for (const role of ["leading", "trailing", "upNext"]) expect(want.has(role)).toBe(false);
  });

  it("fades with the controls and is dropped once they are gone", () => {
    const rects = rectsOf(LAB_LAYOUTS["ambient-side"]);
    const s = scaleOf(rects);
    const held = settled(rects, true);
    const faded: StageRects = { ...rects, controls: rects.controls.map((c) => ({ ...c, shown: false })) };
    followRects(held, wantedRects(faded, true), 1 / 60, false);
    const a = crankOf(held, s)?.casting.alpha ?? 0;
    expect(a).toBeGreaterThan(0);
    expect(a).toBeLessThan(1);
    for (let i = 0; i < 120; i++) followRects(held, wantedRects(faded, true), 1 / 60, false);
    expect(held.has("seek")).toBe(false);
    expect(held.has("transport")).toBe(false);
    expect(crankOf(held, s)).toBeNull();
    // The controls coming back bring it back, from nothing.
    followRects(held, wantedRects(rects, true), 1 / 60, false);
    const back = crankOf(held, s)?.casting.alpha ?? 0;
    expect(back).toBeGreaterThan(0);
    expect(back).toBeLessThan(0.2);
  });

  it("keeps a fading rect until its presence falls under the drop level", () => {
    const rects = rectsOf(LAB_LAYOUTS["ambient-side"]);
    const held = settled(rects, true);
    const gone: StageRects = { ...rects, hush: [] };
    let steps = 0;
    while (held.has("hush0") && steps < 1000) {
      const a = held.get("hush0")?.a ?? 0;
      expect(a).toBeGreaterThanOrEqual(DROP_AT);
      followRects(held, wantedRects(gone, true), 1 / 60, false);
      steps++;
    }
    expect(held.has("hush0")).toBe(false);
  });

  it("keeps the plate rect of a block of words in step with its margins", () => {
    expect(plateRect([10, 20, 100, 30], 1)).toEqual([-8, 11, 136, 48]);
  });
});
