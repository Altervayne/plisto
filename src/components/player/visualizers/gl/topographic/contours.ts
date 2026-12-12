/*
 * Draws the Topographic sheet: the tint wash that deepens with height, the contour lines traced with marching squares
 * on the coarse grid, and a small cross on every summit that stands. Line colour runs along the inks with height;
 * brightness is the level's alone, so the heave only moves lines.
 */

// -- Local Imports --
import { CELL, STEP } from "./land";
import { clamp, levelLight, ramp, rgba } from "../shared/lines";

// -- Type Imports --
import type { Land } from "./land";
import type { Peak } from "./motion";
import type { LineCtx } from "../shared/lines";
import type { MockRgb } from "../shared/mockStage";

// The height at which the ramp reaches its last ink.
const TOP = 1.9;

/** The brightness of every line and the wash, from the eased level. */
export const topoLight = (level: number) => levelLight(level, 0.32);

/** A colour for a height: the inks run mid, first, last as the ground rises. */
export const heightInk = (ink: readonly MockRgb[]) => (h: number) => ramp([ink[1], ink[0], ink[2]], h / TOP);

/**
 * Traces every contour of `land.field * gain` into one bucket of segments per level, as x0, y0, x1, y1 runs. The heave
 * `shift` slides each level's height down by that much, so the lines move and the count stays.
 */
export function traceContours(land: Land, gain: number, shift: number, buckets: number[][]) {
  const { gw, gh, field } = land;
  for (const b of buckets) if (b) b.length = 0;
  const cross = [0, 0, 0, 0, 0, 0, 0, 0];
  for (let y = 0; y < gh - 1; y++) {
    for (let x = 0; x < gw - 1; x++) {
      const i = y * gw + x;
      const a = field[i] * gain;
      const b = field[i + 1] * gain;
      const e = field[i + gw + 1] * gain;
      const d = field[i + gw] * gain;
      const lo = Math.min(a, b, e, d);
      const hi = Math.max(a, b, e, d);
      for (let l = Math.max(1, Math.ceil((lo + shift) / STEP)); l * STEP - shift < hi; l++) {
        const v = l * STEP - shift;
        const px = x * CELL;
        const py = y * CELL;
        let n = 0;
        if (a < v !== b < v) {
          cross[n++] = px + (CELL * (v - a)) / (b - a);
          cross[n++] = py;
        }
        if (b < v !== e < v) {
          cross[n++] = px + CELL;
          cross[n++] = py + (CELL * (v - b)) / (e - b);
        }
        if (d < v !== e < v) {
          cross[n++] = px + (CELL * (v - d)) / (e - d);
          cross[n++] = py + CELL;
        }
        if (a < v !== d < v) {
          cross[n++] = px;
          cross[n++] = py + (CELL * (v - a)) / (d - a);
        }
        const bk = buckets[l] || (buckets[l] = []);
        for (let q = 0; q + 3 < n; q += 4) bk.push(cross[q], cross[q + 1], cross[q + 2], cross[q + 3]);
      }
    }
  }
}

/** Paints the wash: a colour that deepens with the resting height, drawn from the grid scaled up to the stage. */
export function drawTint(c: LineCtx, land: Land, gain: number, colAt: (h: number) => MockRgb, bright: number, light: boolean) {
  const { gw, gh, field, tintData, tintCtx, tint } = land;
  const d = tintData.data;
  const wash = light ? 0.2 : 0.26;
  // The colour changes slowly with height, so it is looked up from a short table.
  const lut = Array.from({ length: 65 }, (_, i) => colAt((i / 64) * TOP));
  for (let i = 0; i < field.length; i++) {
    const h = field[i] * gain;
    const col = lut[Math.round(clamp(h / TOP, 0, 1) * 64)];
    d[i * 4] = col[0];
    d[i * 4 + 1] = col[1];
    d[i * 4 + 2] = col[2];
    d[i * 4 + 3] = 255 * clamp((h - 0.25) * wash * bright, 0, 0.3);
  }
  tintCtx.putImageData(tintData, 0, 0);
  c.imageSmoothingEnabled = true;
  c.imageSmoothingQuality = "high";
  c.drawImage(tint, -CELL / 2, -CELL / 2, gw * CELL, gh * CELL);
}

/** Strokes the buckets, every fifth level heavier, as on a map. */
export function drawContours(c: LineCtx, buckets: readonly number[][], colAt: (h: number) => MockRgb, bright: number) {
  c.lineCap = "round";
  for (let l = 1; l < buckets.length; l++) {
    const bk = buckets[l];
    if (!bk || !bk.length) continue;
    const index = l % 5 === 0;
    c.beginPath();
    for (let q = 0; q < bk.length; q += 4) {
      c.moveTo(bk[q], bk[q + 1]);
      c.lineTo(bk[q + 2], bk[q + 3]);
    }
    c.lineWidth = index ? 1.9 : 1;
    c.strokeStyle = rgba(colAt(l * STEP), bright * (index ? 1 : 0.74));
    c.stroke();
  }
}

/** A small cross on every summit that stands, none under words. */
export function drawSummits(c: LineCtx, land: Land, peaks: readonly Peak[], colAt: (h: number) => MockRgb, bright: number) {
  c.lineWidth = 1.1;
  for (const p of peaks) {
    if (p.a < 0.3) continue;
    const s = 3 + 3 * p.a;
    const on = land.flat[clamp(Math.round(p.y / CELL), 0, land.gh - 1) * land.gw + clamp(Math.round(p.x / CELL), 0, land.gw - 1)];
    if (on < 0.5) continue;
    c.strokeStyle = rgba(colAt(1.6), bright * clamp((p.a - 0.3) * 4, 0, 1));
    c.beginPath();
    c.moveTo(p.x - s, p.y);
    c.lineTo(p.x + s, p.y);
    c.moveTo(p.x, p.y - s);
    c.lineTo(p.x, p.y + s);
    c.stroke();
  }
}
