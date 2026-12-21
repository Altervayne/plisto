/*
 * The shared parts of the Analog scenes, in Canvas 2D and CSS pixels, read from the mock stage: the bands a scene may
 * move with, the free space left round the working parts, the closing pass that rests a scene under the words and
 * the controls, and the device materials (brushed metal, screws, glass, lamps, shadows).
 *
 * Under Calm `analogBands` gives a fixed arch scaled by the eased loudness, so nothing moves from the bands while
 * loudness still lifts the lamps. The inks (`ringInks`), the band reader (`band`), the beat follower (`followBeat`),
 * the rest rect (`restRect`) and the joined words and tile (`quietRects`) are the ones in rings.ts and lines.ts.
 */

// -- Local Imports --
import { TAU, clamp, mix, rgba } from "./lines";
import { quietRects, restRect, stageBox } from "./rings";

// -- Type Imports --
import type { LineCtx } from "./lines";
import type { MockRgb, MockStage } from "./mockStage";
import type { StageBox } from "./rings";
import type { Frame } from "../kit";
import type { VisualSignal } from "../../../../../state/player/visualSignal";
import type { VisRect } from "../../../../../visRuntime/protocol";

export type Scratch = (w: number, h: number) => OffscreenCanvas;

/** A seeded generator in 0..1 (mulberry32), so a layout draws the same every time. */
export function seeded(seed: number): () => number {
  let s = seed >>> 0;
  return () => {
    s = (s + 0x6d2b79f5) >>> 0;
    let t = Math.imul(s ^ (s >>> 15), 1 | s);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** A colour lightened toward white for k > 0 and darkened toward black for k < 0. */
export const shadeBy = (c: readonly number[], k: number): MockRgb => (k >= 0 ? mix(c, [255, 255, 255], k) : mix(c, [0, 0, 0], -k));

export const luma = (c: readonly number[]) => 0.2126 * c[0] + 0.7152 * c[1] + 0.0722 * c[2];

const ARCH = Array.from({ length: 24 }, (_, i) => 0.55 - 0.3 * (i / 23) + 0.12 * Math.sin(i * 0.9));

/** The bands a scene may move with: live at Balanced and Lively, a fixed arch on the eased loudness under Calm. */
export function analogBands(sig: Pick<VisualSignal, "drive" | "bands" | "loudness">): ArrayLike<number> {
  if (sig.drive > 0) return sig.bands;
  const k = 0.4 + 0.6 * sig.loudness;
  return ARCH.map((v) => v * k);
}

/** Track position 0..1; 0 while it is unknown. */
export const trackProgress = (f: Pick<Frame, "progress">): number => clamp(f.progress ?? 0, 0, 1);

export interface AnalogFrame extends StageBox {
  cx: number;
}

/** The stage a scene composes in: the hero column in the Player, the whole stage in ambient, down to the seek bar. */
export function analogFrame(st: MockStage): AnalogFrame {
  const b = stageBox(st);
  return { ...b, cx: (b.x0 + b.x1) / 2 };
}

/** The stage with its hero-column mask dropped: a scene that runs behind the queue rests only at the seek bar and the words. */
export const unmasked = (st: MockStage): MockStage => (st.geo.mask ? { ...st, geo: { ...st.geo, mask: null } } : st);

/** The frame across the whole stage, behind the queue, for a scene that fills the panel; the same as `analogFrame` in ambient. */
export const wideFrame = (st: MockStage): AnalogFrame => analogFrame(unmasked(st));

/** Every rect a moving subject keeps off: words, tile, cover (centered), controls, the queue; each padded by `pad`. */
export function blocked(st: MockStage, pad = 14): VisRect[] {
  const g = st.geo;
  const out = quietRects(g);
  if (g.place !== "corner") out.push(g.cover);
  for (const q of g.controls) out.push(q.rect);
  for (const r of g.avoid) out.push(r);
  return out.map((r): VisRect => [r[0] - pad, r[1] - pad, r[2] + pad * 2, r[3] + pad * 2]);
}

export interface SpotOpts {
  pad?: number;
  // Rects to keep off besides the working parts.
  extra?: readonly VisRect[];
  // Prefers squarer rects: the area is weighted by the aspect.
  square?: boolean;
  // A rect never goes thinner than this aspect.
  minAspect?: number;
}

/**
 * The largest free rects on the stage, biggest first, each one cut out before the next is found. Found on a 12 px
 * grid with the maximal-rectangle sweep.
 */
export function spots(st: MockStage, n = 3, opt: SpotOpts = {}): VisRect[] {
  const F = analogFrame(st);
  const cell = 12;
  const gx = Math.max(1, Math.floor(F.w / cell));
  const gy = Math.max(1, Math.floor((F.floor - 6) / cell));
  const grid = new Uint8Array(gx * gy);
  const cut = (r: VisRect) => {
    const a = Math.floor((r[0] - F.x0) / cell);
    const b = Math.ceil((r[0] + r[2] - F.x0) / cell);
    const c0 = Math.floor(r[1] / cell);
    const c1 = Math.ceil((r[1] + r[3]) / cell);
    for (let y = Math.max(0, c0); y < Math.min(gy, c1); y++) for (let x = Math.max(0, a); x < Math.min(gx, b); x++) grid[y * gx + x] = 1;
  };
  blocked(st, opt.pad ?? 14).forEach(cut);
  (opt.extra ?? []).forEach(cut);
  const out: VisRect[] = [];
  const hts = new Int32Array(gx);
  for (let k = 0; k < n; k++) {
    let best: VisRect | null = null;
    let bestA = 0;
    hts.fill(0);
    for (let y = 0; y < gy; y++) {
      for (let x = 0; x < gx; x++) hts[x] = grid[y * gx + x] ? 0 : hts[x] + 1;
      for (let x = 0; x < gx; x++) {
        let h = hts[x];
        for (let x2 = x; x2 < gx && h > 0; x2++) {
          h = Math.min(h, hts[x2]);
          const ww = (x2 - x + 1) * cell;
          const hh = h * cell;
          const asp = Math.min(ww, hh) / Math.max(ww, hh);
          const a = ww * hh * (opt.square ? 0.4 + asp : 1);
          if (asp >= (opt.minAspect ?? 0) && a > bestA) {
            bestA = a;
            best = [F.x0 + x * cell, (y - h + 1) * cell, ww, hh];
          }
        }
      }
    }
    if (!best) break;
    out.push(best);
    cut(best);
  }
  return out;
}

/** True when a point lies inside any of the rects. */
export function inside(x: number, y: number, rects: readonly VisRect[]): boolean {
  for (const r of rects) if (x > r[0] && x < r[0] + r[2] && y > r[1] && y < r[1] + r[3]) return true;
  return false;
}

/** The closing pass: feather off outside the mask and down to the seek bar, then rest under the words. */
export function analogFinish(c: LineCtx, st: MockStage, k = 0.8) {
  const g = st.ground;
  const { mask: m, floor } = st.geo;
  if (floor != null) {
    const gr = c.createLinearGradient(0, floor - 40, 0, floor - 4);
    gr.addColorStop(0, rgba(g, 0));
    gr.addColorStop(1, rgba(g, 0.9));
    c.fillStyle = gr;
    c.fillRect(0, floor - 40, st.w, st.h - floor + 40);
  }
  if (m) {
    const fe = 40;
    const xl = m[0];
    const xr = m[0] + m[2];
    let gr = c.createLinearGradient(xl, 0, xl + fe, 0);
    gr.addColorStop(0, rgba(g, 1));
    gr.addColorStop(1, rgba(g, 0));
    c.fillStyle = gr;
    c.fillRect(0, 0, xl + fe, st.h);
    gr = c.createLinearGradient(xr - fe, 0, xr, 0);
    gr.addColorStop(0, rgba(g, 0));
    gr.addColorStop(1, rgba(g, 1));
    c.fillStyle = gr;
    c.fillRect(xr - fe, 0, st.w - xr + fe, st.h);
  }
  for (const r of quietRects(st.geo)) restRect(c, r, g, k);
}

// -- Materials --

const PLATE_MAX = 40;
const plates = new Map<string, OffscreenCanvas>();

/** A brushed-metal plate: a base tone with fine streaks along x (along y when `vertical`), cached by size and colour. */
export function brushedPlate(scratch: Scratch, w: number, h: number, base: readonly number[], seed = 1, vertical = false): OffscreenCanvas {
  const key = [w | 0, h | 0, base.map(Math.round).join(","), seed, vertical].join("|");
  const held = plates.get(key);
  if (held) return held;
  const cv = scratch(Math.max(1, w | 0), Math.max(1, h | 0));
  const x = cv.getContext("2d");
  if (!x) throw new Error("2d context unavailable");
  const r = seeded(seed);
  x.fillStyle = rgba(base);
  x.fillRect(0, 0, cv.width, cv.height);
  const across = vertical ? cv.width : cv.height;
  const along = vertical ? cv.height : cv.width;
  const n = across * 1.2;
  for (let i = 0; i < n; i++) {
    const p = r() * across;
    const len = 20 + r() * along * 0.6;
    const s = along * r();
    x.strokeStyle = r() < 0.5 ? `rgba(255,255,255,${0.03 + r() * 0.06})` : `rgba(0,0,0,${0.03 + r() * 0.06})`;
    x.lineWidth = 0.6 + r() * 0.8;
    x.beginPath();
    if (vertical) {
      x.moveTo(p, s);
      x.lineTo(p + (r() - 0.5), s + len);
    } else {
      x.moveTo(s, p);
      x.lineTo(s + len, p + (r() - 0.5));
    }
    x.stroke();
  }
  if (plates.size >= PLATE_MAX) plates.delete(plates.keys().next().value as string);
  plates.set(key, cv);
  return cv;
}

/** A slotted screw head with its countersink shadow. */
export function screwHead(c: LineCtx, x: number, y: number, r: number, metal: readonly number[], angle = 0.6) {
  const g = c.createRadialGradient(x - r * 0.35, y - r * 0.35, r * 0.1, x, y, r);
  g.addColorStop(0, rgba(shadeBy(metal, 0.45)));
  g.addColorStop(1, rgba(shadeBy(metal, -0.35)));
  c.fillStyle = "rgba(0,0,0,0.35)";
  c.beginPath();
  c.arc(x + r * 0.15, y + r * 0.2, r * 1.08, 0, TAU);
  c.fill();
  c.fillStyle = g;
  c.beginPath();
  c.arc(x, y, r, 0, TAU);
  c.fill();
  c.strokeStyle = rgba(shadeBy(metal, -0.6), 0.9);
  c.lineWidth = Math.max(1, r * 0.22);
  c.beginPath();
  c.moveTo(x - Math.cos(angle) * r * 0.75, y - Math.sin(angle) * r * 0.75);
  c.lineTo(x + Math.cos(angle) * r * 0.75, y + Math.sin(angle) * r * 0.75);
  c.stroke();
}

/** A soft lamp glow, additive on the dark ground and a faint tint on the light one. */
export function lampGlow(c: LineCtx, st: Pick<MockStage, "light">, x: number, y: number, r: number, col: readonly number[], a: number) {
  if (a <= 0.003) return;
  const g = c.createRadialGradient(x, y, 0, x, y, r);
  g.addColorStop(0, rgba(col, a));
  g.addColorStop(0.4, rgba(col, a * 0.35));
  g.addColorStop(1, rgba(col, 0));
  c.save();
  c.globalCompositeOperation = st.light ? "source-over" : "lighter";
  c.fillStyle = g;
  c.beginPath();
  c.arc(x, y, r, 0, TAU);
  c.fill();
  c.restore();
}

/** A diagonal glass sheen over a rect, drawn inside whatever clip is set. */
export function glassSheen(c: LineCtx, x: number, y: number, w: number, h: number, a = 0.12) {
  const g = c.createLinearGradient(x, y, x + w * 0.6, y + h);
  g.addColorStop(0, `rgba(255,255,255,${a})`);
  g.addColorStop(0.35, `rgba(255,255,255,${a * 0.25})`);
  g.addColorStop(0.36, "rgba(255,255,255,0)");
  g.addColorStop(1, "rgba(255,255,255,0)");
  c.fillStyle = g;
  c.fillRect(x, y, w, h);
}

/** The cover drawn upright into a rect, optionally clipped round, with an alpha. The bitmap is flipped for GL. */
export function coverImage(c: LineCtx, cover: ImageBitmap | null, x: number, y: number, w: number, h: number, a = 1, radius = 0) {
  if (!cover) return;
  c.save();
  c.globalAlpha = a;
  if (radius) {
    c.beginPath();
    c.roundRect(x, y, w, h, radius);
    c.clip();
  }
  c.translate(x, y + h);
  c.scale(1, -1);
  c.drawImage(cover, 0, 0, w, h);
  c.restore();
}

/** A filament or neon temperature colour, 0 (dull red) to 1 (warm white); never a saturated red at full strength. */
export function heat(k: number): MockRgb {
  const u = clamp(k, 0, 1);
  return u < 0.5 ? mix([120, 30, 10], [255, 120, 40], u * 2) : mix([255, 120, 40], [255, 220, 170], (u - 0.5) * 2);
}

export interface DeviceBody {
  metal: MockRgb;
  dark: MockRgb;
  print: MockRgb;
  shadow: string;
}

/** The device colours for the theme: light aluminium by day, dark enamel by night, with their print and shadow. */
export function deviceBody(st: Pick<MockStage, "light">): DeviceBody {
  const L = st.light;
  return {
    metal: mix([58, 58, 64], [206, 207, 210], L),
    dark: mix([22, 22, 26], [150, 151, 156], L),
    print: mix([214, 210, 196], [34, 34, 40], L),
    shadow: L ? "rgba(40,40,70,0.22)" : "rgba(0,0,0,0.55)",
  };
}

/** A soft drop shadow under a shape drawn by `draw`. */
export function dropShadow(c: LineCtx, st: Pick<MockStage, "light">, draw: () => void, blur = 18, dy = 8) {
  c.save();
  c.shadowColor = st.light ? "rgba(30,30,60,0.28)" : "rgba(0,0,0,0.6)";
  c.shadowBlur = blur;
  c.shadowOffsetY = dy;
  draw();
  c.restore();
}
