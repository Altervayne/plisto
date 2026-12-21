/*
 * The weight of the broken wall, framework-free: which slabs have already fallen, how far each of the others rides up
 * over its neighbours as the music opens the wall, and the shock a blow sends through them. The shock leaves the
 * struck point and reaches a slab after the time its distance takes, weaker with distance and with the slab's mass.
 *
 * The opening reads eased loudness and eased bands only, so under Calm the wall still opens and closes, slowly.
 */

// -- Local Imports --
import { boxOf, centroid, holds, hubDist, polyArea } from "./fracture";
import { clamp, ease, meets } from "../shared/concrete";

// -- Type Imports --
import type { Pt } from "./blow";
import type { FracturePlan } from "./fracture";
import type { Follower } from "../shared/concrete";
import type { VisRect } from "../../../../../visRuntime/protocol";

export interface Slab {
  poly: Pt[];
  c: Pt;
  bb: VisRect;
  // Area against the mean slab.
  m: number;
  // Fallen before the track starts.
  gone: boolean;
  // Under words or controls: it never leaves its place.
  held: boolean;
  // Fully open: the shift, the turn, the slope of the face along x and y, and the height in slab thicknesses.
  dx: number;
  dy: number;
  da: number;
  gx: number;
  gy: number;
  up: number;
  // The loudness it starts to move at, and the band it answers.
  from: number;
  band: number;
  // How far it is open, 0..1, and the heave its band adds.
  o: number;
  heave: number;
  // The jolt: height, slopes and push, each on its own spring.
  z: number;
  vz: number;
  tx: number;
  ty: number;
  vx: number;
  vy: number;
  push: number;
  px: number;
  py: number;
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

const smooth = (a: number, b: number, v: number) => {
  const k = clamp((v - a) / (b - a), 0, 1);
  return k * k * (3 - 2 * k);
};

/** Gives every slab its mass and its part in the opening. */
export function weigh(polys: Pt[][], plan: FracturePlan, words: VisRect[], r: () => number): Slab[] {
  const { s, hubs } = plan;
  const areas = polys.map(polyArea);
  const mean = areas.reduce((a, b) => a + b, 0) / Math.max(1, areas.length);
  return polys.map((poly, i) => {
    const c = centroid(poly);
    const bb = boxOf(poly);
    const m = clamp(areas[i] / mean, 0.2, 4);
    const held = holds(poly, words);
    let e = 9;
    let hub = hubs[0];
    for (const g of hubs) {
      const d = hubDist(g, c[0], c[1]);
      if (d < e) {
        e = d;
        hub = g;
      }
    }
    const gone = !held && !!hub && e < 0.46;
    const slab: Slab = {
      poly, c, bb, m, held, gone,
      dx: 0, dy: 0, da: 0, gx: 0, gy: 0, up: 0,
      from: 0.3, band: clamp(Math.round(21 - 15 * Math.sqrt(m) + r() * 5), 0, 23),
      o: 0, heave: 0, z: 0, vz: 0, tx: 0, ty: 0, vx: 0, vy: 0, push: 0, px: 0, py: 0,
    };
    if (held || gone || !hub || e > 1.55) return slab;
    // Away from the fracture, across it first, and down with the slab's own weight.
    const x = c[0] - hub.x;
    const y = c[1] - hub.y;
    const along = x * hub.ax + y * hub.ay;
    const side = -x * hub.ay + y * hub.ax >= 0 ? 1 : -1;
    let ux = -hub.ay * side + (hub.ax * along * 0.7) / hub.long;
    let uy = hub.ax * side + (hub.ay * along * 0.7) / hub.long + 0.22;
    const l = Math.hypot(ux, uy) || 1;
    ux /= l;
    uy /= l;
    const near = 1 - smooth(0.42, 1.55, e);
    let far = (26 + 118 * near) * near * s;
    // A slab stops short of the words, wherever it was heading.
    for (let k = 0; k < 14; k++) {
      const b: VisRect = [bb[0] + ux * far - 8, bb[1] + uy * far - 8, bb[2] + 30 * s, bb[3] + 34 * s];
      if (!words.some((q) => meets(b, q) && !meets(bb, q))) break;
      far *= 0.72;
    }
    // With no room to ride back, a slab at the heart of an opening would hang there alone: it has fallen too.
    if (e < 0.62 && far < 30 * s) {
      slab.gone = true;
      return slab;
    }
    slab.dx = ux * far;
    slab.dy = uy * far;
    slab.da = (r() - 0.5) * 0.62 * near;
    // The edge at the opening stands up, the far one stays bedded.
    const slope = (0.1 + 0.3 * r()) * near;
    slab.gx = -ux * slope;
    slab.gy = -uy * slope;
    slab.up = (0.2 + 0.85 * near) * (0.8 + 0.4 * r());
    slab.from = clamp(0.3 + 0.36 * smooth(0.4, 1.3, e) + (r() - 0.5) * 0.12, 0.2, 0.75);
    return slab;
  });
}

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
      const dx = b.c[0] - w.x;
      const dy = b.c[1] - w.y;
      const d = Math.hypot(dx, dy);
      if (d < from || d >= w.r) continue;
      const k = (w.amp * Math.exp(-d / (900 * s)) * (b.held ? 0.12 : 1)) / Math.pow(b.m, 0.45);
      const n = d || 1;
      b.vz += 23 * k;
      b.vx += (dx / n) * 5.5 * k;
      b.vy += (dy / n) * 5.5 * k;
      b.px = dx / n;
      b.py = dy / n;
      b.push = Math.min(1.5, b.push + k);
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

/** Steps every slab toward the opening `open` asks for, and rings its jolt out. `snap` lands it there at once. */
export function stepSlabs(slabs: Slab[], fol: Pick<Follower, "lev">, open: number, dt: number, snap: boolean) {
  const n = Math.max(1, Math.ceil(dt * 120));
  const h = dt / n;
  for (const b of slabs) {
    if (b.gone) continue;
    const lev = fol.lev[b.band];
    const aim = smooth(b.from, b.from + 0.4, open) * (0.72 + 0.28 * lev);
    // Heavy slabs take longer both ways, and all of them come down slower than they go up.
    const tau = (aim > b.o ? 0.45 : 1.3) * Math.pow(b.m, 0.4);
    b.o = snap ? aim : b.o + (aim - b.o) * ease(dt, tau);
    const lift = b.held ? 0 : (0.05 + 0.5 * b.o) * lev * open;
    b.heave = snap ? lift : b.heave + (lift - b.heave) * ease(dt, 0.12 + 0.1 * b.m);
    if (snap) {
      b.z = b.vz = b.tx = b.ty = b.vx = b.vy = b.push = 0;
      continue;
    }
    const k = 190 / Math.pow(b.m, 0.5);
    const c = 2 * Math.sqrt(k) * 0.42;
    for (let i = 0; i < n; i++) {
      b.vz += (-k * b.z - c * b.vz) * h;
      b.vx += (-k * b.tx - c * b.vx) * h;
      b.vy += (-k * b.ty - c * b.vy) * h;
      b.z += b.vz * h;
      b.tx += b.vx * h;
      b.ty += b.vy * h;
    }
    b.push *= Math.exp(-dt / 0.16);
  }
}

export interface Pose {
  // The shift in px, the turn, the slopes, and the height of the centre in slab thicknesses.
  x: number;
  y: number;
  a: number;
  gx: number;
  gy: number;
  z: number;
  // How far the face leans to the light, from the opening alone: a jolt moves a slab and never lights it.
  lean: number;
}

/** Where a slab stands now: it lifts clear before it slides. */
export function poseOf(b: Slab, s: number): Pose {
  const rise = smooth(0, 0.45, b.o);
  const slide = smooth(0.12, 1, b.o);
  return {
    x: b.dx * slide + b.px * b.push * 11 * s,
    y: b.dy * slide + b.py * b.push * 11 * s,
    a: b.da * slide,
    gx: b.gx * rise + clamp(b.tx, -0.25, 0.25),
    gy: b.gy * rise + clamp(b.ty, -0.25, 0.25),
    z: b.up * rise + b.heave + Math.max(-0.3, b.z),
    lean: (b.gx * 0.6 + b.gy * 0.8) * rise,
  };
}
