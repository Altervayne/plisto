/*
 * The orbits as numbers: the sets of rings for each place, the free run across the stage, where the far end of the
 * orbits points, the kick that runs round them, and where a bar sits on its ellipse. The cover is the focus of every
 * ring and the bars keep Kepler's time, quick near the cover and slow at the far end.
 */

// -- Local Imports --
import { TAU } from "../shared/lines";

// -- Type Imports --
import type { BeatMark, StageBox } from "../shared/rings";
import type { MockStage } from "../shared/mockStage";

/** The eccentricity of every orbit. */
export const ORBIT_ECC = 0.2;
/** The minor-axis factor of every orbit. */
export const ORBIT_MINOR = Math.sqrt(1 - ORBIT_ECC * ORBIT_ECC);

/** One orbit: semi-major axis in cover widths, bar count, first and last band, bar width. */
export type OrbitSet = readonly [number, number, number, number, number];

export const ORBIT_SETS: Record<"center" | "corner", readonly OrbitSet[]> = {
  center: [
    [0.95, 16, 0, 5, 6.5],
    [1.08, 24, 6, 14, 4.6],
    [1.21, 36, 15, 23, 3.2],
  ],
  corner: [
    [0.36, 8, 0, 3, 7],
    [0.55, 12, 4, 8, 6],
    [0.76, 18, 9, 13, 5],
    [0.98, 26, 14, 18, 4],
    [1.2, 34, 19, 23, 3.2],
  ],
};

export const setsFor = (st: MockStage) => ORBIT_SETS[st.geo.place === "corner" ? "corner" : "center"];

/** The free run from the cover's centre across the long axis, the shorter of its two ways. */
export function freeRun(box: StageBox, cx: number, cy: number, wp: number): number {
  const dx = Math.abs(Math.sin(wp));
  const dy = Math.abs(Math.cos(wp));
  const rx = dx > 0.01 ? Math.min(cx - box.x0, box.x1 - cx) / dx : 1e9;
  const ry = dy > 0.01 ? Math.min(cy, box.floor - cy) / dy : 1e9;
  return Math.min(rx, ry);
}

/** The angle of the far end: where the stage is deepest, and away from the words. */
export function apoapsisAngle(st: MockStage, box: StageBox, cx: number, cy: number): number {
  let best = 0;
  let bestD = -1;
  const t = st.geo.text;
  const tx = t[0] + t[2] / 2;
  const ty = t[1] + t[3] / 2;
  const toText = Math.atan2(ty - cy, tx - cx);
  for (let i = 0; i < 16; i++) {
    const a = ((i + 0.5) / 16) * TAU;
    const dx = Math.cos(a);
    const dy = Math.sin(a);
    const rx = dx > 0 ? (box.x1 - cx) / dx : (box.x0 - cx) / dx;
    const ry = dy > 0 ? (box.floor - cy) / dy : -cy / dy;
    let d = Math.min(rx, ry);
    const off = Math.abs(((a - toText + Math.PI * 3) % TAU) - Math.PI);
    if (off < 0.9) d *= 0.75;
    if (d > bestD) {
      bestD = d;
      best = a;
    }
  }
  return best;
}

/** How far the beats still running have kicked a bar outward, `delay` seconds behind the beat. */
export function orbitKick(list: readonly BeatMark[], t: number, delay: number): number {
  let v = 0;
  for (const b of list) {
    const x = t - b.t - delay;
    if (x > 0 && x < 1.2) v += b.a * (1 - Math.exp(-x / 0.03)) * Math.exp(-x / 0.2);
  }
  return v;
}

export interface OrbitFrame {
  cx: number;
  cy: number;
  // Semi-major axis in px, the tilt of the minor axis, and the cos and sin of the far end's turn.
  a: number;
  tq: number;
  cw: number;
  sw: number;
}

/** Writes into `out` the bar's x, y and the unit direction of the orbit's radius there, for mean anomaly `M` kicked by `kk`. */
export function orbitPoint(o: OrbitFrame, M: number, kk: number, out: number[]) {
  let E = M + ORBIT_ECC * Math.sin(M);
  for (let q = 0; q < 3; q++) E -= (E - ORBIT_ECC * Math.sin(E) - M) / (1 - ORBIT_ECC * Math.cos(E));
  const xo = o.a * (Math.cos(E) - ORBIT_ECC);
  const yf = o.a * ORBIT_MINOR * Math.sin(E);
  const r = Math.hypot(xo, yf);
  const yo = yf * o.tq;
  const k = 1 + 0.085 * kk;
  const rx = xo * o.cw - yo * o.sw;
  const ry = xo * o.sw + yo * o.cw;
  out[0] = o.cx + rx * k;
  out[1] = o.cy + ry * k;
  out[2] = rx / r;
  out[3] = ry / r;
}

/** The mean-anomaly step between two points of a bar's wake: longer the faster the orbit and the harder the beat. */
export const wakeStep = (rate: number, spin: number, env: number) => 0.012 * rate * (0.4 + spin + 2.5 * env);

/** The share of strength a wake keeps: the beat lengthens it and thins it by as much, so its light holds. */
export const wakeThin = (spin: number, env: number) => (0.4 + spin) / (0.4 + spin + 2.5 * env);
