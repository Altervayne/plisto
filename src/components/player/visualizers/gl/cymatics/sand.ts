/*
 * The Cymatics sand on screen. Every grain is splatted into a pixel buffer in device pixels, alone on black or on
 * white, then laid on the ground as light or as ink, with a blur of itself where the sand lies thick. The buffer covers
 * the plate and the reach of its glow, not the stage: nothing is drawn under the controls or outside the hero column.
 * A wide blur holds no detail finer than itself, so it is made on a canvas a half or a quarter the size.
 *
 * Brightness follows the eased level; knocked sand is dimmed by as much as it spreads.
 */

// -- Type Imports --
import type { Plate } from "./plate";
import type { LineCtx, Room } from "../shared/lines";

// How much more ground a full knock's loose sand covers.
const LOOSE_INK = 0.2;

// The width of the plate's thinning edge, in CSS px.
const EDGE = 26;

export interface SandBuffer {
  // The buffer's place on the canvas, in device px.
  bx: number;
  by: number;
  bw: number;
  bh: number;
  img: ImageData;
  px32: Uint32Array;
  sand: OffscreenCanvas;
  sandCtx: OffscreenCanvasRenderingContext2D;
  glow: OffscreenCanvas;
  glowCtx: OffscreenCanvasRenderingContext2D;
  glowBy: number;
  sigma: number;
}

const ctx2d = (cv: OffscreenCanvas) => {
  const c = cv.getContext("2d");
  if (!c) throw new Error("2d context unavailable");
  return c;
};

/** Sizes the buffers for a plate on a canvas of `cw` x `ch` device px. */
export function fitSand(p: Plate, dpr: number, light: boolean, cw: number, ch: number, scratch: (w: number, h: number) => OffscreenCanvas): SandBuffer {
  const { room } = p;
  const sigma = (light ? 1.6 : 5) * dpr;
  const pad = Math.ceil(sigma * 3) + 2;
  const bx = Math.max(0, Math.floor(room[0] * dpr) - pad);
  const by = Math.max(0, Math.floor(room[1] * dpr) - pad);
  const bw = Math.max(2, Math.min(cw, Math.ceil(room[2] * dpr) + pad) - bx);
  const bh = Math.max(2, Math.min(ch, Math.ceil(room[3] * dpr) + pad) - by);
  const sand = scratch(bw, bh);
  const sandCtx = ctx2d(sand);
  const img = sandCtx.createImageData(bw, bh);
  let glowBy = 1;
  while (sigma / (glowBy * 2) >= 2.4) glowBy *= 2;
  const glow = scratch(Math.ceil(bw / glowBy), Math.ceil(bh / glowBy));
  const glowCtx = ctx2d(glow);
  glowCtx.imageSmoothingQuality = "high";
  return { bx, by, bw, bh, img, px32: new Uint32Array(img.data.buffer), sand, sandCtx, glow, glowCtx, glowBy, sigma };
}

/** Splats every grain into the buffer, then lays the sand and its glow over the ground already on `ctx`. */
export function drawSand(ctx: LineCtx, sb: SandBuffer, p: Plate, L: Room, dpr: number, light: boolean, level: number, loose: number) {
  const { X, Y, C, N, room } = p;
  const d = sb.img.data;
  const W = sb.bw;
  const H = sb.bh;
  sb.px32.fill(light ? 0xffffffff : 0xff000000);
  const A = ((light ? 0.62 : 0.5 + 0.4 * level) * (dpr > 1.5 ? 1 : 0.9)) / (1 + LOOSE_INK * loose);
  const lift = light ? 0 : 30;
  const gain = light ? 1 : 0.9;
  for (let n = 0; n < N; n++) {
    const x = X[n];
    const y = Y[n];
    // Thinner toward the plate's edge, so the sand has no hard border.
    const e = Math.min(1, (L.masked ? Math.min(x - room[0], room[2] - x) : EDGE) / EDGE, (room[3] - y) / EDGE, L.masked ? (y - room[1]) / EDGE : 1);
    const gx = x * dpr - 0.5 - sb.bx;
    const gy = y * dpr - 0.5 - sb.by;
    const ix = Math.floor(gx);
    const iy = Math.floor(gy);
    if (ix < 0 || iy < 0 || ix >= W - 1 || iy >= H - 1) continue;
    const fx = gx - ix;
    const fy = gy - iy;
    const o = (iy * W + ix) * 4;
    const a = A * e * (light ? 1.3 : 1.5);
    let r = C[n * 3] * gain + lift;
    let g = C[n * 3 + 1] * gain + lift;
    let b = C[n * 3 + 2] * gain + lift;
    // On paper a grain takes light away: its own colour, deepened.
    if (light) {
      r = -(255 - r * 0.8);
      g = -(255 - g * 0.8);
      b = -(255 - b * 0.8);
    }
    const w00 = (1 - fx) * (1 - fy) * a;
    const w10 = fx * (1 - fy) * a;
    const w01 = (1 - fx) * fy * a;
    const w11 = fx * fy * a;
    const o2 = o + W * 4;
    d[o] += r * w00;
    d[o + 1] += g * w00;
    d[o + 2] += b * w00;
    d[o + 4] += r * w10;
    d[o + 5] += g * w10;
    d[o + 6] += b * w10;
    d[o2] += r * w01;
    d[o2 + 1] += g * w01;
    d[o2 + 2] += b * w01;
    d[o2 + 4] += r * w11;
    d[o2 + 5] += g * w11;
    d[o2 + 6] += b * w11;
  }
  sb.sandCtx.putImageData(sb.img, 0, 0);

  ctx.setTransform(1, 0, 0, 1, 0, 0);
  ctx.globalAlpha = 1;
  ctx.filter = "none";
  ctx.globalCompositeOperation = light ? "multiply" : "lighter";
  ctx.drawImage(sb.sand, sb.bx, sb.by);
  // Where the sand lies thick it glows as light added up, or stains the paper under it. The blur is made once and,
  // on paper, laid twice.
  const gw = sb.bw / sb.glowBy;
  const gh = sb.bh / sb.glowBy;
  sb.glowCtx.clearRect(0, 0, sb.glow.width, sb.glow.height);
  sb.glowCtx.filter = `blur(${sb.sigma / sb.glowBy}px)`;
  sb.glowCtx.drawImage(sb.sand, 0, 0, gw, gh);
  ctx.globalAlpha = light ? 1 : 0.6;
  ctx.drawImage(sb.glow, 0, 0, gw, gh, sb.bx, sb.by, sb.bw, sb.bh);
  if (light) ctx.drawImage(sb.glow, 0, 0, gw, gh, sb.bx, sb.by, sb.bw, sb.bh);
  ctx.globalAlpha = 1;
  ctx.globalCompositeOperation = "source-over";
}
