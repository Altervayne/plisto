/*
 * Draws Spill's ribbon: its shadow on the table, then the tape as quads between two edges offset by the half width
 * signed by the twist, so a twist pinches to a point and the matte oxide side and the glossy back swap. A lifted
 * stretch stands off the table, so its shadow falls further and softer.
 */

// -- Local Imports --
import { shadeBy } from "../shared/analog";
import { clamp, mix, rgba } from "../shared/lines";

// -- Type Imports --
import type { SpillMotion } from "./motion";
import type { RibbonPoint } from "./ribbon";
import type { LineCtx } from "../shared/lines";
import type { MockRgb, MockStage } from "../shared/mockStage";

// The speed a ripple runs down the ribbon, in CSS pixels a second.
const RIPPLE_SPEED = 900;
// The light rakes from the upper left.
const SUN = [-0.6, -0.8] as const;

/** The tape's oxide colour for the theme, shared with the packs in the cassette window. */
export const oxideOf = (st: Pick<MockStage, "light">): MockRgb => mix([92, 58, 36], [86, 54, 34], st.light);

/** Scratch arrays for one frame of the ribbon, grown to the longest ribbon seen. */
export interface TapeBuffers {
  X: Float32Array;
  Y: Float32Array;
  lift: Float32Array;
  Lx: Float32Array;
  Ly: Float32Array;
  Rx: Float32Array;
  Ry: Float32Array;
  cs: Float32Array;
}

export function tapeBuffers(n: number, held: TapeBuffers | null): TapeBuffers {
  if (held && held.X.length >= n) return held;
  const a = () => new Float32Array(n);
  return { X: a(), Y: a(), lift: a(), Lx: a(), Ly: a(), Rx: a(), Ry: a(), cs: a() };
}

export function drawTape(c: LineCtx, st: MockStage, pts: readonly RibbonPoint[], hw: number, m: SpillMotion, t: number, B: TapeBuffers) {
  const day = st.light === 1;
  const n = pts.length;
  const { X, Y, lift, Lx, Ly, Rx, Ry, cs } = B;
  // Per point: the loops' lift, as a shift out from the loop's own centre so the ribbon beyond it does not move.
  for (let i = 0; i < n; i++) {
    const p = pts[i];
    const open = p.loop * (0.15 + 0.85 * m.swell);
    X[i] = p.x + (p.x - p.cx) * 0.16 * open;
    Y[i] = p.y + (p.y - p.cy) * 0.16 * open;
    lift[i] = open;
  }
  // Each beat's ripple: a bump along the normal travelling from the shell.
  for (const bt of m.ripples) {
    const age = t - bt.t;
    const front = age * RIPPLE_SPEED;
    const life = Math.exp(-age / 1.2);
    if (life < 0.02) continue;
    for (let i = 1; i < n - 1; i++) {
      const d = (pts[i].s - front) / 70;
      if (d < -3 || d > 3) continue;
      const bump = bt.a * life * Math.exp(-d * d);
      const tx = pts[i + 1].x - pts[i - 1].x;
      const ty = pts[i + 1].y - pts[i - 1].y;
      const L = Math.hypot(tx, ty) || 1;
      X[i] += (-ty / L) * bump * 10 * Math.sin(d * 2.4);
      Y[i] += (tx / L) * bump * 10 * Math.sin(d * 2.4);
      lift[i] += bump * 0.8;
    }
  }
  for (let i = 0; i < n; i++) {
    const a = Math.max(0, i - 2);
    const b = Math.min(n - 1, i + 2);
    const tx = X[b] - X[a];
    const ty = Y[b] - Y[a];
    const L = Math.hypot(tx, ty) || 1;
    const co = Math.cos((pts[i].tw - m.twist) * Math.PI);
    const w = (co < 0 ? -1 : 1) * Math.max(0.55, hw * Math.abs(co));
    cs[i] = co;
    Lx[i] = X[i] - (ty / L) * w;
    Ly[i] = Y[i] + (tx / L) * w;
    Rx[i] = X[i] + (ty / L) * w;
    Ry[i] = Y[i] - (tx / L) * w;
  }
  const quad = (i: number, ox: number, oy: number) => {
    c.beginPath();
    c.moveTo(Lx[i - 1] + ox, Ly[i - 1] + oy);
    c.lineTo(Lx[i] + ox, Ly[i] + oy);
    c.lineTo(Rx[i] + ox, Ry[i] + oy);
    c.lineTo(Rx[i - 1] + ox, Ry[i - 1] + oy);
    c.closePath();
    c.fill();
  };
  c.fillStyle = day ? "rgba(40,36,60,0.10)" : "rgba(0,0,0,0.45)";
  for (let i = 1; i < n; i++) {
    const o = 1.5 + lift[i] * 9;
    quad(i, o * 0.6, o);
  }
  const oxide = oxideOf(st);
  const back = mix([60, 48, 42], [58, 46, 40], st.light);
  const gloss: MockRgb = day ? [250, 238, 222] : [255, 226, 190];
  for (let i = 1; i < n; i++) {
    const co = cs[i];
    const face = Math.abs(co);
    const tx = X[i] - X[i - 1];
    const ty = Y[i] - Y[i - 1];
    const L = Math.hypot(tx, ty) || 1;
    const rake = Math.abs((tx / L) * SUN[1] - (ty / L) * SUN[0]);
    const tilt = Math.sqrt(Math.max(0, 1 - co * co));
    let col: MockRgb;
    if (co >= 0) col = shadeBy(oxide, -0.45 * (1 - face) + 0.08 * rake);
    else {
      // The glossy back catches the light where it tilts across the rake, as strongly as the song is loud.
      const spec = Math.pow(tilt * rake, 3) * (0.35 + 0.65 * m.light) + 0.18 * Math.pow(face, 4) * rake;
      col = mix(shadeBy(back, -0.4 * (1 - face)), gloss, clamp(spec, 0, 0.9));
    }
    c.fillStyle = rgba(col);
    quad(i, 0, 0);
  }
}
