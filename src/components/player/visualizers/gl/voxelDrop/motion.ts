/*
 * The Voxel Drop motion: cubes waiting in the air over the slab and sinking slowly, the lowest slammed home on a beat,
 * pebbles dropped by the hits, the rings that run out from where they land, the chips they throw, and the slab's
 * heights from the bands. A cube falls with gathering speed and lands in FALL seconds; the blow first drives a dent
 * into the slab and the ring climbs out of it.
 *
 * Every rebuild reseeds the generator, so the same layout and song give the same frames.
 */

// -- Local Imports --
import { band, clamp, ease } from "../shared/lines";

// -- Type Imports --
import type { MockRgb } from "../shared/mockStage";
import type { Plaza, VoxelCell } from "./plaza";
import type { VisualSignal } from "../../../../../state/player/visualSignal";

export type VoxelSignal = Pick<VisualSignal, "bands" | "beat" | "beatWeight" | "bassHit" | "midHit" | "highHit" | "loudness" | "drive">;

// Blocks a second the ring runs out at, and the seconds it lasts.
const WAVE_SPEED = 13;
const WAVE_LIFE = 2.4;
// Seconds a cube takes to fall home, and the ring takes to climb out of the dent.
export const FALL = 0.07;
const RISE = 0.055;
const SEED = 7;

export interface VoxelCube {
  cell: VoxelCell;
  z: number;
  age: number;
  ph: number;
  // Seconds since the cube was let go, or -1 while it waits.
  fall: number;
  z0: number;
  size: number;
  amp: number;
  done: boolean;
}

export interface VoxelImpact {
  i: number;
  j: number;
  cell: VoxelCell;
  age: number;
  amp: number;
  z0: number;
  big: boolean;
}

export interface VoxelDust {
  i: number;
  j: number;
  z: number;
  vi: number;
  vj: number;
  vz: number;
  col: MockRgb;
  age: number;
}

export interface VoxelMotion {
  plaza: Plaza | null;
  cubes: VoxelCube[];
  impacts: VoxelImpact[];
  dust: VoxelDust[];
  lift: Float32Array;
  seed: number;
  lastHit: number[];
  prevHit: number[];
  clock: number;
  ride: number;
  seeded: boolean;
}

export function createVoxelMotion(): VoxelMotion {
  return {
    plaza: null,
    cubes: [],
    impacts: [],
    dust: [],
    lift: new Float32Array(24),
    seed: SEED,
    lastHit: [0, 0, 0],
    prevHit: [0, 0, 0],
    clock: 0,
    ride: 0.2,
    seeded: false,
  };
}

/** The next value of the motion's generator, in 0..1. */
export function voxelRnd(m: VoxelMotion): number {
  m.seed = (m.seed * 1664525 + 1013904223) >>> 0;
  return m.seed / 4294967296;
}

/** Reseeds the generator for a new slab. */
export function reseedVoxel(m: VoxelMotion) {
  m.seed = SEED;
}

/** Puts a new slab under the motion with `n` cubes already waiting over it. */
export function restartVoxel(m: VoxelMotion, plaza: Plaza, n: number) {
  m.plaza = plaza;
  m.cubes = [];
  m.impacts = [];
  m.dust = [];
  for (let k = 0; k < n; k++) spawn(m, true, k / n);
}

function pick(m: VoxelMotion, group: number): VoxelCell | null {
  const open = m.plaza?.open ?? [];
  for (let tries = 0; tries < 12; tries++) {
    const g = open[group].length ? group : open.findIndex((o) => o.length);
    if (g < 0) return null;
    const cell = open[g][Math.floor(voxelRnd(m) * open[g].length)];
    if (!cell.cube) return cell;
  }
  return null;
}

/** A cube appears high over a block and sinks toward its waiting height; settled gives one already waiting. */
function spawn(m: VoxelMotion, settled: boolean, at: number) {
  const r = voxelRnd(m);
  const cell = pick(m, r < 0.45 ? 0 : r < 0.8 ? 1 : 2);
  if (!cell) return;
  const cube: VoxelCube = { cell, z: settled ? 3 + 5 * at : 9.5, age: settled ? 3 : 0, ph: voxelRnd(m) * 6.28, fall: -1, z0: 0, size: 1, amp: 0, done: false };
  cell.cube = cube;
  m.cubes.push(cube);
}

function land(m: VoxelMotion, cube: VoxelCube, amp: number) {
  const c = cube.cell;
  m.impacts.push({ i: c.i, j: c.j, cell: c, age: 0, amp, z0: cube.z0, big: cube.size === 1 });
  if (m.impacts.length > 9) m.impacts.shift();
  c.stack = Math.min(2.2, c.stack + cube.size);
  if (cube.size === 1) {
    for (let k = 0; k < 7; k++) {
      const th = voxelRnd(m) * 6.28;
      const sp = 2.5 + 3 * voxelRnd(m);
      m.dust.push({ i: c.i, j: c.j, z: c.h + 1, vi: Math.cos(th) * sp, vj: Math.sin(th) * sp, vz: 5 + 5 * voxelRnd(m), col: c.col, age: 0 });
    }
  }
  if (c.cube === cube) c.cube = null;
}

/** The ring height at a block from every recent landing, in block units. */
export function waveAt(impacts: readonly VoxelImpact[], cell: Pick<VoxelCell, "i" | "j">): number {
  let w = 0;
  for (const p of impacts) {
    const d = Math.hypot(cell.i - p.i, cell.j - p.j);
    const x = d - p.age * WAVE_SPEED;
    // One clean crest per cube; a pebble only ripples the blocks around it. The crest is not there on the frame the
    // cube lands: the blow first drives a dent into the slab, and the crest climbs out of it.
    const rise = 1 - Math.exp(-p.age / RISE);
    w +=
      (p.amp * rise * Math.exp(-p.age / (p.big ? 0.85 : 0.3)) * (Math.exp(-(x * x) / 3) - 0.4 * Math.exp(-((x + 2.8) * (x + 2.8)) / 4))) /
      (1 + 0.03 * d);
    if (d < 3.2) w -= p.amp * 1.1 * Math.exp((-d * d) / 1.5) * Math.exp(-p.age / 0.15);
  }
  return w;
}

/**
 * Steps the motion by `dt`. `live` is false under Calm or paused: nothing falls, the cubes hang and the slab only
 * breathes with the bands. The first step lands on the signal, so a still shows the song.
 */
export function stepVoxel(m: VoxelMotion, s: VoxelSignal, dt: number, t: number, live: boolean) {
  const P = m.plaza;
  if (!P) return;
  m.clock += dt;
  const target = 0.12 + 0.3 * clamp((s.loudness - 0.3) / 0.57, 0, 1.15);
  for (let b = 0; b < 24; b++) m.lift[b] = m.seeded ? m.lift[b] + (s.bands[b] - m.lift[b]) * ease(dt, 0.09) : s.bands[b];

  // The waiting cubes sink slowly; the lowest is the next to go.
  for (const c of m.cubes) {
    c.age += dt;
    if (c.fall < 0) c.z += (3 - c.z) * ease(dt, c.age < 0.8 ? 0.35 : 2.4);
  }
  if (live && s.beat > 0) {
    let next: VoxelCube | null = null;
    for (const c of m.cubes) if (c.fall < 0 && c.size === 1 && c.age > 0.25 && (!next || c.z < next.z)) next = c;
    if (next) {
      next.fall = 0;
      next.z0 = next.z;
      next.amp = clamp(1.9 + 0.9 * s.beat, 1.8, 3.2);
      spawn(m, false, 0);
    }
  }
  if (live) {
    [s.bassHit, s.midHit, s.highHit].forEach((v, g) => {
      if (v > 0.55 && m.prevHit[g] <= 0.55 && m.clock - m.lastHit[g] > 0.3 && !(s.beat > 0)) {
        m.lastHit[g] = m.clock;
        const cell = pick(m, g);
        if (cell) {
          const p: VoxelCube = { cell, z: 3.2, age: 1, ph: 0, fall: 0, z0: 3.2, size: 0.5, amp: 0.28 + 0.2 * Math.min(1, v), done: false };
          cell.cube = p;
          m.cubes.push(p);
        }
      }
      m.prevHit[g] = v;
    });
  }
  for (const c of m.cubes) {
    if (c.fall < 0) continue;
    // Dropped, not lowered: the cube gathers speed all the way down.
    c.fall += dt;
    c.z = c.z0 * Math.max(0, 1 - (c.fall / FALL) * (c.fall / FALL));
    if (c.fall >= FALL) {
      land(m, c, c.amp);
      c.done = true;
    }
  }
  m.cubes = m.cubes.filter((c) => !c.done);
  for (const p of m.impacts) {
    p.age += dt;
    // The ring grows into the beat's weight as the bass lands.
    if (p.big && p.age < 0.15 && live) p.amp += Math.max(0, clamp(1.9 + 1.1 * s.beatWeight, 1.8, 3.6) - p.amp) * ease(dt, 0.03);
  }
  m.impacts = m.impacts.filter((p) => p.age < WAVE_LIFE);
  for (const d of m.dust) {
    d.age += dt;
    d.i += d.vi * dt;
    d.j += d.vj * dt;
    d.z += d.vz * dt;
    d.vz -= 26 * dt;
  }
  m.dust = m.dust.filter((d) => d.age < 0.9 && d.z > -1);

  // The bands shape the slab and loudness sets how high it rides, so a louder spectrum tilts the slab without
  // raising all of it.
  let mean = 0;
  for (let b = 0; b < 24; b++) mean += m.lift[b] / 24;
  m.ride = m.seeded ? m.ride + (target - m.ride) * ease(dt, 0.4) : target;
  m.seeded = true;
  for (const c of P.cells) {
    c.stack = Math.max(0, c.stack - dt * 0.42);
    const breathe = 0.12 * Math.sin(t * 0.7 + c.i * 0.35 - c.j * 0.28);
    c.h = c.rest + 1.2 * (band(m.lift, c.u * 23) - mean + m.ride) * c.vary + breathe + waveAt(m.impacts, c);
  }
}
