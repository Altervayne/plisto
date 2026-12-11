/*
 * The shared parts of the Brutalist scenes, in Canvas 2D and CSS pixels: board-formed concrete, dust, the follower
 * that turns a beat into weight, and the geometry that keeps a scene's subject off the working rects. One light for
 * the whole family, from the upper left, so every cast shadow falls down and to the right.
 *
 * Under Calm the follower reads no band and no band group: its eased bands follow a fixed tilt scaled by the
 * loudness, so two songs of the same loudness give the same frames.
 */

// -- Type Imports --
import type { Frame } from "../kit";
import type { MockStage } from "./mockStage";
import type { VisRect } from "../../../../../visRuntime/protocol";

export type Ctx2D = OffscreenCanvasRenderingContext2D;
export type Scratch = (w: number, h: number) => OffscreenCanvas;

export const TAU = Math.PI * 2;

export const clamp = (v: number, a: number, b: number) => (v < a ? a : v > b ? b : v);

/** The share of the way an ease with time constant `tau` covers in `dt`. */
export const ease = (dt: number, tau: number) => 1 - Math.exp(-dt / tau);

export const mixRgb = (a: readonly number[], b: readonly number[], k: number) => a.map((v, i) => v + (b[i] - v) * k);

export const rgb = (c: readonly number[], a = 1) =>
  `rgba(${Math.round(clamp(c[0], 0, 255))}, ${Math.round(clamp(c[1], 0, 255))}, ${Math.round(clamp(c[2], 0, 255))}, ${a})`;

/** A seeded stream in [0, 1). */
export function rng(seed: number): () => number {
  let s = seed >>> 0;
  return () => {
    s = (s + 0x6d2b79f5) >>> 0;
    let t = Math.imul(s ^ (s >>> 15), 1 | s);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** A canvas of w x h CSS pixels at the pixel ratio, its context already scaled. */
export function offscreen(scratch: Scratch, w: number, h: number, dpr: number): [OffscreenCanvas, Ctx2D] {
  const cv = scratch(Math.max(1, Math.round(w * dpr)), Math.max(1, Math.round(h * dpr)));
  const c = cv.getContext("2d");
  if (!c) throw new Error("2d context unavailable");
  c.scale(dpr, dpr);
  return [cv, c];
}

export interface Tones {
  lit: number[];
  face: number[];
  shade: number[];
  deep: number[];
  sky: number[];
  dust: number[];
}

/** Concrete per theme. Night concrete is lit by lamps, not by the sky. */
export function tones(light: boolean): Tones {
  return light
    ? { lit: [203, 198, 188], face: [176, 172, 164], shade: [118, 120, 128], deep: [58, 62, 74], sky: [222, 226, 230], dust: [236, 230, 218] }
    : { lit: [104, 103, 102], face: [60, 61, 66], shade: [30, 31, 37], deep: [8, 9, 12], sky: [16, 18, 24], dust: [190, 176, 150] };
}

// -- Geometry against the working rects --

/** The distance from a point to a rect: 0 inside it. */
export const dRect = (x: number, y: number, r: VisRect) =>
  Math.hypot(Math.max(r[0] - x, 0, x - r[0] - r[2]), Math.max(r[1] - y, 0, y - r[1] - r[3]));

export const grow = (r: VisRect, m: number): VisRect => [r[0] - m, r[1] - m, r[2] + 2 * m, r[3] + 2 * m];

export const meets = (a: VisRect, b: VisRect) => a[0] < b[0] + b[2] && b[0] < a[0] + a[2] && a[1] < b[1] + b[3] && b[1] < a[1] + a[3];

export interface Guards {
  // Each block of words.
  text: VisRect[];
  // The control groups.
  ctrl: VisRect[];
  // The visible cover tile.
  art: VisRect;
  // The Player's queue card, or null.
  queue: VisRect | null;
  all: VisRect[];
  floor: number;
  center: boolean;
}

/** The working rects of a stage, sorted by kind. */
export function guards(s: MockStage): Guards {
  const g = s.geo;
  const ok = (r: VisRect | null | undefined): r is VisRect => !!r && r[2] > 2 && r[3] > 2;
  const text = (g.hush.length ? g.hush : [g.text]).filter(ok);
  let queue: VisRect | null = null;
  const loose: VisRect[] = [];
  for (const r of g.avoid) {
    if (!ok(r)) continue;
    if (r[3] > s.h * 0.6) queue = r;
    else loose.push(r);
  }
  const ctrl = g.controls.length ? g.controls.map((c) => c.rect).filter(ok) : loose;
  const art = ok(g.tile) ? g.tile : g.cover;
  const all = text.concat(ctrl, [art], queue ? [queue] : []);
  return { text, ctrl, art, queue, all, floor: g.floor == null ? s.h : g.floor, center: g.place !== "corner" };
}

/** A string that changes when the layout, the words or the theme change: the cue to rebuild static layers. */
export function stageKey(s: MockStage): string {
  const g = s.geo;
  const r = (q: VisRect | null) => (q ? q.map((v) => Math.round(v / 2)).join(",") : "-");
  return [
    s.w,
    s.h,
    s.light ? "L" : "D",
    s.layout,
    g.place,
    r(g.cover),
    r(g.tile),
    g.hush.map(r).join("|"),
    g.controls.map((c) => r(c.rect)).join("|"),
    g.avoid.map(r).join("|"),
  ].join(";");
}

/**
 * The best free rect inside `area`, clear of every blocked rect, on a cell grid. `score(w, h)` ranks candidates, so a
 * scene can ask for a tall slot or a wide one. Null when nothing fits.
 */
export function freeRect(area: VisRect, blocked: VisRect[], score: (w: number, h: number) => number, cell = 12): VisRect | null {
  const nx = Math.floor(area[2] / cell);
  const ny = Math.floor(area[3] / cell);
  if (nx < 1 || ny < 1) return null;
  const hgt = new Int32Array(nx);
  let best: VisRect | null = null;
  let bs = -1;
  for (let j = 0; j < ny; j++) {
    for (let i = 0; i < nx; i++) {
      const q: VisRect = [area[0] + i * cell, area[1] + j * cell, cell, cell];
      hgt[i] = blocked.some((b) => meets(q, b)) ? 0 : hgt[i] + 1;
    }
    for (let i = 0; i < nx; i++) {
      if (!hgt[i]) continue;
      let m = hgt[i];
      for (let k = i; k < nx && hgt[k]; k++) {
        m = Math.min(m, hgt[k]);
        const w = (k - i + 1) * cell;
        const h = m * cell;
        const sc = score(w, h);
        if (sc > bs) {
          bs = sc;
          best = [area[0] + i * cell, area[1] + (j - m + 1) * cell, w, h];
        }
      }
    }
  }
  return best;
}

// -- Concrete --

export interface ConcreteOpts {
  base: readonly number[];
  seed?: number;
  dir?: "h" | "v";
  board?: number;
  light?: boolean;
  // Contrast of the grain and seams.
  k?: number;
  // Tie-hole spacing, or 0 for none.
  ties?: number;
  // Rain streaks, 0..1.
  stains?: number;
}

/** Board-formed concrete in a rect: boards of uneven width and tone, grain, seams, pores, tie holes and rain streaks. */
export function concrete(c: Ctx2D, x: number, y: number, w: number, h: number, o: ConcreteOpts) {
  const r = rng(o.seed || 1);
  const dir = o.dir || "h";
  const bw = o.board || 14;
  const k = o.k == null ? 1 : o.k;
  const lt = !!o.light;
  c.save();
  c.beginPath();
  c.rect(x, y, w, h);
  c.clip();
  c.fillStyle = rgb(o.base);
  c.fillRect(x, y, w, h);
  const len = dir === "h" ? h : w;
  const span = dir === "h" ? w : h;
  for (let p = 0; p < len; ) {
    const b = bw * (0.7 + r() * 0.6);
    const tone = (r() - 0.5) * 0.11 * k;
    c.fillStyle = tone > 0 ? `rgba(255,255,255,${tone * (lt ? 1.6 : 0.7)})` : `rgba(0,0,0,${-tone * 1.5})`;
    if (dir === "h") c.fillRect(x, y + p, w, b);
    else c.fillRect(x + p, y, b, h);
    for (let g = 0; g < 3; g++) {
      const q = p + r() * b;
      const s0 = r() * span * 0.6;
      const sl = span * (0.15 + r() * 0.5);
      c.fillStyle = `rgba(0,0,0,${(0.04 + r() * 0.06) * k})`;
      if (dir === "h") c.fillRect(x + s0, y + q, sl, 0.7);
      else c.fillRect(x + q, y + s0, 0.7, sl);
    }
    // Boards are finite: a butt joint somewhere along each one.
    const e = r() * span;
    c.fillStyle = `rgba(0,0,0,${0.2 * k})`;
    if (dir === "h") c.fillRect(x + e, y + p, 1, b);
    else c.fillRect(x + p, y + e, b, 1);
    c.fillStyle = `rgba(0,0,0,${0.22 * k})`;
    if (dir === "h") c.fillRect(x, y + p, w, 1);
    else c.fillRect(x + p, y, 1, h);
    c.fillStyle = `rgba(255,255,255,${(lt ? 0.3 : 0.06) * k})`;
    if (dir === "h") c.fillRect(x, y + p + 1, w, 0.8);
    else c.fillRect(x + p + 1, y, 0.8, h);
    p += b;
  }
  const n = Math.min(5000, (w * h) / 150);
  for (let i = 0; i < n; i++) {
    c.fillStyle = r() > 0.3 ? `rgba(0,0,0,${(0.08 + r() * 0.2) * k})` : `rgba(255,255,255,${(lt ? 0.25 : 0.06) * r() * k})`;
    c.fillRect(x + r() * w, y + r() * h, 0.6 + r() * 1.5, 0.6 + r() * 1.2);
  }
  if (o.ties) {
    for (let ty = y + o.ties * 0.5; ty < y + h; ty += o.ties) {
      for (let tx = x + o.ties * 0.5; tx < x + w; tx += o.ties * 1.6) {
        c.fillStyle = "rgba(0,0,0,0.55)";
        c.beginPath();
        c.arc(tx, ty, 2.1, 0, TAU);
        c.fill();
        c.strokeStyle = `rgba(255,255,255,${lt ? 0.5 : 0.12})`;
        c.lineWidth = 0.8;
        c.beginPath();
        c.arc(tx, ty, 2.6, 0.3, 2.2);
        c.stroke();
      }
    }
  }
  const st = o.stains == null ? 0.6 : o.stains;
  for (let i = 0; i < (w / 70) * st; i++) {
    const sx = x + r() * w;
    const sw = 5 + r() * 26;
    const sh = h * (0.15 + r() * 0.75);
    const a = 0.05 + r() * 0.11;
    const g = c.createLinearGradient(0, y, 0, y + sh);
    g.addColorStop(0, `rgba(0,0,0,${a})`);
    g.addColorStop(1, "rgba(0,0,0,0)");
    c.fillStyle = g;
    c.fillRect(sx, y, sw, sh);
  }
  c.restore();
}

// -- Dust --

export interface Mote {
  x: number;
  y: number;
  vx: number;
  vy: number;
  life: number;
  age: number;
  r: number;
  drag: number;
}

export interface Dust {
  p: Mote[];
  add: (x: number, y: number, vx: number, vy: number, life: number, r: number, drag?: number) => void;
  step: (dt: number, gravity?: number) => void;
  // Lets go of every mote within `pad` of one of the rects, over a tenth of a second.
  shun: (rects: VisRect[], pad?: number) => void;
  draw: (c: Ctx2D, col: readonly number[], alpha?: number) => void;
}

/** Falling and drifting dust. Big puffs are soft sprites, one per colour; small grains are plain dots. */
export function dust(scratch: Scratch, max = 600): Dust {
  const p: Mote[] = [];
  const soft = new Map<string, OffscreenCanvas>();
  const sprite = (col: readonly number[]) => {
    const id = col.join();
    let cv = soft.get(id);
    if (!cv) {
      const [s, c] = offscreen(scratch, 64, 64, 1);
      const g = c.createRadialGradient(32, 32, 0, 32, 32, 32);
      g.addColorStop(0, rgb(col, 0.6));
      g.addColorStop(0.5, rgb(col, 0.22));
      g.addColorStop(1, rgb(col, 0));
      c.fillStyle = g;
      c.fillRect(0, 0, 64, 64);
      soft.set(id, s);
      cv = s;
    }
    return cv;
  };
  return {
    p,
    add(x, y, vx, vy, life, r, drag = 1.6) {
      if (p.length < max) p.push({ x, y, vx, vy, life, age: 0, r, drag });
    },
    step(dt, g = 300) {
      for (let i = p.length - 1; i >= 0; i--) {
        const q = p[i];
        q.age += dt;
        if (q.age > q.life) {
          p[i] = p[p.length - 1];
          p.pop();
          continue;
        }
        q.vy += g * dt;
        q.vx *= Math.exp(-dt * q.drag);
        q.vy *= Math.exp(-dt * q.drag);
        q.x += q.vx * dt;
        q.y += q.vy * dt;
      }
    },
    shun(rects, pad = 10) {
      for (const q of p) if (q.life - q.age > 0.1 && rects.some((r) => dRect(q.x, q.y, r) < pad)) q.life = q.age + 0.1;
    },
    draw(c, col, alpha = 1) {
      for (const q of p) {
        const k = q.age / q.life;
        const a = alpha * Math.min(1, k * 8) * (1 - k);
        const rad = q.r > 2.2 ? q.r * (1 + k * 1.5) : q.r;
        if (q.r > 2.2) {
          c.globalAlpha = a;
          c.drawImage(sprite(col), q.x - rad * 2, q.y - rad * 2, rad * 4, rad * 4);
          c.globalAlpha = 1;
          continue;
        }
        c.fillStyle = rgb(col, a);
        c.beginPath();
        c.arc(q.x, q.y, rad, 0, TAU);
        c.fill();
      }
    },
  };
}

// -- The beat as weight --

// The spectrum the scenes stand on with the reaction off: lows over highs, never two neighbours alike.
const TILT = Float32Array.from({ length: 24 }, (_, i) => 0.92 - 0.5 * (i / 23) + 0.07 * Math.sin(i * 2.4));
const tiltOf = (i0: number, i1: number) => {
  let a = 0;
  for (let i = i0; i < i1; i++) a += TILT[i];
  return a / (i1 - i0);
};
const THIRDS = [tiltOf(0, 5), tiltOf(5, 15), tiltOf(15, 24)];

export interface Follower {
  // The beat's weight: up at once, released over about a quarter second.
  hit: number;
  // The beat's strength on the frame it lands, else 0.
  fired: number;
  // The 24 bands, eased.
  lev: Float32Array;
  loud: number;
  bass: number;
  mid: number;
  high: number;
  surge: number;
  cut: number;
  // Beats landed so far.
  n: number;
  // The jolt, in px.
  sx: number;
  sy: number;
  // Seconds since the last beat landed.
  since: number;
  seeded: boolean;
}

export function createFollower(): Follower {
  return { hit: 0, fired: 0, lev: new Float32Array(24), loud: 0.3, bass: 0, mid: 0, high: 0, surge: 0, cut: 0, n: 0, sx: 0, sy: 0, since: 9, seeded: false };
}

/**
 * Follows the signal for one frame. With drive at 0 nothing fires and the eased bands and groups follow the
 * loudness alone. A still or the first frame lands on its eased values at once, so it carries no history.
 */
export function stepFollower(s: Follower, f: Frame, shakePx = 5) {
  const g = f.sig;
  const dt = f.dt;
  const off = !(g.drive > 0);
  const on = f.playing && !off;
  const snap = f.still || !s.seeded;
  s.seeded = true;
  const w = on ? Math.min(1.2, Math.max(g.beatWeight, g.beat * 0.45)) : 0;
  s.hit = Math.max(s.hit * Math.exp(-dt / 0.2), w);
  s.fired = on && g.beat > 0 ? clamp(g.beat, 0.3, 1.4) : 0;
  if (s.fired) {
    s.n++;
    s.since = 0;
  } else s.since += dt;
  const rest = 0.18 + 0.82 * g.loudness;
  for (let i = 0; i < 24; i++) {
    const a = off ? TILT[i] * rest : g.bands[i];
    s.lev[i] = snap ? a : s.lev[i] + (a - s.lev[i]) * ease(dt, a > s.lev[i] ? 0.05 : 0.24);
  }
  const towards = (v: number, a: number, k: number) => (snap ? a : v + (a - v) * k);
  s.loud = towards(s.loud, g.loudness, ease(dt, 0.5));
  s.bass = towards(s.bass, off ? THIRDS[0] * rest : g.bass, ease(dt, 0.09));
  s.mid = towards(s.mid, off ? THIRDS[1] * rest : g.mid, ease(dt, 0.09));
  s.high = towards(s.high, off ? THIRDS[2] * rest : g.high, ease(dt, 0.09));
  s.surge = Math.max(s.surge * Math.exp(-dt / 1.4), on ? g.surge : 0);
  s.cut = Math.max(s.cut * Math.exp(-dt / 1.4), on ? g.cut : 0);
  // The jolt starts on the landing frame, straight down, and rings out in under two swings.
  const e = s.hit * s.hit * shakePx * Math.exp(-s.since / 0.11);
  s.sy = Math.cos(s.since * 36) * e;
  s.sx = Math.sin(s.since * 29) * e * 0.5;
}

/** Fills the strip a jolt of (sx, sy) uncovers at the stage edge with the pixels beside it. Call outside any clip. */
export function mend(c: Ctx2D, W: number, sx: number, sy: number) {
  const cv = c.canvas;
  const k = cv.width / W;
  const dx = Math.ceil(Math.abs(sx) * k);
  const dy = Math.ceil(Math.abs(sy) * k);
  if (!dx && !dy) return;
  c.save();
  c.setTransform(1, 0, 0, 1, 0, 0);
  c.imageSmoothingEnabled = false;
  if (dx) c.drawImage(cv, sx > 0 ? dx : cv.width - dx - 1, 0, 1, cv.height, sx > 0 ? 0 : cv.width - dx, 0, dx, cv.height);
  if (dy) c.drawImage(cv, 0, sy > 0 ? dy : cv.height - dy - 1, cv.width, 1, 0, sy > 0 ? 0 : cv.height - dy, cv.width, dy);
  c.restore();
}

/** A flat wash in the scene's own tone behind each block of words and each control group, feathered at its edge. */
export function wash(c: Ctx2D, rects: VisRect[], col: readonly number[], alpha: number, pad = 16) {
  c.save();
  c.fillStyle = rgb(col, alpha);
  for (const r of rects) {
    // A tall block, the lyric box, takes a wide feather so it reads as haze and not as a pane.
    c.filter = r[3] > 140 ? "blur(30px)" : "blur(14px)";
    c.fillRect(r[0] - pad, r[1] - pad * 0.6, r[2] + pad * 2, r[3] + pad * 1.2);
  }
  c.restore();
}

/** The cover as a plate set into a cast recess: the recess wall's shadow above and left, a lit lip below and right. */
export function recess(c: Ctx2D, r: VisRect, rad: number, light: boolean, depth = 7) {
  const [x, y, w, h] = r;
  c.save();
  c.fillStyle = light ? "rgba(40,44,56,0.5)" : "rgba(0,0,0,0.7)";
  c.beginPath();
  c.roundRect(x - depth, y - depth, w + depth * 2, h + depth * 2, rad + depth);
  c.fill();
  c.strokeStyle = light ? "rgba(255,255,255,0.7)" : "rgba(255,255,255,0.12)";
  c.lineWidth = 1.2;
  c.beginPath();
  c.roundRect(x - depth, y - depth, w + depth * 2, h + depth * 2, rad + depth);
  c.stroke();
  c.restore();
}
