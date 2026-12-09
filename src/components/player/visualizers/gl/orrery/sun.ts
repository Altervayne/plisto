/*
 * The Orrery's sun: the gilt bezel round the cover and its rays, cut straight and wavy in turn, which warm with the
 * loudness in the cover's own colour. In the corner place there is no cover in the middle, so the sun is a domed
 * medallion of the art. The cover arrives flipped for GL, so the medallion draws it under a vertical flip.
 */

// -- Local Imports --
import { TAU, circle, clampTo, distToRect, mixRgb, rgba } from "./shapes";

// -- Type Imports --
import type { OrreryLayout } from "./layout";
import type { Ctx2D, Rgb } from "./shapes";
import type { VisRect } from "../../../../../visRuntime/protocol";

/** The two ray shapes, from the bezel (x 0) to the tip (x 1), built once per scale. */
export interface Rays {
  s: number;
  straight: Path2D;
  wavy: Path2D;
  gilt: CanvasGradient;
}

export function buildRays(ctx: Ctx2D, s: number): Rays {
  const straight = new Path2D();
  straight.moveTo(0, -3.4 * s);
  straight.lineTo(1, 0);
  straight.lineTo(0, 3.4 * s);
  straight.closePath();
  const wavy = new Path2D();
  wavy.moveTo(0, -2.2 * s);
  for (let q = 0; q <= 8; q++) wavy.lineTo(q / 8, Math.sin(q * 1.6) * 2.2 * s * (1 - q / 9) - 1.2 * s * (1 - q / 8));
  for (let q = 8; q >= 0; q--) wavy.lineTo(q / 8, Math.sin(q * 1.6) * 2.2 * s * (1 - q / 9) + 1.2 * s * (1 - q / 8));
  wavy.closePath();
  const gilt = ctx.createLinearGradient(0, 0, 1, 0);
  gilt.addColorStop(0, "#fff0b8");
  gilt.addColorStop(0.5, "#d6a64a");
  gilt.addColorStop(1, "#8a5d1c");
  return { s, straight, wavy, gilt };
}

/**
 * Draws the sun at loudness warmth `k`. A ray shortens to nothing where a block of words lies (`words`, the plates'
 * rects). `cover` is the flipped art, or null for the palette colour.
 */
export function drawSun(ctx: Ctx2D, L: OrreryLayout, rays: Rays, words: VisRect[], cover: ImageBitmap | null, pal: Rgb, light: boolean, k: number) {
  const { cx, cy, s, rb, ray } = L;
  if (L.corner) {
    // No cover in the middle: the art under a domed glass, lit from the upper left.
    const r = L.medal;
    ctx.save();
    circle(ctx, cx, cy, r);
    ctx.clip();
    if (cover) {
      ctx.save();
      ctx.translate(cx, cy);
      ctx.scale(1, -1);
      ctx.drawImage(cover, -r, -r, 2 * r, 2 * r);
      ctx.restore();
    } else {
      ctx.fillStyle = rgba(pal);
      ctx.fillRect(cx - r, cy - r, 2 * r, 2 * r);
    }
    const eg = ctx.createRadialGradient(cx, cy, r * 0.62, cx, cy, r);
    eg.addColorStop(0, "rgba(0, 0, 10, 0)");
    eg.addColorStop(1, "rgba(0, 0, 10, 0.5)");
    ctx.fillStyle = eg;
    ctx.fillRect(cx - r, cy - r, 2 * r, 2 * r);
    const hg = ctx.createRadialGradient(cx - r * 0.42, cy - r * 0.5, 0, cx - r * 0.42, cy - r * 0.5, r * 0.75);
    hg.addColorStop(0, "rgba(255, 255, 255, 0.42)");
    hg.addColorStop(0.5, "rgba(255, 255, 255, 0.08)");
    hg.addColorStop(1, "rgba(255, 255, 255, 0)");
    ctx.fillStyle = hg;
    ctx.fillRect(cx - r, cy - r, 2 * r, 2 * r);
    ctx.restore();
  }
  const N = L.corner ? 48 : 72;
  ctx.save();
  ctx.fillStyle = rays.gilt;
  for (let i = 0; i < N; i++) {
    const a = (i / N) * TAU;
    const wavy = i % 2;
    const co = Math.cos(a);
    const si = Math.sin(a);
    let cut = 1;
    for (const r of words) cut = Math.min(cut, distToRect(cx + co * (rb + ray * 0.6), cy + si * (rb + ray * 0.6), r) / (14 * s));
    const l = (wavy ? 0.72 : 1) * ray * clampTo(cut, 0, 1) * (1 + 0.1 * k);
    if (l < 2) continue;
    ctx.save();
    ctx.translate(cx, cy);
    ctx.rotate(a);
    ctx.translate(rb, 0);
    ctx.scale(l, 1);
    ctx.fill(wavy ? rays.wavy : rays.straight);
    ctx.restore();
  }
  ctx.restore();
  ctx.lineWidth = 6.5 * s;
  ctx.strokeStyle = `rgba(0, 0, 0, ${light ? 0.2 : 0.5})`;
  circle(ctx, cx + 1.5 * s, cy + 2.5 * s, rb);
  ctx.stroke();
  const bg = ctx.createLinearGradient(cx - rb, cy - rb, cx + rb, cy + rb);
  bg.addColorStop(0, "#ffe9a8");
  bg.addColorStop(0.35, "#cf9f44");
  bg.addColorStop(0.7, "#8f6320");
  bg.addColorStop(1, "#d7ab52");
  ctx.lineWidth = 6 * s;
  ctx.strokeStyle = bg;
  circle(ctx, cx, cy, rb);
  ctx.stroke();
  ctx.lineWidth = 0.8;
  ctx.strokeStyle = "rgba(40, 24, 4, 0.8)";
  circle(ctx, cx, cy, rb + 3 * s);
  ctx.stroke();
  circle(ctx, cx, cy, rb - 3 * s);
  ctx.stroke();
  ctx.lineWidth = 1;
  ctx.strokeStyle = "rgba(255, 246, 210, 0.8)";
  ctx.beginPath();
  ctx.arc(cx, cy, rb + 1 * s, Math.PI * 0.95, Math.PI * 1.6);
  ctx.stroke();
  // The rays warm with the loudness, in the cover's own colour.
  const warm = mixRgb(pal, [255, 196, 110], 0.6);
  const wg = ctx.createRadialGradient(cx, cy, rb - 4 * s, cx, cy, rb + ray * 1.3);
  wg.addColorStop(0, rgba(warm, 0));
  wg.addColorStop(0.3, rgba(warm, 0.3 * k * (light ? 0.5 : 1)));
  wg.addColorStop(1, rgba(pal, 0));
  ctx.globalCompositeOperation = light ? "source-over" : "lighter";
  ctx.fillStyle = wg;
  ctx.beginPath();
  ctx.arc(cx, cy, rb + ray * 1.3, 0, TAU);
  ctx.arc(cx, cy, rb - 4 * s, 0, TAU, true);
  ctx.fill();
  ctx.globalCompositeOperation = "source-over";
}
