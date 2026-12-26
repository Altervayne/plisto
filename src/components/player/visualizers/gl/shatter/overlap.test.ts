// -- Test Imports --
import { describe, expect, it } from "vitest";

// -- Unit Imports --
import { gapBetween } from "./fit";
import { fracture, planHubs, recessOf } from "./fracture";
import { keepOf, openness, runShocks, sendShock, stepSlabs, weigh } from "./slabs";
import { place } from "./wall";
import { createBlowSong } from "./blowSong.test-helper";
import { createFollower, rng, stepFollower } from "../shared/concrete";

// -- Type Imports --
import type { Pt } from "./blow";
import type { Shock, Slab } from "./slabs";
import type { Frame } from "../kit";
import type { VisRect } from "../../../../../visRuntime/protocol";

interface Case {
  name: string;
  w: number;
  h: number;
  tile: VisRect;
  words: VisRect[];
  corner: boolean;
  seed: number;
}

const CASES: Case[] = [
  { name: "Player, centred", w: 1000, h: 680, tile: [330, 90, 340, 340], words: [[300, 450, 400, 62], [184, 600, 632, 72]], corner: false, seed: 1013 },
  { name: "Player, corner", w: 1000, h: 680, tile: [184, 48, 96, 96], words: [[294, 62, 300, 72], [184, 600, 632, 72]], corner: true, seed: 1990 },
  { name: "Ambient", w: 1280, h: 800, tile: [170, 125, 400, 400], words: [[650, 239, 440, 171], [330, 657, 620, 105]], corner: false, seed: 2967 },
  { name: "Ambient, small", w: 640, h: 420, tile: [220, 60, 200, 200], words: [[200, 280, 240, 40]], corner: false, seed: 3944 },
  { name: "Ambient, large", w: 1920, h: 1080, tile: [690, 200, 540, 540], words: [[660, 780, 600, 70]], corner: false, seed: 4921 },
];

// The outlines are stroked 1 px wide, so two faces stand clear when no edge comes within 1 px of the other.
const RIM = 1;

/** The pairs of slabs whose drawn outlines meet, and the slabs that reach into the recess. */
function meetings(slabs: Slab[], st: { s: number }, hole: Pt[]) {
  const tops = slabs.filter((b) => !b.gone).map((b) => place(b, { st: st as never, thick: 30 * st.s }).top);
  let pairs = 0;
  let recess = 0;
  for (let i = 0; i < tops.length; i++) {
    if (gapBetween(tops[i], hole, RIM) < RIM) recess++;
    for (let j = i + 1; j < tops.length; j++) if (gapBetween(tops[i], tops[j], RIM) < RIM) pairs++;
  }
  return { pairs, recess };
}

describe.each(CASES)("the slabs, $name", (l) => {
  const s = Math.sqrt((l.w * l.h) / 680000);
  const keep = keepOf(l.words);
  const hole = recessOf(l.tile, keep);
  const plan = { w: l.w, h: l.h, s, tile: l.tile, hole, keep, hubs: planHubs(l.w, l.h, l.tile, keep, l.corner) };
  const r = rng(l.seed);
  const slabs = weigh(fracture(plan, r), plan, r);
  const [x, y, w, h] = hole;
  const ring: Pt[] = [[x, y], [x + w, y], [x + w, y + h], [x, y + h]];

  it("never meet, each other or the recess, through a loud song", () => {
    const song = createBlowSong();
    const fol = createFollower();
    const shocks: Shock[] = [];
    let worst = { pairs: 0, recess: 0 };
    let pushed = 0;
    // Intro, build and drop, then into the breakdown as the wall closes.
    for (let i = 0; i < 60 * 62; i++) {
      stepFollower(fol, { sig: song.step(1 / 60), dt: 1 / 60, playing: true, still: false } as unknown as Frame, 5);
      if (fol.fired) sendShock(shocks, x + w * (0.2 + 0.6 * r()), y + h * (0.2 + 0.6 * r()), Math.min(1.3, fol.hit) * (0.3 + 0.7 * fol.loud));
      stepSlabs(slabs, openness(fol.loud, i / (60 * 72)), 1 / 60, false);
      runShocks(slabs, shocks, 1 / 60, s);
      for (const b of slabs) pushed = Math.max(pushed, b.z);
      if (i % 6) continue;
      const m = meetings(slabs, plan, ring);
      worst = { pairs: Math.max(worst.pairs, m.pairs), recess: Math.max(worst.recess, m.recess) };
    }
    expect(worst).toEqual({ pairs: 0, recess: 0 });
    expect(pushed).toBeGreaterThan(0.3);
  }, 60000);

  it("never meet at any share of the opening, pushed as far as a shock reaches", () => {
    for (let k = 0; k <= 40; k++) {
      for (const b of slabs) {
        b.o = k / 40;
        b.z = 2;
      }
      expect(meetings(slabs, plan, ring)).toEqual({ pairs: 0, recess: 0 });
    }
  }, 60000);

  it("open far enough to be seen", () => {
    const live = slabs.filter((b) => !b.gone && !b.held);
    const far = live.map((b) => Math.hypot(b.dx, b.dy) / s).sort((a, b) => b - a);
    expect(far[Math.floor(far.length / 4)]).toBeGreaterThan(18);
  });
});
