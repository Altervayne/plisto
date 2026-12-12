/*
 * The land the Topographic contours are traced on: a coarse grid holding the resting ground (two octaves of noise and
 * the plateau under the cover tile), the level-ground mask that keeps lines off the words, and the tint wash. The
 * grid is rebuilt when the layout moves; the summits are added on top of it every frame.
 */

// -- Local Imports --
import { clamp } from "../shared/lines";
import { sdRound, stageBox } from "../shared/rings";

// -- Type Imports --
import type { Peak } from "./motion";
import type { MockStage } from "../shared/mockStage";

// Grid cell size in CSS pixels, the height between two contour lines, and the number of bands.
export const CELL = 7;
export const STEP = 0.07;
export const BANDS = 24;
// The height the ground is held to under words.
export const BASIN = 0.4;

export interface Land {
  gw: number;
  gh: number;
  base: Float32Array;
  // 0 under words, 1 on open ground.
  flat: Float32Array;
  field: Float32Array;
  // The tint wash at grid size, drawn with putImageData on a scratch canvas.
  tint: OffscreenCanvas;
  tintCtx: OffscreenCanvasRenderingContext2D;
  tintData: ImageData;
}

/** The unit the layout is scaled by: the shorter of the stage height and the box width. */
export function landUnit(st: MockStage): number {
  return Math.min(st.h, stageBox(st).w);
}

function halton(index: number, base: number): number {
  let r = 0;
  let fr = 1 / base;
  for (let i = index; i > 0; i = Math.floor(i / base)) {
    r += fr * (i % base);
    fr /= base;
  }
  return r;
}

/** One summit per band; neighbouring bands sit far apart on the sheet. */
export function makePeaks(): Peak[] {
  return Array.from({ length: BANDS }, (_, i) => {
    const j = ((i * 7) % BANDS) + 1;
    return { u: halton(j, 2), v: halton(j, 3), ph: i * 2.4, a: 0.1, x: 0, y: 0, s: 1 };
  });
}

const hash = (x: number, y: number) => {
  const s = Math.sin(x * 127.1 + y * 311.7) * 43758.5453;
  return s - Math.floor(s);
};

function noise(x: number, y: number): number {
  const xi = Math.floor(x);
  const yi = Math.floor(y);
  const fx = x - xi;
  const fy = y - yi;
  const ux = fx * fx * (3 - 2 * fx);
  const uy = fy * fy * (3 - 2 * fy);
  const a = hash(xi, yi);
  const b = hash(xi + 1, yi);
  const d = hash(xi, yi + 1);
  const e = hash(xi + 1, yi + 1);
  return a + (b - a) * ux + (d - a) * uy + (a - b - d + e) * ux * uy;
}

/** The resting land for a stage: noise, the plateau under the tile, and level ground under every block of words. */
export function buildLand(st: MockStage, scratch: (w: number, h: number) => OffscreenCanvas): Land {
  const gw = Math.ceil(st.w / CELL) + 1;
  const gh = Math.ceil(st.h / CELL) + 1;
  const U = landUnit(st);
  const x0 = stageBox(st).x0;
  const { tile, tileRadius, hush } = st.geo;
  const base = new Float32Array(gw * gh);
  const flat = new Float32Array(gw * gh);
  for (let y = 0; y < gh; y++) {
    for (let x = 0; x < gw; x++) {
      const px = x * CELL;
      const py = y * CELL;
      const nx = ((px - x0) / U) * 2.3;
      const ny = (py / U) * 2.3;
      let h = 0.55 * noise(nx + 3.1, ny + 7.7) + 0.22 * noise(nx * 2.3 + 11, ny * 2.3 + 5);
      h += 0.62 * Math.exp(-Math.max(0, sdRound(px, py, tile, tileRadius)) / (U * 0.1));
      base[y * gw + x] = h;
      // Words lie on level ground, as a label does on a map: 0 under them, back to 1 a little way out.
      let k = 1;
      for (const r of hush) {
        const u = clamp((sdRound(px, py, r, Math.min(r[3] / 2, 64)) - 6) / 64, 0, 1);
        k = Math.min(k, u * u * (3 - 2 * u));
      }
      flat[y * gw + x] = k;
    }
  }
  const tint = scratch(gw, gh);
  const tintCtx = tint.getContext("2d");
  if (!tintCtx) throw new Error("2d context unavailable");
  return { gw, gh, base, flat, field: new Float32Array(gw * gh), tint, tintCtx, tintData: tintCtx.createImageData(gw, gh) };
}

/** The land and its summits as one height field, flattened to the basin under words. */
export function composeField(land: Land, peaks: readonly Peak[]) {
  const { gw, gh, field, flat } = land;
  field.set(land.base);
  for (const p of peaks) {
    if (p.a < 0.01) continue;
    const reach = p.s * 2.6;
    const x0 = Math.max(0, Math.floor((p.x - reach) / CELL));
    const x1 = Math.min(gw - 1, Math.ceil((p.x + reach) / CELL));
    const y0 = Math.max(0, Math.floor((p.y - reach) / CELL));
    const y1 = Math.min(gh - 1, Math.ceil((p.y + reach) / CELL));
    const is = 1 / (p.s * p.s);
    for (let y = y0; y <= y1; y++) {
      for (let x = x0; x <= x1; x++) {
        const dx = x * CELL - p.x;
        const dy = y * CELL - p.y;
        field[y * gw + x] += p.a * Math.exp(-(dx * dx + dy * dy) * is);
      }
    }
  }
  for (let i = 0; i < field.length; i++) if (flat[i] < 1) field[i] = BASIN + (field[i] - BASIN) * flat[i];
}
