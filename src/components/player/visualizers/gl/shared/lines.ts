/*
 * The shared parts of the line-drawn Classic scenes, in Canvas 2D and CSS pixels: the room a scene has, read from
 * the mock stage; the three cover colours as inks for the theme; a stroke that glows on the dark ground and prints as
 * wet ink on the light one; and the veil that takes a scene off behind the words and the controls and feathers it
 * out at the edge of the Player's hero column.
 *
 * The family rule: brightness follows the eased level alone (`levelLight`), and the beat and the motion channel
 * only move lines. The veil is drawn last, from a scratch canvas built once per `lineKey`.
 */

// -- Type Imports --
import type { MockRgb, MockStage } from "./mockStage";
import type { VisRect } from "../../../../../visRuntime/protocol";

export type LineCtx = OffscreenCanvasRenderingContext2D;

export const TAU = Math.PI * 2;

export const clamp = (v: number, a: number, b: number) => (v < a ? a : v > b ? b : v);

/** The share of the way an ease with time constant `tau` covers in `dt`. */
export const ease = (dt: number, tau: number) => 1 - Math.exp(-dt / tau);

export const mix = (a: readonly number[], b: readonly number[], k: number): MockRgb => [
  a[0] + (b[0] - a[0]) * k,
  a[1] + (b[1] - a[1]) * k,
  a[2] + (b[2] - a[2]) * k,
];

export const rgba = (c: readonly number[], a = 1) => `rgba(${Math.round(c[0])},${Math.round(c[1])},${Math.round(c[2])},${a})`;

export const grow = (r: VisRect, mx: number, my = mx): VisRect => [r[0] - mx, r[1] - my, r[2] + 2 * mx, r[3] + 2 * my];

/** The brightness of a scene's light from the eased level: `floor` at silence, 1 at full level. */
export const levelLight = (level: number, floor = 0.55) => floor + (1 - floor) * level;

/** The three cover colours as inks for the theme: lifted to glow on the dark ground, deepened to print on the light one. */
export function inks(palette: readonly MockRgb[], light: boolean): MockRgb[] {
  return palette.map((c) => {
    const l = c[0] * 0.3 + c[1] * 0.59 + c[2] * 0.11;
    let s = c.map((v) => l + (v - l) * 1.35);
    if (light) {
      const k = l > 105 ? 105 / l : 1;
      s = s.map((v) => v * k);
    } else {
      const lift = l < 150 ? (150 - l) * 0.8 : 0;
      s = s.map((v) => v + lift);
    }
    return [clamp(s[0], 0, 255), clamp(s[1], 0, 255), clamp(s[2], 0, 255)];
  });
}

/** A colour along the three inks, u in 0..1. */
export function ramp(cols: readonly MockRgb[], u: number): MockRgb {
  const v = clamp(u, 0, 1) * 2;
  return v < 1 ? mix(cols[0], cols[1], v) : mix(cols[1], cols[2], v - 1);
}

/** A band level at a fractional index. */
export function band(bands: ArrayLike<number>, x: number): number {
  const i = clamp(x, 0, bands.length - 1);
  const a = Math.floor(i);
  const b = Math.min(bands.length - 1, a + 1);
  return bands[a] + (bands[b] - bands[a]) * (i - a);
}

/** What a line scene lays itself out from: the size, the theme, the ground and every working rect. Not the palette. */
export function lineKey(st: MockStage): string {
  const g = st.geo;
  const r = (a: VisRect | null) => (a ? a.map(Math.round).join(",") : "-");
  return [
    st.w,
    st.h,
    st.dpr,
    st.light,
    g.place,
    r(g.cover),
    r(g.tile),
    g.floor == null ? "-" : Math.round(g.floor),
    r(g.mask),
    g.hush.map(r).join(";"),
    g.controls.map((c) => r(c.rect)).join(";"),
    st.ground.map(Math.round).join(","),
  ].join("|");
}

export interface Room {
  // The cover is the centrepiece; false in the corner place, where `cover` is the invisible anchor.
  center: boolean;
  cover: { x: number; y: number; w: number; h: number; cx: number; cy: number };
  // The box a scene may fill: the hero column down to the seek bar, or the whole stage in ambient.
  b: { x0: number; x1: number; y0: number; y1: number };
  // Every block of words.
  hush: VisRect[];
  // The rects a scene steers its shape around: the words tucked above and below a centered cover are narrow enough
  // to pass behind, so they are not among them; the visible tile is, in the corner place.
  hard: VisRect[];
  ctl: VisRect[];
  tile: VisRect;
  W: number;
  H: number;
  // The Player's hero column, which the veil feathers the scene out at.
  masked: boolean;
}

export function room(st: MockStage): Room {
  const g = st.geo;
  const [x, y, w, h] = g.cover;
  const center = g.place !== "corner";
  const m = g.mask;
  const floor = g.floor != null ? g.floor : st.h;
  const b = { x0: m && m[0] > 60 ? m[0] : 0, x1: m ? Math.min(st.w, m[0] + m[2]) : st.w, y0: 0, y1: Math.min(st.h, floor) - 14 };
  const hush = g.hush.filter((r) => r[2] > 2 && r[3] > 2);
  const ctl = g.controls.map((c) => c.rect);
  const tucked = (r: VisRect) => center && r[0] >= x - 4 && r[0] + r[2] <= x + w + 4;
  const hard = hush.filter((r) => !tucked(r));
  if (!center) hard.push(g.tile);
  return { center, cover: { x, y, w, h, cx: x + w / 2, cy: y + h / 2 }, b, hush, hard, ctl, tile: g.tile, W: st.w, H: st.h, masked: !!m };
}

/** The largest box centred on (cx, cy) that stays in the room and off the hard rects, as half extents. */
export function fitBox(L: Room, cx: number, cy: number): { ax: number; ay: number; s: number } {
  const B = L.b;
  let best = { ax: 40, ay: 40, s: 0 };
  const ayMax = Math.min(cy - B.y0 - 30, B.y1 - cy - 8);
  for (let ay = 60; ay <= ayMax; ay += 8) {
    let ax = Math.min(cx - B.x0 - 12, B.x1 - cx - 12);
    for (const r of L.hard) {
      if (r[1] < cy + ay + 14 && r[1] + r[3] > cy - ay - 14) {
        if (r[0] > cx) ax = Math.min(ax, r[0] - cx - 20);
        else if (r[0] + r[2] < cx) ax = Math.min(ax, cx - r[0] - r[2] - 20);
        else ax = 0;
      }
    }
    const bx = Math.min(ax, ay * 2.1);
    const by = Math.min(ay, ax * 1.15);
    const s = bx * by;
    if (s > best.s) best = { ax: bx, ay: by, s };
  }
  return best;
}

/** The largest circle in the room that stays off the hard rects, leaning toward (px, py). */
export function fitCircle(L: Room, px: number, py: number, lean = 0.3): { x: number; y: number; R: number; s: number } {
  const B = L.b;
  let best = { x: px, y: py, R: 40, s: -1e9 };
  for (let y = B.y0 + 48; y <= B.y1 - 48; y += 8) {
    for (let x = B.x0 + 48; x <= B.x1 - 48; x += 8) {
      let R = Math.min(x - B.x0, B.x1 - x, y - B.y0, B.y1 - y) - 16;
      for (const q of L.hard) {
        R = Math.min(R, Math.hypot(Math.max(q[0] - x, 0, x - q[0] - q[2]), Math.max(q[1] - y, 0, y - q[1] - q[3])) - 14);
      }
      const s = R - lean * Math.hypot(x - px, y - py);
      if (s > best.s) best = { x, y, R, s };
    }
  }
  return best;
}

export interface VeilOpts {
  // How far the veil reaches past a block of words, across and down.
  grow?: [number, number];
  blur?: number;
  // False leaves the words and controls bare and keeps only the feather at the hero column.
  words?: boolean;
}

/**
 * The veil, drawn last over a scene at the stage size: ground-coloured and soft-edged over every block of words and
 * every control, and a feather out to the ground at the edge of the hero column, where the queue starts.
 */
export function veil(st: MockStage, L: Room, scratch: (w: number, h: number) => OffscreenCanvas, o: VeilOpts = {}): OffscreenCanvas {
  const [mx, my] = o.grow ?? [16, 14];
  const words = o.words ?? true;
  const cv = scratch(Math.max(2, Math.round(st.w * st.dpr)), Math.max(2, Math.round(st.h * st.dpr)));
  const c = cv.getContext("2d");
  if (!c) throw new Error("2d context unavailable");
  const gr = st.ground;
  c.setTransform(st.dpr, 0, 0, st.dpr, 0, 0);
  c.fillStyle = rgba(gr, 0.94);
  // At nearly full strength by the edge of the words, so a line crossing a small label does not show in it.
  c.filter = `blur(${o.blur ?? 9}px)`;
  for (const r of words ? L.hush : []) {
    const q = grow(r, mx, my);
    c.beginPath();
    c.roundRect(q[0], q[1], q[2], q[3], 14);
    c.fill();
  }
  for (const r of words ? L.ctl : []) {
    const q = grow(r, 10, 8);
    c.beginPath();
    c.roundRect(q[0], q[1], q[2], q[3], 12);
    c.fill();
  }
  c.filter = "none";
  if (L.masked) {
    const g = c.createLinearGradient(L.b.x1 - 46, 0, L.b.x1 + 22, 0);
    g.addColorStop(0, rgba(gr, 0));
    g.addColorStop(1, rgba(gr, 1));
    c.fillStyle = g;
    c.fillRect(L.b.x1 - 46, 0, st.w - L.b.x1 + 46, st.h);
  }
  return cv;
}

// The soft strokes under a line, as width and alpha factors of the line itself.
const HALO_LIGHT = [[11, 0.03], [7.5, 0.04], [5, 0.06], [3.2, 0.1], [2, 0.2]] as const;
const HALO_DARK = [[13, 0.022], [9, 0.03], [6, 0.05], [3.8, 0.09], [2.2, 0.2]] as const;

/**
 * Strokes a path as a line of light on the dark ground, or as wet ink on the light one. `halo` scales the soft light
 * round the line against the line itself.
 */
export function glow(c: LineCtx, path: Path2D, style: string | CanvasGradient, w: number, a: number, light: boolean, halo = 1) {
  c.lineJoin = "round";
  c.lineCap = "round";
  c.strokeStyle = style;
  c.globalCompositeOperation = light ? "multiply" : "lighter";
  for (const [k, q] of light ? HALO_LIGHT : HALO_DARK) {
    c.globalAlpha = Math.min(1, a * q * halo);
    c.lineWidth = w * k;
    c.stroke(path);
  }
  if (light) c.globalCompositeOperation = "source-over";
  c.globalAlpha = Math.min(1, a);
  c.lineWidth = w;
  c.stroke(path);
  c.globalAlpha = 1;
  c.globalCompositeOperation = "source-over";
}

/** A point of light, or a dot of ink. */
export function bead(c: LineCtx, x: number, y: number, r: number, col: readonly number[], a: number, light: boolean) {
  c.globalCompositeOperation = light ? "multiply" : "lighter";
  const g = c.createRadialGradient(x, y, 0, x, y, r * 3.2);
  g.addColorStop(0, rgba(col, 0.55 * a));
  g.addColorStop(0.35, rgba(col, 0.16 * a));
  g.addColorStop(1, rgba(col, 0));
  c.fillStyle = g;
  c.beginPath();
  c.arc(x, y, r * 3.2, 0, TAU);
  c.fill();
  c.globalCompositeOperation = "source-over";
  c.fillStyle = light ? rgba(col, a) : rgba(mix(col, [255, 255, 255], 0.55), a);
  c.beginPath();
  c.arc(x, y, r, 0, TAU);
  c.fill();
}

/** Clears the canvas to the stage ground, in CSS pixels. */
export function begin(c: LineCtx, st: MockStage) {
  c.setTransform(st.dpr, 0, 0, st.dpr, 0, 0);
  c.globalAlpha = 1;
  c.globalCompositeOperation = "source-over";
  c.fillStyle = rgba(st.ground);
  c.fillRect(0, 0, st.w, st.h);
}
