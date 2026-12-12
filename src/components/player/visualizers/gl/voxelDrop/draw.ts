/*
 * Draws the Voxel Drop slab back to front: each block as an isometric prism in its cover colour, the waiting cube's
 * shadow on its block, the stack a landed cube leaves, the waiting cube itself, then the trail of each fall and the
 * chips it threw. Brightness follows the eased level alone; a block keeps its shade whatever its height.
 */

// -- Local Imports --
import { clamp, levelLight, rgba } from "../shared/lines";
import { DEPTH } from "./plaza";

// -- Type Imports --
import type { LineCtx } from "../shared/lines";
import type { VoxelMotion } from "./motion";

function tone(col: readonly number[], k: number, light: boolean): string {
  return light
    ? `rgb(${Math.round((col[0] * 0.9 + 26) * k)},${Math.round((col[1] * 0.9 + 26) * k)},${Math.round((col[2] * 0.9 + 26) * k)})`
    : `rgb(${Math.round((col[0] * 0.86 + 22) * k)},${Math.round((col[1] * 0.86 + 22) * k)},${Math.round((col[2] * 0.86 + 26) * k)})`;
}

/** One block: a top diamond of half width r at (x, y) and two walls of height H under it. */
function prism(ctx: LineCtx, x: number, y: number, r: number, H: number, col: readonly number[], k: number, light: boolean, lit: number) {
  const q = r / 2;
  ctx.fillStyle = tone(col, k * (light ? 0.8 : 0.58), light);
  ctx.beginPath();
  ctx.moveTo(x - r, y);
  ctx.lineTo(x, y + q);
  ctx.lineTo(x, y + q + H);
  ctx.lineTo(x - r, y + H);
  ctx.fill();
  ctx.fillStyle = tone(col, k * (light ? 0.62 : 0.36), light);
  ctx.beginPath();
  ctx.moveTo(x, y + q);
  ctx.lineTo(x + r, y);
  ctx.lineTo(x + r, y + H);
  ctx.lineTo(x, y + q + H);
  ctx.fill();
  ctx.fillStyle = tone(col, k * lit, light);
  ctx.beginPath();
  ctx.moveTo(x, y - q);
  ctx.lineTo(x + r, y);
  ctx.lineTo(x, y + q);
  ctx.lineTo(x - r, y);
  ctx.fill();
}

export function drawVoxel(ctx: LineCtx, m: VoxelMotion, level: number, light: boolean, t: number) {
  const P = m.plaza;
  if (!P) return;
  const { a, ox, oy } = P;
  const u = a;
  const lv = levelLight(level, 0.62);
  const r = a * 0.9;
  for (const c of P.cells) {
    const y = c.sy - c.h * u;
    prism(ctx, c.sx, y, r, (c.h + DEPTH) * u, c.col, lv * c.shade, light, 1);
    const q = c.cube;
    if (q) {
      // The waiting cube's shadow on its own block.
      const sh = 0.42 * (1 - clamp(q.z / 11, 0, 1)) * clamp(q.age / 0.5, 0, 1);
      const rs = r * 0.8 * q.size;
      ctx.fillStyle = `rgba(0,0,0,${light ? sh * 0.6 : sh})`;
      ctx.beginPath();
      ctx.moveTo(c.sx, y - rs / 2);
      ctx.lineTo(c.sx + rs, y);
      ctx.lineTo(c.sx, y + rs / 2);
      ctx.lineTo(c.sx - rs, y);
      ctx.fill();
    }
    if (c.stack > 0.02) prism(ctx, c.sx, y - c.stack * u, r, c.stack * u, c.col, lv * 1.22, light, 1.12);
    if (q) {
      const bob = q.fall < 0 ? 0.18 * Math.sin(t * 1.3 + q.ph) : 0;
      ctx.globalAlpha = clamp(q.age / 0.5, 0, 1);
      prism(ctx, c.sx, y - (q.z + bob + q.size) * u, r * q.size, q.size * u, c.col, lv * 1.22, light, 1.12);
      ctx.globalAlpha = 1;
    }
  }
  // The fall, left hanging in the air for a moment after the cube has landed.
  ctx.globalCompositeOperation = light ? "multiply" : "lighter";
  for (const p of m.impacts) {
    const al = (p.big ? 0.55 : 0.28) * Math.exp(-p.age / 0.17);
    if (al < 0.01) continue;
    const c = p.cell;
    const y = c.sy - (c.h + c.stack) * u;
    const top = y - p.z0 * u;
    const w = r * (p.big ? 1 : 0.5);
    const g = ctx.createLinearGradient(0, top, 0, y);
    g.addColorStop(0, rgba(c.col, 0));
    g.addColorStop(1, rgba(c.col, al));
    ctx.fillStyle = g;
    ctx.fillRect(c.sx - w, top, 2 * w, y - top);
  }
  ctx.globalCompositeOperation = "source-over";
  const sz = Math.max(1.5, a * 0.16);
  for (const d of m.dust) {
    const x = ox + (d.i - d.j) * a;
    const y = oy + ((d.i + d.j) * a) / 2 - d.z * u;
    ctx.globalAlpha = clamp(1 - d.age / 0.9, 0, 1);
    ctx.fillStyle = tone(d.col, lv * 1.25, light);
    ctx.fillRect(x - sz / 2, y - sz / 2, sz, sz);
  }
  ctx.globalAlpha = 1;
}
