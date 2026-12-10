/*
 * The Music Box's baked surfaces, drawn once per size, layout, palette and theme: the quarter-sawn wooden bed and
 * the punched steel disc with its lathe rings, track guides, lithographed label and drive holes. Only the current
 * theme's pair is built. The disc is drawn in its own frame and turned on the stage each frame.
 */

// -- Local Imports --
import { trackR } from "./layout";
import { TAU, lcg, rgb } from "./shapes";

// -- Type Imports --
import type { MusicLayout } from "./layout";
import type { Rgb } from "./shapes";

type Scratch = (w: number, h: number) => OffscreenCanvas;

/** The baked disc and the scale it was drawn at, in sprite pixels per CSS pixel. */
export interface DiscSprite {
  img: OffscreenCanvas;
  side: number;
  s: number;
}

// The bed's longest side in sprite pixels: the grain is soft enough to stretch.
const WOOD_CAP = 1600;
// The disc's side in sprite pixels at a pixel ratio of 1.
const DISC_CAP = 1800;

/** The wooden bed at a capped resolution: walnut in the dark theme, birch in the light one. */
export function makeWood(scratch: Scratch, W: number, H: number, light: boolean): OffscreenCanvas {
  const s = Math.min(1, WOOD_CAP / Math.max(W, H));
  const cw = Math.max(2, Math.ceil(W * s));
  const ch = Math.max(2, Math.ceil(H * s));
  const c = scratch(cw, ch);
  const g = c.getContext("2d");
  if (!g) return c;
  const base: Rgb = light ? [214, 180, 132] : [62, 36, 20];
  const dark: Rgb = light ? [176, 136, 88] : [28, 15, 8];
  const hi: Rgb = light ? [236, 210, 168] : [104, 64, 34];
  g.fillStyle = rgb(base);
  g.fillRect(0, 0, cw, ch);
  const r = lcg(light ? 1234 : 4321);
  // Quarter-sawn figure: long wandering lines with a few medullary flecks across them.
  for (let i = 0; i < 220; i++) {
    const y0 = r() * ch;
    const amp = 2 + r() * 10;
    const k = 0.002 + r() * 0.008;
    const off = r() * 9;
    g.strokeStyle = r() < 0.72 ? rgb(dark, 0.05 + r() * 0.22) : rgb(hi, 0.05 + r() * 0.14);
    g.lineWidth = 0.5 + r() * 2.4;
    g.beginPath();
    for (let px = 0; px <= cw; px += 18) {
      const yy = y0 + Math.sin(px * k + off) * amp + Math.sin(px * k * 3.1 + off * 2) * amp * 0.25;
      if (px === 0) g.moveTo(px, yy);
      else g.lineTo(px, yy);
    }
    g.stroke();
  }
  for (let i = 0; i < 70; i++) {
    g.fillStyle = rgb(hi, 0.06 + r() * 0.1);
    g.beginPath();
    g.ellipse(r() * cw, r() * ch, 6 + r() * 22, 1 + r() * 1.5, (r() - 0.5) * 0.1, 0, TAU);
    g.fill();
  }
  return c;
}

/** The disc art in disc coordinates, at the stage's pixel ratio and capped in size. */
export function makeDisc(scratch: Scratch, L: MusicLayout, light: boolean, pal: readonly Rgb[], dpr: number): DiscSprite {
  const R = L.R;
  const s = dpr * Math.min(1, DISC_CAP / (2 * R));
  const side = Math.ceil(2 * R * s) + 4;
  const c = scratch(side, side);
  const g = c.getContext("2d");
  if (!g) return { img: c, side, s };
  g.translate(side / 2, side / 2);
  g.scale(s, s);
  const body = light ? ["#e9ebee", "#cfd3d8", "#aeb3ba"] : ["#3a3d43", "#25272b", "#141518"];
  const rg = g.createRadialGradient(0, 0, L.r0, 0, 0, R);
  rg.addColorStop(0, body[0]);
  rg.addColorStop(0.5, body[1]);
  rg.addColorStop(1, body[2]);
  g.fillStyle = rg;
  g.beginPath();
  g.arc(0, 0, R, 0, TAU);
  g.fill();
  // Lathe rings: fine, uneven, the way a spun blank comes off the chuck.
  const r = lcg(light ? 31 : 32);
  for (let q = L.r0; q < R - 2; q += 1.6 + r() * 1.6) {
    g.strokeStyle = r() < 0.5 ? (light ? "rgba(255,255,255,0.35)" : "rgba(255,255,255,0.05)") : light ? "rgba(80,86,96,0.1)" : "rgba(0,0,0,0.25)";
    g.lineWidth = 0.6 + r() * 0.6;
    g.beginPath();
    g.arc(0, 0, q, 0, TAU);
    g.stroke();
  }
  // Track band: engraved guide circles at the first and last track.
  g.strokeStyle = light ? "rgba(60, 64, 72, 0.35)" : "rgba(210, 200, 180, 0.18)";
  g.lineWidth = 1.2;
  for (const q of [trackR(L, -0.6), trackR(L, L.N - 0.4)]) {
    g.beginPath();
    g.arc(0, 0, q, 0, TAU);
    g.stroke();
  }
  // Centre label, lithographed on the tin in the cover's colours: rays, a band of dots, a ruled border. Each ink
  // sits a hair off the others, as two-pass tin printing does.
  const lr1 = L.r0 + 4;
  const p0 = pal[0];
  const p1 = pal[1] ?? p0;
  const p2 = pal[2] ?? p1;
  const dk = (v: Rgb, k: number): Rgb => [v[0] * k, v[1] * k, v[2] * k];
  g.fillStyle = rgb(light ? p0 : dk(p0, 0.55));
  g.beginPath();
  g.arc(0, 0, lr1, 0, TAU);
  g.fill();
  g.save();
  g.translate(0.9, -0.6);
  for (let i = 0; i < 72; i++) {
    const a = (i * TAU) / 72;
    g.fillStyle = rgb(light ? p1 : dk(p1, 0.7), i % 2 ? 0.55 : 0.85);
    g.beginPath();
    g.moveTo(0, 0);
    g.arc(0, 0, lr1 - 14, a, a + TAU / 144);
    g.closePath();
    g.fill();
  }
  g.restore();
  g.fillStyle = rgb(light ? p2 : dk(p2, 0.8));
  for (let i = 0; i < 120; i++) {
    const a = (i * TAU) / 120;
    g.beginPath();
    g.arc(Math.cos(a) * (lr1 - 8), Math.sin(a) * (lr1 - 8), 1.9, 0, TAU);
    g.fill();
  }
  g.strokeStyle = light ? "rgba(40, 28, 10, 0.75)" : "rgba(240, 214, 160, 0.6)";
  g.lineWidth = 1.3;
  for (const q of [lr1 - 13, lr1 - 3]) {
    g.beginPath();
    g.arc(-0.5, 0.4, q, 0, TAU);
    g.stroke();
  }
  // Drive holes along the rim.
  const nh = Math.round((TAU * R) / 26);
  g.fillStyle = light ? "#5d4630" : "#0b0806";
  for (let i = 0; i < nh; i++) {
    g.save();
    g.rotate((i * TAU) / nh);
    g.fillRect(R - 15, -3.5, 8, 7);
    g.restore();
  }
  g.strokeStyle = light ? "rgba(255,255,255,0.8)" : "rgba(255,255,255,0.18)";
  g.lineWidth = 1.2;
  g.beginPath();
  g.arc(0, 0, R - 1, 0, TAU);
  g.stroke();
  return { img: c, side, s };
}
