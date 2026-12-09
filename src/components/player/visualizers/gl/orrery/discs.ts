/*
 * The Orrery's moving discs: the sun's warmth on them, and on each disc of aventurine its specks and engraved
 * divisions, which turn with the disc so every disc shows its own speed.
 */

// -- Local Imports --
import { TAU, clampTo, mixRgb, rgba } from "./shapes";

// -- Type Imports --
import type { OrreryLayout } from "./layout";
import type { Ctx2D, Rgb } from "./shapes";

/**
 * The sun's warmth on the discs at loudness warmth `k`, from the cover's own colour. The fill is bounded to the box
 * the gradient reaches, outside which it is clear.
 */
export function drawWarmth(ctx: Ctx2D, L: OrreryLayout, W: number, H: number, pal: Rgb, light: boolean, k: number) {
  const reach = L.radii[Math.min(4, L.n - 1)] + 60 * L.s;
  const sg = ctx.createRadialGradient(L.cx, L.cy, L.rb, L.cx, L.cy, reach);
  sg.addColorStop(0, rgba(mixRgb(pal, [255, 214, 150], 0.5), (0.06 + 0.2 * k) * (light ? 0.4 : 1)));
  sg.addColorStop(1, rgba(pal, 0));
  const x0 = Math.max(0, L.cx - reach);
  const y0 = Math.max(0, L.cy - reach);
  const x1 = Math.min(W, L.cx + reach);
  const y1 = Math.min(H, L.cy + reach);
  if (x1 <= x0 || y1 <= y0) return;
  ctx.fillStyle = sg;
  ctx.beginPath();
  ctx.rect(x0, y0, x1 - x0, y1 - y0);
  ctx.arc(L.cx, L.cy, L.rb, 0, TAU, true);
  ctx.fill();
}

/** Draws every disc's specks and divisions; `orbit(j)` is the turn of the disc at stack position j, `rim` the sheen. */
export function drawDiscs(ctx: Ctx2D, L: OrreryLayout, W: number, H: number, orbit: (j: number) => number, light: boolean, rim: number) {
  const { cx, cy, s, n, edges, specks } = L;
  for (let i = n - 1; i >= 0; i--) {
    const a = orbit(i);
    ctx.fillStyle = light ? "rgba(28, 46, 120, 0.75)" : "rgba(255, 214, 140, 0.8)";
    for (const p of specks[i]) {
      const q = p.a + a;
      const x = cx + Math.cos(q) * p.r;
      const y = cy + Math.sin(q) * p.r;
      if (x < -4 || y < -4 || x > W + 4 || y > H + 4) continue;
      ctx.globalAlpha = p.k * (0.4 + 0.6 * rim);
      ctx.fillRect(x - p.z / 2, y - p.z / 2, p.z, p.z);
    }
    ctx.globalAlpha = 1;
    // Divisions engraved just inside the disc's rim.
    const r1 = edges[i + 1] - 2.5 * s;
    const div = clampTo(Math.round((r1 * TAU) / (9 * s) / 12) * 12, 36, 180);
    ctx.strokeStyle = light ? "rgba(30, 50, 110, 0.42)" : "rgba(232, 192, 112, 0.42)";
    ctx.lineWidth = 0.8;
    ctx.beginPath();
    for (let d = 0; d < div; d++) {
      const q = a + (d / div) * TAU;
      const co = Math.cos(q);
      const si = Math.sin(q);
      const l = (d % (div / 12) === 0 ? 6.5 : 3) * s;
      const x = cx + co * r1;
      const y = cy + si * r1;
      if (x < -8 || y < -8 || x > W + 8 || y > H + 8) continue;
      ctx.moveTo(x, y);
      ctx.lineTo(cx + co * (r1 - l), cy + si * (r1 - l));
    }
    ctx.stroke();
  }
}
