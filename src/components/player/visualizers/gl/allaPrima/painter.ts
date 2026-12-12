/*
 * The painter of Alla Prima: one persistent paint layer, the strokes laid on it and the fresh ones still wet. A
 * stroke picks the colour of the cover under its spot, scaled from the cover's centre across the whole stage, and
 * follows the forms of the picture, or swirls round the cover where the picture is flat. A coverage grid steers each
 * new stroke to bare canvas.
 */

// -- Local Imports --
import { clamp, css, gap, hsl, lerp, mix, noise, readCover, rng, box, seedOf, shade, surface, toHsl } from "../shared/paint";

// -- Type Imports --
import type { Frame } from "../kit";
import type { MockStage } from "../shared/mockStage";
import type { Ctx2D, PaintRect, Rgb, Scratch } from "../shared/paint";

/** A fresh stroke whose lit ridge still shines. */
export interface Wet {
  x: number;
  y: number;
  dx: number;
  dy: number;
  nx: number;
  ny: number;
  L: number;
  w: number;
  age: number;
}

// The most fresh strokes kept shining; the oldest dries first.
export const WET_MAX = 90;
// The side of a coverage cell, in CSS px.
const CELL = 42;
// The side of the cover sample.
const N = 56;
// The scene's own seed.
const SEED = 11;

/** Where a stroke lands: near a point within a spread, or anywhere when null. */
export type Near = [number, number, number] | null;

export interface Painter {
  paint: OffscreenCanvas | null;
  wet: Wet[];
  laid: number;
  base: number;
  rand: () => number;
  // Starts a new part-made picture: a fresh layer, reseeded, the broad underpainting laid.
  restart: (st: MockStage, f: Pick<Frame, "cover" | "trackSeq">, rects: readonly PaintRect[]) => void;
  // Picks a spot and paints it. `size` 1 is the broad brush; `pure` 1 mixes in a tube colour, 2 a light one.
  mark: (rects: readonly PaintRect[], near: Near, size: number, pure: number) => void;
}

export function createPainter(scratch: Scratch): Painter {
  let px: Ctx2D | null = null;
  let r = rng(SEED);
  let src: ImageBitmap | null | undefined;
  let data = new Uint8ClampedArray(N * N * 4);
  let tubes: Rgb[] = [];
  let cov = new Uint16Array(1);
  let W = 1;
  let H = 1;
  let cw = 1;
  let ch = 1;
  let cx = 0;
  let cy = 0;
  let span = 1;
  let dark = false;

  const at = (x: number, y: number): Rgb => {
    const u = clamp(0.5 + (x - cx) / span, 0, 0.999);
    const v = clamp(0.5 + (y - cy) / span, 0, 0.999);
    const o = (((v * N) | 0) * N + ((u * N) | 0)) * 4;
    return [data[o], data[o + 1], data[o + 2]];
  };
  const lum = (x: number, y: number) => {
    const k = at(x, y);
    return k[0] * 0.3 + k[1] * 0.59 + k[2] * 0.11;
  };

  const P: Painter = {
    paint: null,
    wet: [],
    laid: 0,
    base: 0,
    rand: () => r(),
    restart(st, f, rects) {
      W = st.w;
      H = st.h;
      const [cv, c] = surface(scratch, W, H, st.dpr, P.paint);
      P.paint = cv;
      px = c;
      cw = Math.ceil(W / CELL);
      ch = Math.ceil(H / CELL);
      cov = new Uint16Array(cw * ch);
      // With no pixels the sample comes from the colours, which may have changed.
      if (src !== f.cover || !f.cover) {
        data = readCover(scratch, f.cover, N, st.palette);
        src = f.cover;
      }
      tubes = box(st.palette);
      r = rng(seedOf(f.trackSeq, SEED));
      P.laid = 0;
      P.wet = [];
      const cr = st.geo.cover;
      cx = cr[0] + cr[2] / 2;
      cy = cr[1] + cr[3] / 2;
      span = 2 * Math.max(cx, W - cx, cy, H - cy);
      dark = !st.light;
      P.base = Math.max(1, Math.round((W * H) / 2300));
      for (let i = 0; i < P.base; i++) P.mark(rects, null, 1, r() < 0.12 ? 1 : 0);
      P.wet = [];
    },
    mark(rects, near, size, pure) {
      // A stroke may end at a control, never cross one: its centre stays half its longest length away.
      const reach = lerp(30, 96, size) * 0.65;
      let best: [number, number, number] | null = null;
      let bestC = 1e9;
      for (let k = 0; k < (near ? 3 : 5); k++) {
        const x = near ? near[0] + (r() + r() + r() - 1.5) * near[2] : r() * W;
        const y = near ? near[1] + (r() + r() + r() - 1.5) * near[2] : r() * H;
        if (x < -10 || y < -10 || x > W + 10 || y > H + 10) continue;
        if (gap(rects, x, y, ["text"]) < 6 || gap(rects, x, y, ["control"]) < 14 + reach || gap(rects, x, y, ["tile"]) < -24) continue;
        const o = clamp((y / CELL) | 0, 0, ch - 1) * cw + clamp((x / CELL) | 0, 0, cw - 1);
        if (cov[o] < bestC) {
          bestC = cov[o];
          best = [x, y, o];
        }
      }
      if (!best) return;
      const [x, y, o] = best;
      cov[o]++;
      const e = 9;
      const gx = lum(x + e, y) - lum(x - e, y);
      const gy = lum(x, y + e) - lum(x, y - e);
      const g = Math.hypot(gx, gy);
      const swirl = Math.atan2(y - cy, x - cx) + Math.PI / 2 + (noise(x * 0.006, y * 0.006) - 0.5) * 2.4;
      const ang = (g > 10 ? Math.atan2(gy, gx) + Math.PI / 2 : swirl) + (r() - 0.5) * 0.5;
      const [h, s, l] = toHsl(at(x, y));
      let col = hsl(h + (r() - 0.5) * 30, Math.min(1, s * 1.35 + 0.2), clamp(l + (r() - 0.5) * 0.16, 0.14, 0.9) * (dark ? 0.86 : 1));
      if (pure) {
        const t = tubes[(r() * tubes.length) | 0];
        col = mix(col, shade(t, pure > 1 ? 0.35 : 0), 0.75);
      }
      const L = lerp(30, 96, size) * (0.7 + r() * 0.6);
      lay(x, y, ang, L, L * lerp(0.3, 0.26, size), col);
      P.laid++;
    },
  };

  /** One loaded stroke: a cast shadow, a handful of bristle tracks each its own shade, a lit ridge and a dark one. */
  function lay(x: number, y: number, ang: number, L: number, w: number, col: Rgb) {
    const c = px;
    if (!c) return;
    const dx = Math.cos(ang);
    const dy = Math.sin(ang);
    const nx = -dy;
    const ny = dx;
    const n = Math.max(3, Math.round(w / 3.4));
    const bend = (r() - 0.5) * L * 0.4;
    const track = (o: number, s0: number, s1: number, ox: number, oy: number) => {
      c.beginPath();
      c.moveTo(x + dx * s0 + nx * o + ox, y + dy * s0 + ny * o + oy);
      c.quadraticCurveTo(x + nx * (o + bend) + ox, y + ny * (o + bend) + oy, x + dx * s1 + nx * o + ox, y + dy * s1 + ny * o + oy);
      c.stroke();
    };
    c.lineCap = "round";
    c.strokeStyle = "rgba(0, 0, 0, 0.17)";
    c.lineWidth = w * 0.86;
    track(0, -L / 2 + L * 0.06, L / 2 - L * 0.3, 1.3, 2);
    for (let i = 0; i < n; i++) {
      const o = (i / (n - 1) - 0.5) * w * 0.82;
      c.strokeStyle = css(shade(col, (r() - 0.5) * 0.26));
      c.lineWidth = (w / n) * (1.25 + r() * 0.5);
      track(o, -L / 2 + r() * L * 0.1, L / 2 - r() * L * 0.3, 0, 0);
    }
    const lit = nx * -0.7 + ny * -0.7 > 0 ? 1 : -1;
    c.lineWidth = 1.2;
    c.strokeStyle = "rgba(255, 255, 255, 0.34)";
    track(lit * w * 0.43, -L * 0.42, L * 0.3, 0, 0);
    c.strokeStyle = "rgba(0, 0, 0, 0.2)";
    track(-lit * w * 0.45, -L * 0.42, L * 0.3, 0, 0);
    P.wet.push({ x, y, dx, dy, nx: nx * lit, ny: ny * lit, L, w, age: 0 });
    if (P.wet.length > WET_MAX) P.wet.shift();
  }

  return P;
}
