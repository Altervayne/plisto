/*
 * The cloth of Woven: the weft drawn over each warp end as a bead lit from the upper left, a pick at a time, and the
 * silk float a beat lays. Beads stack in columns, so the warp shows only as ribs; where the weft passes over it stands
 * a touch fuller and lighter than where it dips.
 */

// -- Local Imports --
import { box, css, mix, shade, toHsl } from "../shared/paint";

// -- Type Imports --
import type { Cartoon } from "./cartoon";
import type { Home } from "../shared/coverPlay";
import type { MockRgb } from "../shared/mockStage";
import type { Ctx2D } from "../shared/paint";

/** The pick geometry: the warp pitch and the pick height, in CSS px. */
export interface Loom {
  hm: Home;
  P: number;
  ph: number;
}

interface YarnStyle {
  dark: string;
  over: string;
  under: string;
  litOver: string;
  litUnder: string;
}

/** The fill styles of every yarn, made once per cartoon. */
export function yarnStyles(cl: Cartoon): YarnStyle[] {
  return cl.yarn.map((col) => {
    const lit = shade(col, 0.24);
    return { dark: css(shade(col, -0.34)), over: css(col), under: css(shade(col, -0.08)), litOver: css(lit, 0.7), litUnder: css(lit, 0.4) };
  });
}

function bead(x: Ctx2D, cx: number, cy: number, w: number, h: number, s: YarnStyle, over: boolean) {
  x.fillStyle = s.dark;
  x.fillRect(cx - w * 0.5, cy - h * 0.5, w, h);
  x.fillStyle = over ? s.over : s.under;
  x.beginPath();
  x.roundRect(cx - w * 0.42, cy - h * 0.5, w * 0.8, h * (over ? 0.94 : 0.84), w * 0.4);
  x.fill();
  x.fillStyle = over ? s.litOver : s.litUnder;
  x.fillRect(cx - w * 0.32, cy - h * 0.38, w * 0.22, h * 0.6);
}

/** One warp end of pick r: a whole bead, or in lettering two half beads, top and bottom. */
export function cell(x: Ctx2D, cl: Cartoon, styles: readonly YarnStyle[], lm: Loom, r: number, q: number) {
  const o = r * cl.ends + q;
  const over = (q + r) % 2 === 0;
  const cx = lm.hm.x + (q + 0.5) * lm.P;
  const cy = pickY(lm, r);
  const top = cl.split[o * 2];
  if (top < 0) {
    bead(x, cx, cy, lm.P, lm.ph, styles[cl.pick[o]], over);
    return;
  }
  bead(x, cx, cy - lm.ph * 0.25, lm.P, lm.ph * 0.5, styles[top], over);
  bead(x, cx, cy + lm.ph * 0.25, lm.P, lm.ph * 0.5, styles[cl.split[o * 2 + 1]], !over);
}

/** The centre line of pick r, counted from the bottom of the tile. */
export const pickY = (lm: Loom, r: number) => lm.hm.y + lm.hm.h - (r + 0.5) * lm.ph;

export function clipTile(x: Ctx2D, hm: Home) {
  x.beginPath();
  x.roundRect(hm.x, hm.y, hm.w, hm.h, hm.rad);
  x.clip();
}

/** Weaves the whole of pick r onto the cloth. */
export function weaveRow(x: Ctx2D, cl: Cartoon, styles: readonly YarnStyle[], lm: Loom, r: number) {
  x.save();
  clipTile(x, lm.hm);
  for (let q = 0; q < cl.ends; q++) cell(x, cl, styles, lm, r, q);
  x.restore();
}

/**
 * The silk float a beat lays: a long satin-bright run over the brightest stretch of pick r, in the cover hue nearest
 * the yarn there, so a highlight stays the colour it was, only brighter. A dark pick gets none.
 */
export function silk(x: Ctx2D, cl: Cartoon, lm: Loom, r: number, palette: readonly MockRgb[], rnd: () => number) {
  const N = cl.ends;
  const base0 = r * N;
  const len = 6 + Math.floor(rnd() * 7);
  let best = 0;
  let at = 0;
  for (let q = 0; q + len <= N; q++) {
    let s = 0;
    for (let k = 0; k < len; k++) s += cl.lum[base0 + q + k];
    s += rnd() * len * 0.45;
    if (s > best) {
      best = s;
      at = q;
    }
  }
  let mean = 0;
  for (let k = 0; k < len; k++) mean += cl.lum[base0 + at + k] / len;
  if (mean < 0.55) return;
  const base = cl.yarn[cl.pick[base0 + at + (len >> 1)]];
  const hb = toHsl(base)[0];
  const tubes = box(palette).slice(0, 3);
  let tube = tubes[0];
  let dh = 1e9;
  for (const t of tubes) {
    const d = Math.abs(((toHsl(t)[0] - hb + 540) % 360) - 180);
    if (d < dh) {
      dh = d;
      tube = t;
    }
  }
  const col = mix(shade(base, 0.22), tube, 0.3);
  const { P, ph } = lm;
  const cy = pickY(lm, r);
  const x0 = lm.hm.x + at * P;
  x.save();
  clipTile(x, lm.hm);
  x.fillStyle = css(shade(col, -0.35), 0.45);
  x.beginPath();
  x.roundRect(x0, cy - ph * 0.3, len * P, ph * 0.8, ph * 0.4);
  x.fill();
  const g = x.createLinearGradient(0, cy - ph * 0.5, 0, cy + ph * 0.5);
  g.addColorStop(0, css(shade(col, 0.45)));
  g.addColorStop(0.45, css(col));
  g.addColorStop(1, css(shade(col, -0.2)));
  x.fillStyle = g;
  x.beginPath();
  x.roundRect(x0 + P * 0.2, cy - ph * 0.4, len * P - P * 0.4, ph * 0.62, ph * 0.31);
  x.fill();
  x.restore();
}
