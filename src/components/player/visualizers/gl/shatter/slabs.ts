/*
 * The weight of the broken wall, framework-free: which slabs have already fallen, where each of the others goes as the
 * music opens the wall, and the shock a blow sends through them. The wall opens as one body: every slab is the same
 * share of the way from its seat to its open place, away from the panel and from the fracture, on a travel that was
 * fitted so no edge meets another (fit.ts). The shock is one ring leaving the struck point. It reaches a slab after
 * the time its distance takes, lifts it, and pushes it out from the panel by no more than the room open beside it.
 *
 * The opening reads eased loudness only, so under Calm the wall still opens and closes, slowly.
 */

// -- Local Imports --
import { ROOM_STEPS, fitTravel, seatClear } from "./fit";
import { boxOf, centroid, holds, hubDist, polyArea } from "./fracture";
import { offsetPoly } from "./wallMesh";
import { clamp, ease, grow } from "../shared/concrete";

// -- Type Imports --
import type { Pt } from "./blow";
import type { Travel } from "./fit";
import type { FracturePlan } from "./fracture";
import type { VisRect } from "../../../../../visRuntime/protocol";

export interface Slab extends Travel {
  bb: VisRect;
  // Area against the mean slab.
  m: number;
  // Fallen before the track starts.
  gone: boolean;
  // Under words or controls: it never leaves its place.
  held: boolean;
  // Outward from the panel.
  ex: number;
  ey: number;
  // How its face leans to the light when fully open, and its height then in slab thicknesses.
  slope: number;
  up: number;
  // How far it is open, 0..1, and the eased aim it follows.
  o: number;
  aim: number;
  // The shock: its height on a spring, and the speed.
  z: number;
  vz: number;
}

export interface Shock {
  x: number;
  y: number;
  amp: number;
  r: number;
}

/** How fast a shock crosses the wall, in px a second at size 1: slow enough to be seen running. */
export const SHOCK_SPEED = 1500;
const SHOCK_MAX = 5;
// How far apart two travelling slabs end up at the least, over their crack, px at size 1.
const WIDE = 9;
// The farthest a shock pushes a slab, px at size 1.
const PUSH_MAX = 9;

const smooth = (a: number, b: number, v: number) => {
  const k = clamp((v - a) / (b - a), 0, 1);
  return k * k * (3 - 2 * k);
};

/** A point inside the rect moved to its nearest side. */
function outOf(q: Pt, [x, y, w, h]: VisRect): Pt {
  const ways = [q[0] - x, x + w - q[0], q[1] - y, y + h - q[1]];
  const k = ways.indexOf(Math.min(...ways));
  if (ways[k] <= 0) return q;
  return k === 0 ? [x, q[1]] : k === 1 ? [x + w, q[1]] : k === 2 ? [q[0], y] : [q[0], y + h];
}

/** How wide each side of a crack stands back from its line, px. */
const inset = (s: number) => Math.max(1, 1.6 * s);
/** The least two outlines ever stand apart, px. */
export const clearance = (s: number) => Math.max(1.05, 1.2 * inset(s));

/**
 * Gives every slab its mass and its part in the opening, and fits the travels so no two slabs meet, nor any slab the
 * panel's recess. Yields while fitting.
 */
export function* weighSteps(polys: Pt[][], plan: FracturePlan, r: () => number): Generator<void, Slab[]> {
  const { s, hubs, keep, tile, hole } = plan;
  const areas = polys.map(polyArea);
  const mean = areas.reduce((a, b) => a + b, 0) / Math.max(1, areas.length);
  const px = tile[0] + tile[2] / 2;
  const py = tile[1] + tile[3] / 2;
  const [hx, hy, hw, hh] = hole;
  const slabs = polys.map((cell, i): Slab => {
    // A tight corner of the inset can reach back over the recess.
    const poly = offsetPoly(cell, inset(s)).map((q) => outOf(q, grow(hole, inset(s))));
    const c = centroid(poly);
    const m = clamp(areas[i] / mean, 0.2, 4);
    const held = holds(cell, keep);
    let e = 9;
    let hub = hubs[0];
    for (const g of hubs) {
      const d = hubDist(g, c[0], c[1]);
      if (d < e) {
        e = d;
        hub = g;
      }
    }
    const gone = !held && !!hub && e < 0.55;
    const out = Math.hypot(c[0] - px, c[1] - py) || 1;
    const slab: Slab = {
      poly, c, bb: boxOf(poly), m, held, gone,
      ex: (c[0] - px) / out, ey: (c[1] - py) / out,
      dx: 0, dy: 0, da: 0, room: [], slope: 0, up: 0, o: 0, aim: 0, z: 0, vz: 0,
    };
    if (held || gone) return slab;
    // The whole wall spreads from the panel.
    slab.dx = (c[0] - px) * 0.14;
    slab.dy = (c[1] - py) * 0.14;
    if (!hub || e > 1.7) return slab;
    // Near a fracture it also parts from it, across it first, and sags with its own weight.
    const x = c[0] - hub.x;
    const y = c[1] - hub.y;
    const along = x * hub.ax + y * hub.ay;
    const side = -x * hub.ay + y * hub.ax >= 0 ? 1 : -1;
    let ux = -hub.ay * side + (hub.ax * along * 0.7) / hub.long;
    let uy = hub.ax * side + (hub.ay * along * 0.7) / hub.long + 0.22;
    const l = Math.hypot(ux, uy) || 1;
    ux /= l;
    uy /= l;
    const near = 1 - smooth(0.6, 1.7, e);
    slab.dx += ux * 70 * near * s;
    slab.dy += uy * 70 * near * s;
    slab.da = (r() - 0.5) * 0.5 * near;
    // The edge at the opening stands up, the far one stays bedded.
    slab.slope = -(ux * 0.6 + uy * 0.8) * (0.1 + 0.3 * r()) * near;
    slab.up = (0.2 + 0.85 * near) * (0.8 + 0.4 * r());
    return slab;
  });
  const recess: Pt[] = [[hx, hy], [hx + hw, hy], [hx + hw, hy + hh], [hx, hy + hh]];
  // A slab too thin to survive its own crack has crumbled.
  for (const b of slabs) if (!b.held && polyArea(b.poly) < 300 * s * s) b.gone = true;
  const live = slabs.filter((b) => !b.gone);
  yield* seatClear(live, [recess], clearance(s));
  for (const b of live) b.bb = boxOf(b.poly);
  yield* fitTravel(live, [recess], clearance(s), WIDE * s);
  return slabs;
}

/** The whole weighing at once. */
export function weigh(polys: Pt[][], plan: FracturePlan, r: () => number): Slab[] {
  const job = weighSteps(polys, plan, r);
  for (;;) {
    const q = job.next();
    if (q.done) return q.value;
  }
}

/** The rects no crack enters, round the words and the controls. */
export const keepOf = (words: VisRect[]) => words.map((q) => grow(q, 9));

/** Starts a shock at (x, y). */
export function sendShock(shocks: Shock[], x: number, y: number, amp: number) {
  if (shocks.length >= SHOCK_MAX) shocks.shift();
  shocks.push({ x, y, amp, r: 0 });
}

/** Runs the shocks on by dt and returns the slabs they reached, each with the strength it was hit at. */
export function runShocks(slabs: Slab[], shocks: Shock[], dt: number, s: number): { slab: Slab; k: number }[] {
  const reached: { slab: Slab; k: number }[] = [];
  for (let i = shocks.length - 1; i >= 0; i--) {
    const w = shocks[i];
    const from = w.r;
    w.r += SHOCK_SPEED * s * dt;
    for (const b of slabs) {
      if (b.gone) continue;
      const d = Math.hypot(b.c[0] - w.x, b.c[1] - w.y);
      if (d < from || d >= w.r) continue;
      const k = (w.amp * Math.exp(-d / (900 * s)) * (b.held ? 0.12 : 1)) / Math.pow(b.m, 0.25);
      b.vz += 30 * k;
      reached.push({ slab: b, k });
    }
    if (w.r > 2600 * s) shocks.splice(i, 1);
  }
  return reached;
}

/** How open the wall stands for a loudness, and how far the track has run: 0 closed, 1 wide. */
export function openness(loud: number, progress: number | null | undefined): number {
  const p = progress == null ? 0.5 : clamp(progress, 0, 1);
  return clamp(loud * (0.92 + 0.16 * p) + 0.05 * p, 0, 1);
}

/** Steps every slab toward the opening `open` asks for, and settles its shock. `snap` lands it there at once. */
export function stepSlabs(slabs: Slab[], open: number, dt: number, snap: boolean) {
  const aim = smooth(0.2, 0.95, open);
  const n = Math.max(1, Math.ceil(dt * 120));
  const h = dt / n;
  // Two eases in a row, so the wall starts and stops gently; it closes slower than it opens.
  for (const b of slabs) {
    if (b.gone) continue;
    const tau = aim > b.o ? 0.3 : 0.8;
    b.aim = snap ? aim : b.aim + (aim - b.aim) * ease(dt, tau);
    b.o = snap ? aim : b.o + (b.aim - b.o) * ease(dt, tau);
    if (snap) {
      b.z = b.vz = 0;
      continue;
    }
    // Critically damped: a shock lifts a slab once and sets it down.
    for (let i = 0; i < n; i++) {
      b.vz += (-170 * b.z - 26 * b.vz) * h;
      b.z += b.vz * h;
    }
  }
}

export interface Pose {
  // The shift in px, the turn, and the height in slab thicknesses.
  x: number;
  y: number;
  a: number;
  z: number;
  // How far the face leans to the light, from the opening alone: a jolt moves a slab and never lights it.
  lean: number;
}

/** How far a shock may push this slab as it stands, px: under half the room to its nearest neighbour. */
export function slack(b: Slab): number {
  const k = Math.min(ROOM_STEPS - 1, Math.floor(b.o * ROOM_STEPS));
  return Math.max(0, Math.min(b.room[k] ?? 0, b.room[k + 1] ?? 0) - 1.05) / 2;
}

/** Where a slab stands now. */
export function poseOf(b: Slab, s: number): Pose {
  const push = b.held ? 0 : Math.min(slack(b), PUSH_MAX * s) * clamp(b.z * 1.5, 0, 1);
  const rise = smooth(0, 1, b.o);
  return {
    x: b.dx * b.o + b.ex * push,
    y: b.dy * b.o + b.ey * push,
    a: b.da * b.o,
    z: b.up * rise + Math.max(0, b.z),
    lean: b.slope * rise,
  };
}
