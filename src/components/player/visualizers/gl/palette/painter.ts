/*
 * The painter of Palette: a paint layer holding the knife's marks (pulls and stirs) and a layer above it holding the
 * nuts. A pull drags some of one nut's colour toward the mixing; a stir works two colours into a pool, and stirring a
 * pool again blends it further. Marks are laid once and never redrawn.
 */

// -- Local Imports --
import { NUT_COUNT, layoutPalette, squeezeNuts } from "./layout";
import { nutLevel } from "./shine";
import { clamp, css, ease, gap, hash, mix, noise, rng, seedOf, shade, surface, TAU } from "../shared/paint";

// -- Type Imports --
import type { Frame } from "../kit";
import type { VisualSignal } from "../../../../../state/player/visualSignal";
import type { MockStage } from "../shared/mockStage";
import type { Ctx2D, PaintRect, Rgb, Scratch } from "../shared/paint";
import type { Spot } from "./layout";

/** A nut: its spot and its radius. */
export interface Nut extends Spot {
  R: number;
}

/** A fresh stir whose ridge still shines. */
export interface Wet {
  a: [number, number];
  b: [number, number];
  age: number;
}

/** The blade lifting off the end of the slab it has just laid. */
export interface Knife {
  x: number;
  y: number;
  ang: number;
  age: number;
}

// The most fresh stirs kept shining; the oldest dries first.
export const WET_MAX = 40;
// The scene's own seed.
const SEED = 53;

/** What a palette reads of the signal. */
export type TendSignal = Pick<VisualSignal, "drive" | "bands" | "loudness" | "beat" | "beatWeight">;

export interface PalettePainter {
  paint: OffscreenCanvas | null;
  top: OffscreenCanvas | null;
  nuts: Nut[];
  spots: Spot[];
  wet: Wet[];
  knife: Knife | null;
  // How loud each nut reads, eased: its glisten, and how loud it is likely to be picked for a stir.
  lvl: Float32Array;
  // Each nut's slow mean, and the seconds before it may be pulled again.
  mean: Float32Array;
  cool: Float32Array;
  // Starts a new part-made picture: fresh layers, reseeded, a resting palette laid.
  restart: (st: MockStage, f: Pick<Frame, "trackSeq">, rects: readonly PaintRect[]) => void;
  // Stirs two colours in the next pool; `w` is the weight of the beat.
  mixAt: (rects: readonly PaintRect[], w: number) => void;
  // Drags one nut's colour toward the mixing.
  pull: (rects: readonly PaintRect[], i: number, level: number) => void;
  // Follows the signal for one frame: each nut's level eases to what it reads, and a rise pulls its colour. Under
  // Calm the bands are not read, and the slow drags go round the nuts in turn instead.
  tend: (rects: readonly PaintRect[], f: Pick<Frame, "dt" | "playing">, s: TendSignal) => void;
}

export function createPalettePainter(scratch: Scratch): PalettePainter {
  let px: Ctx2D | null = null;
  let tx: Ctx2D | null = null;
  let r = rng(SEED);
  let cols: Rgb[] = [];
  let focus: [number, number] = [0, 0];
  let inward = false;
  let W = 1;
  let H = 1;
  let turn = 0;
  let idle = 0;
  let round = 0;

  const clear = (rects: readonly PaintRect[], x: number, y: number, pad = 12) => gap(rects, x, y, ["text", "control", "tile"]) > pad;

  const P: PalettePainter = {
    paint: null,
    top: null,
    nuts: [],
    spots: [],
    wet: [],
    knife: null,
    lvl: new Float32Array(NUT_COUNT),
    mean: new Float32Array(NUT_COUNT),
    cool: new Float32Array(NUT_COUNT),
    restart(st, f, rects) {
      W = st.w;
      H = st.h;
      const [cv, c] = surface(scratch, W, H, st.dpr, P.paint);
      const [tv, t] = surface(scratch, W, H, st.dpr, P.top);
      P.paint = cv;
      P.top = tv;
      px = c;
      tx = t;
      r = rng(seedOf(f.trackSeq, SEED));
      cols = squeezeNuts(st.palette);
      const lay = layoutPalette(st, rects);
      focus = lay.focus;
      inward = lay.inward;
      P.nuts = lay.nuts.map((s) => ({ ...s, R: 0 }));
      P.spots = lay.spots;
      turn = 0;
      P.wet = [];
      P.knife = null;
      P.mean.fill(0.3);
      P.cool.fill(0);
      idle = 0;
      round = 0;
      // A resting palette: a few slabs already mixed and some pulls, then the nuts laid on top.
      for (let i = 0; i < NUT_COUNT; i++) P.lvl[i] = hash(i, 21);
      for (let k = 0; k < Math.min(6, P.spots.length * 2); k++) {
        for (let i = 0; i < NUT_COUNT; i++) P.lvl[i] = hash(i, k + 30);
        P.mixAt(rects, 0.45 + 0.3 * hash(k, 4));
      }
      for (let i = 0; i < P.nuts.length; i++) {
        layNut(P.nuts[i], i);
        if (i % 2 === 0) P.pull(rects, i, 0.5);
      }
      P.wet = [];
      P.knife = null;
    },
    mixAt(rects, w) {
      const n = P.spots.length;
      if (!n) return;
      // Three spots on, or five when three would only ever visit some of them, so each beat finds a different pool.
      const p = P.spots[(turn * (n % 3 ? 3 : 5)) % n];
      turn++;
      // The two colours on the knife: loud nuts are likelier, but not the same pair every time.
      const want = (i: number, k: number) => P.lvl[i] + 0.55 * hash(i, turn * 3 + k);
      let a = 0;
      let b = -1;
      for (let i = 1; i < NUT_COUNT; i++) if (want(i, 0) > want(a, 0)) a = i;
      for (let i = 0; i < NUT_COUNT; i++) if (i !== a && (b < 0 || want(i, 1) > want(b, 1))) b = i;
      const R = (inward ? 34 : 26) + 30 * w;
      const x = p.x + (r() - 0.5) * 26;
      const y = p.y + (r() - 0.5) * 26;
      stir(rects, x, y, R, cols[a], cols[b]);
      P.knife = { x: x + R * 0.4, y: y - R * 0.2, ang: -0.5 + r(), age: 0 };
    },
    pull(rects, i, level) {
      const c = px;
      const p = P.nuts[i];
      if (!c || !p) return;
      const ang = Math.atan2(focus[1] - p.y, focus[0] - p.x) + (inward ? 0 : Math.PI) + (hash(i, 40) - 0.5) * 0.8 + (r() - 0.5) * 0.35;
      const L = 26 + 60 * level * (0.5 + r());
      const bend = (r() - 0.5) * 0.9;
      const col = shade(cols[i], (r() - 0.5) * 0.14);
      let x = p.x + Math.cos(ang) * p.R * 0.6;
      let y = p.y + Math.sin(ang) * p.R * 0.6;
      c.lineCap = "round";
      for (let k = 0; k < 6; k++) {
        const a = ang + bend * (k / 6);
        const nx = x + (Math.cos(a) * L) / 6;
        const ny = y + (Math.sin(a) * L) / 6;
        const wide = (13 + 6 * level) * (1 - k / 7.5);
        if (!clear(rects, nx, ny, wide)) break;
        c.strokeStyle = "rgba(0, 0, 0, 0.16)";
        c.lineWidth = wide;
        c.beginPath();
        c.moveTo(x + 1.3, y + 2);
        c.lineTo(nx + 1.3, ny + 2);
        c.stroke();
        c.strokeStyle = css(col);
        c.beginPath();
        c.moveTo(x, y);
        c.lineTo(nx, ny);
        c.stroke();
        c.strokeStyle = "rgba(255, 255, 255, 0.3)";
        c.lineWidth = 1.1;
        c.beginPath();
        c.moveTo(x - wide * 0.25, y - wide * 0.3);
        c.lineTo(nx - wide * 0.25, ny - wide * 0.3);
        c.stroke();
        x = nx;
        y = ny;
      }
    },
    tend(rects, f, s) {
      const live = s.drive > 0;
      for (let i = 0; i < NUT_COUNT; i++) {
        const v = nutLevel(live, s.bands, s.loudness, i);
        P.lvl[i] += (v - P.lvl[i]) * ease(f.dt, 0.08);
        if (f.playing && live && v - P.mean[i] > 0.14 && P.cool[i] <= 0) {
          P.pull(rects, i, clamp(v));
          P.cool[i] = 1.1;
        }
        P.mean[i] += (v - P.mean[i]) * ease(f.dt, 1.2);
        P.cool[i] -= f.dt;
      }
      if (!f.playing) return;
      if (live && s.beat > 0) P.mixAt(rects, clamp(s.beatWeight + s.beat * 0.25, 0.15, 1.2));
      if (!live) {
        idle += f.dt;
        if (idle > 1.6) {
          idle = 0;
          P.pull(rects, (round++ * 5) % NUT_COUNT, 0.5);
        }
      }
    },
  };

  /** A nut of paint as it leaves the tube: a coil wound inward on a flat foot, lit from the upper left. */
  function layNut(p: Nut, i: number) {
    const c = tx;
    if (!c) return;
    const R = 21 + hash(i, 5) * 6;
    const col = cols[i];
    const seed = hash(i, 9) * 6;
    c.fillStyle = "rgba(0, 0, 0, 0.26)";
    c.beginPath();
    c.ellipse(p.x + 3, p.y + 4.5, R * 1.06, R * 1.0, 0, 0, TAU);
    c.fill();
    c.fillStyle = css(shade(col, -0.16));
    c.beginPath();
    for (let k = 0; k <= 30; k++) {
      const a = (k / 30) * TAU;
      const q = R * (0.94 + 0.16 * noise((k % 30) * 0.5, i * 3));
      if (k) c.lineTo(p.x + Math.cos(a) * q, p.y + Math.sin(a) * q);
      else c.moveTo(p.x + Math.cos(a) * q, p.y + Math.sin(a) * q);
    }
    c.fill();
    const coil = (ox: number, oy: number, lw: number, style: string) => {
      c.strokeStyle = style;
      c.lineWidth = lw;
      c.lineCap = "round";
      c.lineJoin = "round";
      c.beginPath();
      for (let k = 0; k <= 70; k++) {
        const t = k / 70;
        const a = seed + t * TAU * 2.2;
        const q = R * 0.72 * (1 - t * 0.86);
        if (k) c.lineTo(p.x + Math.cos(a) * q + ox, p.y + Math.sin(a) * q + oy);
        else c.moveTo(p.x + Math.cos(a) * q + ox, p.y + Math.sin(a) * q + oy);
      }
      c.stroke();
    };
    coil(1.6, 2.4, R * 0.42, "rgba(0, 0, 0, 0.22)");
    coil(0, 0, R * 0.42, css(col));
    coil(-R * 0.09, -R * 0.11, R * 0.1, "rgba(255, 255, 255, 0.36)");
    p.R = R;
  }

  /** One sweep of the blade: a curved band of paint with a cast shadow, a lit inner edge and a dark outer one. */
  function sweep(cx: number, cy: number, rx: number, ry: number, tilt: number, a0: number, a1: number, wide: number, col: Rgb) {
    const c = px;
    if (!c) return;
    const arc = (ox: number, oy: number, k: number, lw: number, style: string) => {
      c.strokeStyle = style;
      c.lineWidth = lw;
      c.beginPath();
      c.ellipse(cx + ox, cy + oy, Math.max(1, rx + k), Math.max(1, ry + k), tilt, a0, a1);
      c.stroke();
    };
    c.lineCap = "round";
    arc(1.6, 2.4, 0, wide, "rgba(0, 0, 0, 0.2)");
    arc(0, 0, 0, wide, css(col));
    arc(0, 0, wide * 0.18, wide * 0.3, css(shade(col, -0.1)));
    arc(-0.8, -1.1, -wide * 0.3, 1.3, "rgba(255, 255, 255, 0.38)");
    arc(0.6, 0.9, wide * 0.42, 1.2, "rgba(0, 0, 0, 0.2)");
  }

  /** A stir: a handful of sweeps round one spot, some in each colour and some in what the two make together. */
  function stir(rects: readonly PaintRect[], x: number, y: number, R: number, A: Rgb, B: Rgb) {
    const n = 6 + Math.round(R / 12);
    for (let i = 0; i < n; i++) {
      const t = r();
      const col = t < 0.28 ? A : t < 0.5 ? B : mix(A, B, 0.25 + r() * 0.5);
      const rad = R * (0.22 + 0.78 * r());
      const a0 = r() * TAU;
      const wide = R * (0.14 + 0.16 * r());
      const cx = x + (r() - 0.5) * R * 0.5;
      const cy = y + (r() - 0.5) * R * 0.5;
      if (!clear(rects, cx, cy, rad + wide)) continue;
      sweep(cx, cy, rad, rad * (0.6 + 0.4 * r()), r() * Math.PI, a0, a0 + 1.2 + r() * 2.6, wide, shade(col, (r() - 0.5) * 0.12));
    }
    P.wet.push({ a: [x - R * 0.5, y - R * 0.45], b: [x + R * 0.1, y - R * 0.7], age: 0 });
    if (P.wet.length > WET_MAX) P.wet.shift();
  }

  return P;
}
