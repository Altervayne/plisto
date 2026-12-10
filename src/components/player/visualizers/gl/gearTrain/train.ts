/*
 * The Gear Train's trees of meshing gears. A tree grows from a root wheel, each child set on its parent's pitch
 * circle where it clears every gear already placed; a tree has no loops, so the train can always turn. A child's
 * angle is derived from its parent's, so the meshing is exact. Pure, in CSS pixels.
 */

// -- Local Imports --
import { TAU } from "./shapes";

// -- Type Imports --
import type { MetalName } from "./shapes";

export interface Gear {
  // The arbor, and where it is drawn this frame (an outer gear slides out of mesh).
  x: number;
  y: number;
  px: number;
  py: number;
  N: number;
  // Pitch and tip radii.
  r: number;
  ra: number;
  parent: Gear | null;
  // The direction from the parent's arbor.
  a: number;
  th: number;
  metal: MetalName;
  // An outer gear runs off the clutch; its clutch root is the first outer gear of its branch.
  outer: boolean;
  clutchRoot: boolean;
  root: Gear | null;
  // The clutch's state at this gear, the slide out of mesh, its own phase and rate, and its free-running rate.
  c: number;
  off: number;
  phi: number;
  vOwn: number;
  idle: number;
  first: boolean;
  tPrev: number;
  // Stagger in the clutch's close, and the jewel glint and clutch spark.
  stag: number;
  glint: number;
  spark: number;
}

export interface TrainSpec {
  W: number;
  H: number;
  x: number;
  y: number;
  N: number;
  mu: number;
  max: number;
  rand: () => number;
  counts: number[];
  // Extra searches per gear when a large block hems the train in; 0 for the usual search.
  tries?: number;
  reject?: (x: number, y: number, ra: number) => boolean;
  clear?: (x: number, y: number) => number;
}

function makeGear(x: number, y: number, N: number, mu: number, parent: Gear | null, a: number, stag: number): Gear {
  const r = N * mu;
  return {
    x,
    y,
    px: x,
    py: y,
    N,
    r,
    ra: r + 2 * mu,
    parent,
    a,
    th: 0,
    metal: "brass",
    outer: false,
    clutchRoot: false,
    root: null,
    c: 0,
    off: 0,
    phi: 0,
    vOwn: 0,
    idle: 0,
    first: true,
    tPrev: 0,
    stag,
    glint: 0,
    spark: 0,
  };
}

/** Grows a tree of meshing gears from a root at (x, y), breadth first, then fills gaps with small gears. */
export function buildTrain(o: TrainSpec): Gear[] {
  const { rand, mu, W, H } = o;
  const gears: Gear[] = [makeGear(o.x, o.y, o.N, mu, null, 0, rand())];
  const tryChild = (p: Gear, counts: number[], tries: number, bigFirst: boolean) => {
    const a0 = rand() * TAU;
    for (let k = 0; k < tries && gears.length < o.max; k++) {
      const a = a0 + (k * TAU) / tries + (rand() - 0.5) * 0.35;
      const pick = bigFirst && k < tries * 0.4 ? 1 - rand() * rand() : rand();
      const N = counts[Math.min(counts.length - 1, Math.floor(pick * counts.length))];
      const r = N * mu;
      const d = p.r + r;
      const x = p.x + Math.cos(a) * d;
      const y = p.y + Math.sin(a) * d;
      const ra = r + 2 * mu;
      if (x < -0.45 * r || x > W + 0.45 * r || y < -0.45 * r || y > H + 0.45 * r) continue;
      const clear = o.clear ? o.clear(x, y) : 3;
      let ok = !o.reject || !o.reject(x, y, ra);
      for (let i = 0; ok && i < gears.length; i++) {
        const q = gears[i];
        if (q === p) continue;
        if (Math.hypot(x - q.x, y - q.y) < ra + q.ra + clear) ok = false;
      }
      if (ok) gears.push(makeGear(x, y, N, mu, p, a, rand()));
    }
  };
  let qi = 0;
  const tries = o.tries || 12;
  while (qi < gears.length && gears.length < o.max) {
    const p = gears[qi++];
    tryChild(p, o.counts, p.parent ? tries : 44, true);
  }
  const small = o.counts.slice(0, Math.ceil(o.counts.length * 0.45));
  for (let i = 0, n = gears.length; i < n && gears.length < o.max; i++) tryChild(gears[i], small, o.tries ? 2 * tries : 10, false);
  return gears;
}

/** A child's angle from its parent's: a tooth meets a gap on the line of centres, ratio Np / Nc, opposite sense. */
export function meshAngle(g: Gear): number {
  const p = g.parent;
  if (!p) return g.th;
  return g.a + Math.PI - Math.PI / g.N - ((p.th - g.a) * p.N) / g.N;
}

/** Sets every angle of a tree from its root's. */
export function solveTrain(gears: Gear[], rootAngle: number) {
  gears[0].th = rootAngle;
  for (let i = 1; i < gears.length; i++) gears[i].th = meshAngle(gears[i]);
}
