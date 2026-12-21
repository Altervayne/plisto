/*
 * The fittings of the great kilim's loom: the reed in its batten, the hanks of yarn hanging from the fell, the threads
 * left without ink behind the words, and the plain linen apron over the breast beam on a light stage.
 */

// -- Local Imports --
import { LOTS, YARN, fromLch } from "./dyes";
import { paintRow } from "./threads";
import { TAU, clamp, css, rng, shade } from "../shared/paint";

// -- Type Imports --
import type { Draft } from "./draft";
import type { Lch } from "./dyes";
import type { KilimPlan } from "./plan";
import type { RowInk, ThreadTable } from "./threads";
import type { Ctx2D, Rgb, Scratch } from "../shared/paint";

/** A hank of yarn on warp end `q`, in the last yarn woven above it. */
export interface Bobbin {
  q: number;
  len: number;
  phase: number;
  col: Rgb | null;
}

/** One cloth on its loom. */
export interface Cloth {
  plan: KilimPlan;
  // Null until it is drawn up, a frame after the warp is strung.
  draft: Draft | null;
  table: ThreadTable;
  ink: RowInk;
  lots: Float32Array;
  ring: OffscreenCanvas;
  rx: Ctx2D;
  // The rows the ring holds.
  cap: number;
  open: OffscreenCanvas;
  ox: Ctx2D;
  strip: ImageData;
  reed: OffscreenCanvas;
  // The bare warp without ink, on the threads behind the words, or null.
  plain: OffscreenCanvas | null;
  // The whole warp before the pattern is inked on it, as a repeat.
  raw: CanvasPattern | null;
  // The linen apron over the breast beam on a light stage, or null.
  apron: OffscreenCanvas | null;
  bobbins: Bobbin[];
}

/** The remainder with the sign of the divisor. */
export const mod = (a: number, n: number) => ((a % n) + n) % n;

export function context(cv: OffscreenCanvas): Ctx2D {
  const c = cv.getContext("2d");
  if (!c) throw new Error("2d context unavailable");
  return c;
}

/** The reed in its batten: a wooden bar across the stage with fine teeth under it. */
export function drawReed(cv: OffscreenCanvas, plan: KilimPlan, wood: Rgb, dpr: number) {
  const c = context(cv);
  const bar = Math.round(8 * dpr);
  const { end, x0, w } = plan;
  for (let x = x0; x < w; x += end) {
    c.fillStyle = css(shade(wood, 0.18), 0.85);
    c.fillRect(x, bar - 1, Math.max(1, Math.round(end * 0.22)), cv.height - bar);
  }
  const g = c.createLinearGradient(0, 0, 0, bar);
  g.addColorStop(0, css(shade(wood, 0.34)));
  g.addColorStop(0.3, css(wood));
  g.addColorStop(1, css(shade(wood, -0.5)));
  c.fillStyle = g;
  c.fillRect(0, 0, w, bar);
  const r = rng(31);
  for (let i = 0; i < w / (26 * dpr); i++) {
    c.fillStyle = css(shade(wood, r() < 0.5 ? -0.35 : 0.2), 0.4);
    c.fillRect(r() * w, Math.round(r() * bar * 0.8), (20 + r() * 90) * dpr, Math.max(1, Math.round(dpr * 0.7)));
  }
}

/** Bare warp without ink as a repeat down the stage, a few rows painted once. */
export function rawWarp(scratch: Scratch, c: Cloth, wool: readonly number[]): CanvasPattern | null {
  const { plan, table, strip } = c;
  const N = plan.draft.ends;
  const blank: Draft = { ends: N, passes: 1, yarn: new Uint8Array(N), band: new Uint8Array(N), slit: new Uint8Array(N) };
  const ink: RowInk = { ...c.ink, ink: 0, wool };
  // The ply repeats every `n` rows' worth of pixels.
  const n = table.warp.length / plan.end;
  const cv = scratch(plan.w, n * plan.row);
  const x = context(cv);
  for (let r = 0; r < n; r++) {
    paintRow(strip.data, plan.w, plan.x0, -r, plan.rows, blank, table, ink, () => 0, () => 0, true);
    x.putImageData(strip, 0, r * plan.row);
  }
  return x.createPattern(cv, "repeat");
}

/** The threads left without ink behind the words, each to its own length. */
export function barePatch(scratch: Scratch, c: Cloth, dark: boolean): OffscreenCanvas | null {
  const { plan } = c;
  const tall = Math.max(...plan.plain);
  if (tall < 1) return null;
  const cv = scratch(plan.w, tall);
  const x = context(cv);
  const warp = rawWarp(scratch, c, dark ? shade(c.ink.wool, -0.22) : c.ink.wool);
  if (!warp) return null;
  x.fillStyle = warp;
  x.fillRect(0, 0, plan.w, tall);
  for (let q = 0; q < plan.draft.ends; q++) x.clearRect(plan.x0 + q * plan.end, plan.plain[q], plan.end, tall);
  return cv;
}

/** A plain linen apron over the beam, bound with a stepped edge, so the controls rest on quiet cloth. */
export function drawApron(scratch: Scratch, c: Cloth, yarns: readonly Lch[]): OffscreenCanvas {
  const { plan, table, strip, ink } = c;
  const N = plan.draft.ends;
  const deep = plan.h - plan.beam;
  const cv = scratch(plan.w, deep);
  const x = context(cv);
  const count = Math.ceil(deep / plan.row);
  const passes = Math.ceil(count / plan.rows) + 2;
  const yarn = new Uint8Array(N * passes);
  // One pass is spare at the foot, where a bead reaches a row below the edge.
  const top = Math.floor((count - 1) / plan.rows) + 1;
  for (let p = 0; p < passes; p++) {
    for (let q = 0; q < N; q++) {
      const v = top - p;
      const u = Math.abs((q % 12) - 5.5);
      yarn[p * N + q] = v < 1 ? YARN.outline : v < 2 ? YARN.main : v < 2 + (6 - u) / 1.5 ? YARN.tone : YARN.ground;
    }
  }
  const d: Draft = { ends: N, passes, yarn, band: new Uint8Array(N * passes), slit: new Uint8Array(N * passes) };
  for (let i = 0; i < count; i++) {
    paintRow(strip.data, plan.w, plan.x0, count - 1 - i + plan.rows, plan.rows, d, table, ink, () => 2, () => 0, false);
    x.putImageData(strip, 0, i * plan.row);
  }
  // The linen turns down over the beam.
  const g = x.createLinearGradient(0, 0, 0, deep);
  const [L, C, h] = yarns[YARN.tone];
  g.addColorStop(0, css(fromLch([0.97, C, h]), 0.25));
  g.addColorStop(0.25, css(fromLch([L, C, h]), 0));
  g.addColorStop(1, css(fromLch([L - 0.12, C, h]), 0.35));
  x.fillStyle = g;
  x.fillRect(0, Math.round(plan.row * plan.rows * 2), plan.w, deep);
  return cv;
}

/** The hanks of yarn in use, hanging from the fell over the cloth. */
export function drawBobbins(x: Ctx2D, c: Cloth, draft: Draft, packed: number, swing: number, fell: number, dpr: number, dark: boolean) {
  const { plan, lots } = c;
  const o = mod(Math.floor((packed - 1) / plan.rows), draft.passes) * draft.ends;
  for (const b of c.bobbins) {
    const y = draft.yarn[o + b.q];
    if (y > YARN.outline) {
      const k = (y * LOTS + 3) * 3;
      b.col = [lots[k], lots[k + 1], lots[k + 2]];
    }
    if (!b.col) continue;
    const px = plan.x0 + (b.q + 0.5) * plan.end;
    const a = clamp(swing, -0.5, 0.5) * (0.7 + 0.3 * Math.sin(b.phase)) + Math.sin(b.phase) * 0.03;
    x.save();
    x.translate(px, fell);
    x.rotate(a);
    x.scale(dpr * 1.2, dpr * 1.2);
    const L = b.len;
    x.strokeStyle = css([0, 0, 0], dark ? 0.55 : 0.3);
    x.lineWidth = 1.6;
    x.beginPath();
    x.moveTo(2, 0);
    x.lineTo(2.5, L);
    x.stroke();
    x.strokeStyle = css(shade(b.col, 0.2));
    x.lineWidth = 1.3;
    x.beginPath();
    x.moveTo(0, -1);
    x.lineTo(0, L);
    x.stroke();
    // A butterfly hank: two bundles of loops bound at the waist, its tail below.
    x.fillStyle = css([0, 0, 0], dark ? 0.5 : 0.25);
    x.beginPath();
    x.ellipse(3, L + 13, 6.4, 13, 0, 0, TAU);
    x.fill();
    for (const [yy, hh] of [
      [L + 6.5, 7.5],
      [L + 19, 8],
    ]) {
      x.fillStyle = css(shade(b.col, -0.3));
      x.beginPath();
      x.ellipse(0, yy, 6, hh, 0, 0, TAU);
      x.fill();
      for (let i = -2; i <= 2; i++) {
        x.strokeStyle = css(shade(b.col, i === -1 ? 0.35 : i < 1 ? 0.1 : -0.1));
        x.lineWidth = 1.5;
        x.beginPath();
        x.ellipse(i * 0.9, yy, Math.abs(i) * 1.8 + 0.6, hh - 0.6, 0, i < 0 ? Math.PI / 2 : -Math.PI / 2, i < 0 ? TAU * 0.75 : Math.PI / 2);
        x.stroke();
      }
    }
    x.fillStyle = css(shade(b.col, 0.3));
    for (let i = 0; i < 3; i++) x.fillRect(-3.6, L + 10.4 + i * 1.8, 7.2, 1.2);
    x.restore();
  }
}
