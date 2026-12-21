/*
 * Draws one spring. A close-wound spring reads as a ribbed silver tube: the swept blur a vibrating wire leaves, the
 * dark core of the back strands seen through the gaps, one slanted rib per turn in three tones, a glint along the top
 * on the loudness and a shade along the bottom. Each wave packet disperses as it runs, so the short waves run ahead,
 * and reflects softer off the far end; a ringing spring adds its standing mode.
 */

// -- Local Imports --
import { shadeBy } from "../shared/analog";
import { clamp, mix, rgba } from "../shared/lines";

// -- Type Imports --
import type { SpringMotion } from "./motion";
import type { LineCtx } from "../shared/lines";
import type { MockStage } from "../shared/mockStage";

/** Segments along one spring. */
const N = 240;
// How long a packet runs before it has died away, in seconds.
const WAVE_LIFE = 3.2;
// Packet speed, in spring lengths a second.
const WAVE_SPEED = 1.25;
// The rib passes: from and to across the tube, tone, and stroke width over the pitch.
const RIBS: readonly [number, number, number, number][] = [
  [-0.5, -0.12, 0.42, 0.5],
  [-0.14, 0.2, 0.08, 0.55],
  [0.18, 0.5, -0.3, 0.5],
];

/** Scratch points of one spring: x, y and the blur half width per segment end. */
export interface CoilBuffers {
  X: Float32Array;
  Y: Float32Array;
  B: Float32Array;
}

export const coilBuffers = (): CoilBuffers => ({ X: new Float32Array(N + 1), Y: new Float32Array(N + 1), B: new Float32Array(N + 1) });

/**
 * Draws spring `si` from x0 along `len` at height y with tube diameter D, in the current transform. Returns the
 * spring's two end points, for the wires to the transducers.
 */
export function drawCoil(
  c: LineCtx,
  st: Pick<MockStage, "light">,
  m: SpringMotion,
  t: number,
  si: number,
  x0: number,
  len: number,
  y: number,
  D: number,
  buf: CoilBuffers,
): [number, number, number, number] {
  const { X, Y, B } = buf;
  const steel = mix([168, 170, 178], [150, 152, 160], st.light);
  const ring = m.ring[si];
  const rph = m.ringT[si];
  const mode = Math.max(2, Math.round((3 + si) * Math.min(1, len / 1000)));
  const spread = Math.max(1, 1000 / len);
  for (let k = 0; k <= N; k++) {
    const u = k / N;
    let dy = 0;
    let dx = 0;
    let blur = 0;
    for (const w of m.waves) {
      const age = t - w.t;
      if (age > WAVE_LIFE || age < 0) continue;
      const decay = Math.exp(-age / 1.1) * w.a;
      for (let dir = 1; dir >= -1; dir -= 2) {
        const front = dir > 0 ? age * WAVE_SPEED : 2 - age * WAVE_SPEED;
        const s = (0.05 + age * 0.07) * spread;
        const d = (dir * (u - front)) / s;
        if (d < -3 || d > 3) continue;
        const env = Math.exp(-d * d * 0.6) * decay * (dir > 0 ? 1 : 0.65);
        const ph = d * 3.6 + d * Math.abs(d) * 1.1 + si * 1.7;
        dy += env * D * 0.5 * Math.sin(ph);
        dx += env * 0.006 * Math.cos(ph);
        blur += env * D * 0.35;
      }
    }
    const sm = Math.sin(mode * Math.PI * u);
    dy += ring * D * 0.32 * sm * Math.sin(rph) + Math.sin(u * 90 + t * 34 + si) * m.hum;
    blur += ring * D * 0.32 * Math.abs(sm) + m.hum * 0.6;
    dy += m.crash * Math.sin(u * 11 + t * 27 + si) * D * 0.5;
    X[k] = x0 + clamp(u + dx, 0, 1) * len;
    Y[k] = y + dy;
    B[k] = blur;
  }
  const day = st.light === 1;

  // Swept blur: the band the ringing wire covers, faint steel.
  c.fillStyle = rgba(steel, day ? 0.2 : 0.16);
  c.beginPath();
  c.moveTo(X[0], Y[0] - D / 2 - B[0]);
  for (let k = 1; k <= N; k++) c.lineTo(X[k], Y[k] - D / 2 - B[k]);
  for (let k = N; k >= 0; k--) c.lineTo(X[k], Y[k] + D / 2 + B[k]);
  c.closePath();
  c.fill();

  // Core: the back strands seen through the gaps, dark.
  c.lineCap = "butt";
  c.lineJoin = "round";
  c.strokeStyle = rgba(shadeBy(steel, day ? -0.5 : -0.62), 0.92);
  c.lineWidth = D;
  c.beginPath();
  c.moveTo(X[0], Y[0]);
  for (let k = 1; k <= N; k++) c.lineTo(X[k], Y[k]);
  c.stroke();

  // Ribs: one stroke per turn, slanted by the pitch; the turns bunch where the wave compresses the coil.
  const at = (u: number, out: number[]) => {
    const p = clamp(u, 0, 1) * N;
    const i = Math.min(N - 1, Math.floor(p));
    const k = p - i;
    out[0] = X[i] + (X[i + 1] - X[i]) * k;
    out[1] = Y[i] + (Y[i + 1] - Y[i]) * k;
  };
  const p = [0, 0];
  const pa = [0, 0];
  const pb = [0, 0];
  const pitch = Math.max(3, D * 0.2);
  const turns = Math.round(len / pitch);
  const sl = pitch * 0.5;
  for (const [lo, hi, tone, wd] of RIBS) {
    c.strokeStyle = rgba(shadeBy(steel, tone));
    c.lineWidth = pitch * wd;
    c.beginPath();
    for (let n = 0; n <= turns; n++) {
      at(n / turns, p);
      at(n / turns - 0.012, pa);
      at(n / turns + 0.012, pb);
      const l = Math.hypot(pb[0] - pa[0], pb[1] - pa[1]) || 1;
      const tx = (pb[0] - pa[0]) / l;
      const ty = (pb[1] - pa[1]) / l;
      c.moveTo(p[0] - ty * D * lo - tx * sl * lo, p[1] + tx * D * lo - ty * sl * lo);
      c.lineTo(p[0] - ty * D * hi - tx * sl * hi, p[1] + tx * D * hi - ty * sl * hi);
    }
    c.stroke();
  }

  // Glint along the top of the tube on the eased loudness, and the shade along its underside.
  const edge = (off: number, col: string, w: number) => {
    c.strokeStyle = col;
    c.lineWidth = w;
    c.beginPath();
    for (let k = 0; k <= N; k += 2) {
      const q = Math.min(N, k + 1);
      const l = Math.hypot(X[q] - X[k], Y[q] - Y[k]) || 1;
      const x = X[k] - ((Y[q] - Y[k]) / l) * off;
      const yy = Y[k] + ((X[q] - X[k]) / l) * off;
      if (k) c.lineTo(x, yy);
      else c.moveTo(x, yy);
    }
    c.stroke();
  };
  edge(-D * 0.3, `rgba(255,255,255,${0.12 + 0.4 * clamp(m.light, 0, 1)})`, Math.max(1, D * 0.08));
  edge(D * 0.36, "rgba(0,0,0,0.22)", Math.max(1, D * 0.14));
  return [X[0], Y[0], X[N], Y[N]];
}
