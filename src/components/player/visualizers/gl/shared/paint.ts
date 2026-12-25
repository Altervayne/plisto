/*
 * The shared parts of the Canvas scenes, in Canvas 2D and CSS pixels over `mockStage`: the paint box mixed from the
 * cover, the rects paint keeps off, the grain of the support, the reserve under the words, the cover read and the
 * picture that builds up over a song. One light for the whole family, from the upper left.
 *
 * A scene keeps its paint on its own layer from `surface` and never redraws it, so the picture only gains paint.
 * `createPicture` decides when a new picture is due: `paintKey` changes with the stage size, the place, the rects
 * paint keeps off, the theme, the cover, its colours and `trackSeq`, never with the song position, so a seek keeps the
 * picture. A changed key must hold for three frames while the last frame is held on screen; the scene then rebuilds
 * a part-made picture from `seedOf` and the old one dissolves out over it.
 */

// -- Type Imports --
import type { CanvasLayer } from "../canvasLayer";
import type { Frame } from "../kit";
import type { MockRgb, MockStage } from "./mockStage";

export type Ctx2D = OffscreenCanvasRenderingContext2D;
export type Scratch = (w: number, h: number) => OffscreenCanvas;
export type Rgb = [number, number, number];

export const TAU = Math.PI * 2;

export const clamp = (v: number, a = 0, b = 1) => (v < a ? a : v > b ? b : v);
export const lerp = (a: number, b: number, k: number) => a + (b - a) * k;

/** The share of the way an ease with time constant `tau` covers in `dt`. */
export const ease = (dt: number, tau: number) => 1 - Math.exp(-dt / tau);

export const mix = (a: readonly number[], b: readonly number[], k: number): Rgb => [
  a[0] + (b[0] - a[0]) * k,
  a[1] + (b[1] - a[1]) * k,
  a[2] + (b[2] - a[2]) * k,
];

export const css = (c: readonly number[], a = 1) => `rgba(${Math.round(c[0])}, ${Math.round(c[1])}, ${Math.round(c[2])}, ${a})`;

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

export function hash(x: number, y: number): number {
  const s = Math.sin(x * 127.1 + y * 311.7) * 43758.5453;
  return s - Math.floor(s);
}

/** Smooth value noise in [0, 1). */
export function noise(x: number, y = 0): number {
  const xi = Math.floor(x);
  const yi = Math.floor(y);
  const fx = x - xi;
  const fy = y - yi;
  const u = fx * fx * (3 - 2 * fx);
  const v = fy * fy * (3 - 2 * fy);
  return lerp(lerp(hash(xi, yi), hash(xi + 1, yi), u), lerp(hash(xi, yi + 1), hash(xi + 1, yi + 1), u), v);
}

export function toHsl(c: readonly number[]): Rgb {
  const r = c[0] / 255;
  const g = c[1] / 255;
  const b = c[2] / 255;
  const mx = Math.max(r, g, b);
  const mn = Math.min(r, g, b);
  const l = (mx + mn) / 2;
  const d = mx - mn;
  if (d < 1e-4) return [0, 0, l];
  const s = d / (1 - Math.abs(2 * l - 1));
  const h = mx === r ? ((g - b) / d + 6) % 6 : mx === g ? (b - r) / d + 2 : (r - g) / d + 4;
  return [h * 60, s, l];
}

export function hsl(h: number, s: number, l: number): Rgb {
  h = ((h % 360) + 360) % 360;
  const c = (1 - Math.abs(2 * l - 1)) * clamp(s);
  const x = c * (1 - Math.abs(((h / 60) % 2) - 1));
  const m = l - c / 2;
  const [r, g, b] = h < 60 ? [c, x, 0] : h < 120 ? [x, c, 0] : h < 180 ? [0, c, x] : h < 240 ? [0, x, c] : h < 300 ? [x, 0, c] : [c, 0, x];
  return [(r + m) * 255, (g + m) * 255, (b + m) * 255];
}

/**
 * The paint box: eight saturated colours squeezed from the cover's three. The first three are the cover's own hues at
 * tube strength; the rest are their neighbours and two complements, so a grey cover still gives a full box.
 */
export function box(palette: readonly MockRgb[]): Rgb[] {
  const h = palette.map(toHsl);
  const tube = ([hh, s, l]: Rgb) => hsl(hh, Math.max(0.74, s), clamp(l, 0.44, 0.6));
  return [
    tube(h[0]),
    tube(h[1]),
    tube(h[2]),
    hsl(h[0][0] + 34, 0.88, 0.6),
    hsl(h[1][0] - 42, 0.8, 0.5),
    hsl(h[0][0] + 180, 0.78, 0.55),
    hsl(h[2][0] + 150, 0.74, 0.6),
    hsl(h[1][0] + 205, 0.82, 0.56),
  ];
}

/** Lighter for k > 0, deeper for k < 0. Deepening also saturates, as a pigment does when laid thick. */
export function shade(c: readonly number[], k: number): Rgb {
  if (k >= 0) return mix(c, [255, 255, 255], k);
  const [h, s, l] = toHsl(c);
  return hsl(h, Math.min(1, s * (1 - k * 0.3)), l * (1 + k));
}

// -- The rects paint keeps off --

export type KeepKind = "tile" | "text" | "control" | "queue";

export interface PaintRect {
  x: number;
  y: number;
  w: number;
  h: number;
  kind: KeepKind;
}

/** The rects paint keeps off, padded: the cover tile, the text blocks, the control groups and the Player's queue. */
export function keep(st: MockStage): PaintRect[] {
  const g = st.geo;
  const out: PaintRect[] = [];
  const add = (r: readonly number[] | null, kind: KeepKind, pad: number) => {
    if (r && r[2] > 1 && r[3] > 1) out.push({ x: r[0] - pad, y: r[1] - pad, w: r[2] + 2 * pad, h: r[3] + 2 * pad, kind });
  };
  add(g.tile, "tile", 8);
  for (const r of g.hush.length ? g.hush : [g.text]) add(r, "text", 14);
  if (g.controls.length) for (const c of g.controls) add(c.rect, "control", 10);
  else if (g.floor != null) add([0, g.floor, st.w, st.h - g.floor], "control", 0);
  for (const r of g.avoid) if (r[3] > st.h * 0.45) add(r, "queue", 0);
  return out;
}

/** Signed distance from a point to the nearest kept rect of the given kinds: negative inside. */
export function gap(rects: readonly PaintRect[], x: number, y: number, kinds?: readonly KeepKind[]): number {
  let best = 1e9;
  for (const r of rects) {
    if (kinds && !kinds.includes(r.kind)) continue;
    const dx = Math.max(r.x - x, x - (r.x + r.w));
    const dy = Math.max(r.y - y, y - (r.y + r.h));
    const d = dx > 0 && dy > 0 ? Math.hypot(dx, dy) : Math.max(dx, dy);
    if (d < best) best = d;
  }
  return best;
}

// -- The picture --

const coverIds = new WeakMap<object, number>();
let lastCoverId = 0;
const coverId = (c: object | null) => {
  if (!c) return 0;
  let id = coverIds.get(c);
  if (id === undefined) {
    id = ++lastCoverId;
    coverIds.set(c, id);
  }
  return id;
};

/**
 * A string that changes when a new picture is due: the stage or anything paint keeps off moved, the theme turned, or
 * the track, its cover or its colours changed. The controls are left out, so a control fade or move keeps the picture.
 */
export function paintKey(st: MockStage, f: Pick<Frame, "trackSeq" | "cover">, rects: readonly PaintRect[]): string {
  const q = (v: number) => Math.round(v / 4);
  const rgb = (c: readonly number[]) => c.map((v) => Math.round(v)).join(",");
  return [st.w, st.h, st.dpr, st.geo.place, st.light ? "light" : "dark", f.trackSeq, coverId(f.cover), st.palette.map(rgb).join(";"), rgb(st.ground)]
    .concat(rects.filter((r) => r.kind !== "control").map((r) => [r.x, r.y, r.w, r.h].map(q).join(",")))
    .join("|");
}

/** The seed of a picture: fixed per scene, moved by the track, so each song gets its own painting. */
export const seedOf = (trackSeq: number, base: number) => base + 977 * trackSeq;

// Frames a changed key must hold before the new picture starts.
export const SETTLE = 3;
// Seconds the old picture takes to dissolve out.
export const PICTURE_FADE = 0.9;

/**
 * What a frame does with its picture: `keep` it; `first`, build it with nothing to dissolve; `capture`, keep the frame
 * on screen as the ghost and hold it; `hold` it; `rebuild` it, dissolving the ghost out over the new one.
 */
export type PictureStep = "keep" | "first" | "capture" | "hold" | "rebuild";

/** The picture rule on its own, without a canvas. A still always builds afresh. */
export function createPictureRule(settle = SETTLE) {
  let sig: string | null = null;
  let want: string | null = null;
  let held = 0;
  return {
    step(key: string, still: boolean): PictureStep {
      if (still || sig === null) {
        sig = key;
        want = null;
        return "first";
      }
      if (key === sig) {
        want = null;
        return "keep";
      }
      const fresh = want === null;
      if (key !== want) {
        want = key;
        held = 0;
      }
      if (++held < settle) return fresh ? "capture" : "hold";
      sig = key;
      want = null;
      return "rebuild";
    },
  };
}

export interface Picture {
  // Call before `layer.begin()`, which clears the canvas on a resize: true on the frame the scene must rebuild.
  due: (key: string, still: boolean) => boolean;
  // Draws the held or fading ghost over the finished frame. Call last. `wait` holds the ghost while the new
  // picture is still being built.
  over: (dt: number, wait?: boolean) => void;
  dispose: () => void;
}

/** The picture rule on a canvas layer: the held frame is kept on a scratch canvas and stretched over a resize. */
export function createPicture(layer: CanvasLayer, secs = PICTURE_FADE): Picture {
  const rule = createPictureRule();
  let ghost: OffscreenCanvas | null = null;
  let fade = 0;
  let hold = false;

  return {
    due(key, still) {
      const s = rule.step(key, still);
      if (s === "capture") {
        const { canvas } = layer;
        ghost ??= layer.scratch(canvas.width, canvas.height);
        if (ghost.width !== canvas.width || ghost.height !== canvas.height) {
          ghost.width = canvas.width;
          ghost.height = canvas.height;
        }
        const gx = ghost.getContext("2d");
        if (gx) {
          gx.globalCompositeOperation = "copy";
          gx.drawImage(canvas, 0, 0);
        }
      }
      hold = s === "capture" || s === "hold";
      if (s === "first") fade = 0;
      if (s === "rebuild") fade = 1;
      return s === "first" || s === "rebuild";
    },
    over(dt, wait = false) {
      if (!ghost || (fade <= 0 && !hold)) return;
      const { ctx, canvas } = layer;
      ctx.save();
      ctx.setTransform(1, 0, 0, 1, 0, 0);
      ctx.globalCompositeOperation = "source-over";
      ctx.globalAlpha = hold || wait ? 1 : fade * fade * (3 - 2 * fade);
      ctx.drawImage(ghost, 0, 0, canvas.width, canvas.height);
      ctx.restore();
      if (!hold && !wait) fade = Math.max(0, fade - dt / secs);
    },
    dispose() {
      ghost = null;
      fade = 0;
      hold = false;
    },
  };
}

/**
 * A canvas of w x h CSS pixels at the pixel ratio, cleared, its context scaled: the persistent paint layer. The last
 * one is reused when its backing size still fits.
 */
export function surface(scratch: Scratch, w: number, h: number, dpr: number, prev?: OffscreenCanvas | null): [OffscreenCanvas, Ctx2D] {
  const bw = Math.max(1, Math.round(w * dpr));
  const bh = Math.max(1, Math.round(h * dpr));
  const cv = prev && prev.width === bw && prev.height === bh ? prev : scratch(bw, bh);
  const c = cv.getContext("2d");
  if (!c) throw new Error("2d context unavailable");
  c.setTransform(1, 0, 0, 1, 0, 0);
  c.globalAlpha = 1;
  c.globalCompositeOperation = "source-over";
  c.clearRect(0, 0, bw, bh);
  c.setTransform(dpr, 0, 0, dpr, 0, 0);
  return [cv, c];
}

/**
 * The cover as n x n RGBA bytes with the GL flip undone, top row first. With no pixels, the cover's three colours
 * from top to bottom.
 */
export function readCover(scratch: Scratch, cover: ImageBitmap | null, n: number, palette: readonly MockRgb[]): Uint8ClampedArray {
  const c = scratch(n, n).getContext("2d", { willReadFrequently: true });
  if (!c) return new Uint8ClampedArray(n * n * 4);
  if (cover) {
    c.translate(0, n);
    c.scale(1, -1);
    c.drawImage(cover, 0, 0, n, n);
  } else {
    const g = c.createLinearGradient(0, 0, 0, n);
    palette.forEach((p, i) => g.addColorStop(i / Math.max(1, palette.length - 1), css(p)));
    c.fillStyle = g;
    c.fillRect(0, 0, n, n);
  }
  return c.getImageData(0, 0, n, n).data;
}

// -- The support --

export type GrainKind = "weave" | "paper" | "fibre";

/**
 * The grain of the support as a repeating tile of dark and light specks: `weave` (primed linen), `paper` (cold-press)
 * or `fibre` (long-fibre paper). Returns paint(c, w, h, alpha).
 */
export function grain(scratch: Scratch, kind: GrainKind, seed = 3): (c: Ctx2D, w: number, h: number, alpha: number) => void {
  const S = 256;
  const tile = scratch(S, S);
  const x = tile.getContext("2d");
  if (x) {
    const img = x.createImageData(S, S);
    const d = img.data;
    const r = rng(seed);
    for (let j = 0; j < S; j++) {
      for (let i = 0; i < S; i++) {
        let v: number;
        if (kind === "weave") {
          const warp = Math.sin(((i + noise(j * 0.05, 9) * 3) * TAU) / 4);
          const weft = Math.sin(((j + noise(i * 0.05, 4) * 3) * TAU) / 4);
          v = ((i >> 1) + (j >> 1)) % 2 ? warp * 0.7 : weft * 0.7;
          v += (r() - 0.5) * 0.8;
        } else if (kind === "paper") {
          v = (noise(i * 0.22, j * 0.22) - 0.5) * 1.6 + (noise(i * 0.06, j * 0.06 + 40) - 0.5) * 1.2 + (r() - 0.5) * 0.5;
        } else {
          v = (noise(i * 0.03, j * 0.5) - 0.5) * 1.1 + (noise(i * 0.4, j * 0.04 + 7) - 0.5) * 0.9 + (r() - 0.5) * 0.4;
        }
        const o = (j * S + i) * 4;
        d[o] = d[o + 1] = d[o + 2] = v > 0 ? 255 : 0;
        d[o + 3] = clamp(Math.abs(v)) * 255;
      }
    }
    x.putImageData(img, 0, 0);
  }
  let pat: CanvasPattern | null = null;
  return (c, w, h, alpha) => {
    if (alpha <= 0) return;
    pat ??= c.createPattern(tile, "repeat");
    if (!pat) return;
    c.save();
    c.globalAlpha = alpha;
    c.fillStyle = pat;
    c.fillRect(0, 0, w, h);
    c.restore();
  };
}

export function roundPath(c: Ctx2D, r: PaintRect, rad: number) {
  c.beginPath();
  c.roundRect(r.x, r.y, r.w, r.h, rad);
}

/**
 * The reserve: a feathered patch of the ground under each text block and control group, so words never sit on a busy
 * passage. `text` and `control` are the patch strengths. The blurred patches are cached and laid again only when the
 * rects, the ground or the stage change.
 */
export function createReserve(scratch: Scratch) {
  let cached: OffscreenCanvas | null = null;
  let sig = "";
  return (c: Ctx2D, rects: readonly PaintRect[], ground: readonly number[], w: number, h: number, dpr: number, text = 0.8, control = 0.5, feather = 12) => {
    const want = [w, h, dpr, ground.join(), text, control, feather].concat(rects.map((r) => `${r.kind}${r.x},${r.y},${r.w},${r.h}`)).join("|");
    if (!cached || want !== sig) {
      sig = want;
      const [cv, x] = surface(scratch, w, h, dpr, cached);
      cached = cv;
      x.filter = `blur(${feather}px)`;
      for (const r of rects) {
        const a = r.kind === "text" ? text : r.kind === "control" ? control : 0;
        if (a <= 0) continue;
        x.fillStyle = css(ground, a);
        roundPath(x, r, 14);
        x.fill();
      }
      x.filter = "none";
    }
    c.drawImage(cached, 0, 0, w, h);
  };
}
