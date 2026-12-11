/*
 * The drawing kit of the Plisto cover library: square covers drawn in code for items that have no cover of
 * their own. Every cover paints in a 100 unit box scaled to the asked size, so one drawing serves 48 px and
 * 1200 px. A cover is a pure function of its id, the seed and the title: no clock, no Math.random. Runs on any
 * 2D context, in a worker as on the main thread; the grain tile is an OffscreenCanvas so a worker draws it too.
 */

export type Ctx = CanvasRenderingContext2D | OffscreenCanvasRenderingContext2D;
export type Rgb = number[];
export type Pt = number[];
export type Rand = () => number;
export type Fill = string | CanvasGradient | CanvasPattern;

/** What a cover's paint reads. */
export interface CoverContext {
  /** The cover's own random source. */
  r: Rand;
  /** The per-item variant source. */
  v: Rand;
  seeded: boolean;
  size: number;
  /** One device pixel in units. */
  px: number;
  title: string;
  /** The word a cover draws when the item has no title. */
  untitled: string;
  /** A signed per-item offset, zero for the unseeded cover so the plain one is the designed one. */
  s: (amt: number) => number;
  /** Gives a palette its per-item hue drift. */
  p: (cols: string[]) => string[];
}

export type Paint = (c: Ctx, k: CoverContext) => void;
export type CoverDef = [id: string, name: string, paint: Paint];

export interface DrawOptions {
  seed?: string;
  title?: string;
  untitled?: string;
}

export interface CoverEntry {
  id: string;
  name: string;
  draw: (ctx: Ctx, size: number, opts?: DrawOptions) => void;
}

export interface CoverType {
  id: string;
  covers: CoverEntry[];
}

// ---- Random ----

export function hash(s: string): number {
  s = String(s);
  let h = 2166136261;
  for (let i = 0; i < s.length; i++) {
    h ^= s.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return h >>> 0;
}

export function rng(seed: number): Rand {
  let a = seed >>> 0;
  return function () {
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** Smooth 1D noise in 0..1 over an integer lattice. */
export function noise(seed: string): (x: number) => number {
  const cache: Record<number, number> = {};
  function at(i: number): number {
    if (!(i in cache)) cache[i] = rng(hash(seed + ":" + i))();
    return cache[i];
  }
  return function (x) {
    const i = Math.floor(x), f = x - i, u = f * f * (3 - 2 * f);
    return at(i) * (1 - u) + at(i + 1) * u;
  };
}

export function fbm(n: (x: number) => number, x: number, oct?: number): number {
  let s = 0, amp = 0.5, tot = 0;
  for (let o = 0; o < (oct || 3); o++) {
    s += n(x) * amp;
    tot += amp;
    x = x * 2.03 + 17.1;
    amp *= 0.5;
  }
  return s / tot;
}

// ---- Colour ----

export function rgb(col: string | Rgb): Rgb {
  if (typeof col !== "string") return col;
  let h = col.replace("#", "");
  if (h.length === 3) h = h[0] + h[0] + h[1] + h[1] + h[2] + h[2];
  const n = parseInt(h, 16);
  return [(n >> 16) & 255, (n >> 8) & 255, n & 255];
}

export function hex(c: Rgb): string {
  return "#" + c.map((v) => ("0" + Math.round(Math.max(0, Math.min(255, v))).toString(16)).slice(-2)).join("");
}

export function mix(a: string | Rgb, b: string | Rgb, t: number): string {
  a = rgb(a);
  b = rgb(b);
  return hex([a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, a[2] + (b[2] - a[2]) * t]);
}

export function alpha(col: string | Rgb, a: number): string {
  const c = rgb(col);
  return "rgba(" + c[0] + "," + c[1] + "," + c[2] + "," + a + ")";
}

/** Rotates a colour's hue by deg, keeping its lightness and saturation. */
export function hue(col: string, deg: number): string {
  if (!deg) return col;
  const c = rgb(col), r = c[0] / 255, g = c[1] / 255, b = c[2] / 255;
  const mx = Math.max(r, g, b), mn = Math.min(r, g, b), l = (mx + mn) / 2, d = mx - mn;
  let h = 0, s = 0;
  if (d) {
    s = l > 0.5 ? d / (2 - mx - mn) : d / (mx + mn);
    h = mx === r ? (g - b) / d + (g < b ? 6 : 0) : mx === g ? (b - r) / d + 2 : (r - g) / d + 4;
    h /= 6;
  }
  h = (h + deg / 360 + 1) % 1;
  function ch(t: number): number {
    const q = l < 0.5 ? l * (1 + s) : l + s - l * s, p = 2 * l - q;
    t = (t + 1) % 1;
    return 255 * (t < 1 / 6 ? p + (q - p) * 6 * t : t < 0.5 ? q : t < 2 / 3 ? p + (q - p) * (2 / 3 - t) * 6 : p);
  }
  return hex([ch(h + 1 / 3), ch(h), ch(h - 1 / 3)]);
}

// ---- Shapes ----

export function bg(c: Ctx, col: Fill): void {
  c.fillStyle = col;
  c.fillRect(-1, -1, 102, 102);
}

function grad(g: CanvasGradient, stops: [number, string][]): CanvasGradient {
  for (let i = 0; i < stops.length; i++) g.addColorStop(stops[i][0], stops[i][1]);
  return g;
}

export function lin(c: Ctx, x0: number, y0: number, x1: number, y1: number, stops: [number, string][]): CanvasGradient {
  return grad(c.createLinearGradient(x0, y0, x1, y1), stops);
}

export function rad(c: Ctx, x: number, y: number, r0: number, r1: number, stops: [number, string][]): CanvasGradient {
  return grad(c.createRadialGradient(x, y, r0, x, y, r1), stops);
}

export function circle(c: Ctx, x: number, y: number, r: number, col?: Fill): void {
  c.beginPath();
  c.arc(x, y, Math.max(0, r), 0, 6.2832);
  if (col) {
    c.fillStyle = col;
    c.fill();
  }
}

export function poly(c: Ctx, pts: Pt[], col?: Fill): void {
  c.beginPath();
  for (let i = 0; i < pts.length; i++) {
    if (i) c.lineTo(pts[i][0], pts[i][1]);
    else c.moveTo(pts[i][0], pts[i][1]);
  }
  c.closePath();
  if (col) {
    c.fillStyle = col;
    c.fill();
  }
}

export function rrect(c: Ctx, x: number, y: number, w: number, h: number, r: number, col?: Fill): void {
  r = Math.min(r, w / 2, h / 2);
  c.beginPath();
  c.moveTo(x + r, y);
  c.arcTo(x + w, y, x + w, y + h, r);
  c.arcTo(x + w, y + h, x, y + h, r);
  c.arcTo(x, y + h, x, y, r);
  c.arcTo(x, y, x + w, y, r);
  c.closePath();
  if (col) {
    c.fillStyle = col;
    c.fill();
  }
}

export function line(c: Ctx, x0: number, y0: number, x1: number, y1: number, col: Fill, w: number): void {
  c.beginPath();
  c.moveTo(x0, y0);
  c.lineTo(x1, y1);
  c.strokeStyle = col;
  c.lineWidth = w;
  c.stroke();
}

/** A soft glow blob: the out-of-focus light every night and lens piece is built from. */
export function glow(c: Ctx, x: number, y: number, r: number, col: string, a?: number | null): void {
  c.fillStyle = rad(c, x, y, 0, r, [[0, alpha(col, a == null ? 1 : a)], [1, alpha(col, 0)]]);
  c.fillRect(x - r, y - r, r * 2, r * 2);
}

/** Points along a Catmull-Rom curve through pts, n per span. */
export function curve(pts: Pt[], n: number): Pt[] {
  const out: Pt[] = [];
  for (let i = 0; i < pts.length - 1; i++) {
    const p0 = pts[Math.max(0, i - 1)], p1 = pts[i], p2 = pts[i + 1], p3 = pts[Math.min(pts.length - 1, i + 2)];
    for (let j = 0; j < n; j++) {
      const t = j / n, t2 = t * t, t3 = t2 * t;
      out.push([
        0.5 * (2 * p1[0] + (p2[0] - p0[0]) * t + (2 * p0[0] - 5 * p1[0] + 4 * p2[0] - p3[0]) * t2 + (3 * p1[0] - p0[0] - 3 * p2[0] + p3[0]) * t3),
        0.5 * (2 * p1[1] + (p2[1] - p0[1]) * t + (2 * p0[1] - 5 * p1[1] + 4 * p2[1] - p3[1]) * t2 + (3 * p1[1] - p0[1] - 3 * p2[1] + p3[1]) * t3),
      ]);
    }
  }
  out.push(pts[pts.length - 1]);
  return out;
}

/**
 * A brush stroke as a filled shape: the width swells and thins along the path instead of staying
 * constant. profile(t) gives the width factor at t in 0..1; tremor adds the shake of a hand.
 */
export function brush(
  c: Ctx,
  pts: Pt[],
  width: number,
  col: Fill,
  r: Rand,
  profile?: ((t: number) => number) | null,
  tremor?: number,
): Pt[] {
  const path = curve(pts, 14), left: Pt[] = [], right: Pt[] = [], n = path.length;
  const shape = profile || ((t: number) => Math.sin(Math.PI * Math.min(1, t * 1.15 + 0.04)) * 0.8 + 0.2);
  const wn = noise("b" + Math.floor(r() * 1e6));
  for (let i = 0; i < n; i++) {
    const a = path[Math.max(0, i - 1)], b = path[Math.min(n - 1, i + 1)];
    const dx = b[0] - a[0], dy = b[1] - a[1], len = Math.sqrt(dx * dx + dy * dy) || 1;
    const t = i / (n - 1), w = (width * shape(t) * (0.8 + 0.4 * wn(t * 9))) / 2;
    const j = (tremor || 0) * (wn(t * 23 + 40) - 0.5);
    const nx = -dy / len, ny = dx / len;
    left.push([path[i][0] + nx * (w + j), path[i][1] + ny * (w + j)]);
    right.push([path[i][0] - nx * (w - j), path[i][1] - ny * (w - j)]);
  }
  poly(c, left.concat(right.reverse()), col);
  return path;
}

/** A hand-drawn line: the points drift and the stroke overshoots a little. */
export function wobble(c: Ctx, pts: Pt[], col: Fill, w: number, r: Rand, amt: number): void {
  const p = pts.map((q) => [q[0] + (r() - 0.5) * amt, q[1] + (r() - 0.5) * amt]);
  const path = curve(p, 8);
  c.beginPath();
  for (let i = 0; i < path.length; i++) {
    if (i) c.lineTo(path[i][0], path[i][1]);
    else c.moveTo(path[i][0], path[i][1]);
  }
  c.strokeStyle = col;
  c.lineWidth = w;
  c.lineCap = "round";
  c.lineJoin = "round";
  c.stroke();
}

/** Halftone dots on a rotated screen; fn(x, y) returns the ink amount 0..1 at that point. */
export function halftone(
  c: Ctx,
  fn: (x: number, y: number) => number,
  cell: number,
  angle: number,
  col: Fill,
  r?: Rand | null,
): void {
  const ca = Math.cos(angle), sa = Math.sin(angle), n = Math.ceil(150 / cell);
  c.fillStyle = col;
  c.beginPath();
  for (let i = -n; i <= n; i++) {
    for (let j = -n; j <= n; j++) {
      const x = 50 + (i * ca - j * sa) * cell, y = 50 + (i * sa + j * ca) * cell;
      if (x < -cell || y < -cell || x > 100 + cell || y > 100 + cell) continue;
      const v = fn(x, y);
      if (v <= 0.02) continue;
      const rr = cell * 0.72 * Math.sqrt(Math.min(1, v)) * (r ? 0.9 + r() * 0.2 : 1);
      c.moveTo(x + rr, y);
      c.arc(x, y, rr, 0, 6.2832);
    }
  }
  c.fill();
}

// ---- Grain ----

type Tile = OffscreenCanvas | HTMLCanvasElement;

const grainCache: Record<number, Tile> = {};

/** A square canvas of n px: an OffscreenCanvas where there is one, so a worker can draw grain too. */
function makeTile(n: number): Tile | null {
  if (typeof OffscreenCanvas !== "undefined") return new OffscreenCanvas(n, n);
  if (typeof document === "undefined") return null;
  const tile = document.createElement("canvas");
  tile.width = tile.height = n;
  return tile;
}

/** Pixel grain laid over the whole cover; black and white specks at random alpha. */
export function grain(c: Ctx, k: CoverContext, amount: number, mode?: GlobalCompositeOperation): void {
  const n = Math.max(64, Math.min(512, Math.round(k.size)));
  let tile = grainCache[n];
  if (!tile) {
    const made = makeTile(n);
    if (!made) return;
    const tc = made.getContext("2d") as Ctx;
    const img = tc.createImageData(n, n), r = rng(9001), d = img.data;
    for (let i = 0; i < d.length; i += 4) {
      const v = r() < 0.5 ? 0 : 255;
      d[i] = d[i + 1] = d[i + 2] = v;
      d[i + 3] = Math.floor(r() * r() * 255);
    }
    tc.putImageData(img, 0, 0);
    tile = grainCache[n] = made;
  }
  c.save();
  c.globalAlpha = amount;
  if (mode) c.globalCompositeOperation = mode;
  c.drawImage(tile, 0, 0, 100, 100);
  c.restore();
}

/** Darkens the corners the way a lens or an old sleeve does. */
export function vignette(c: Ctx, a: number, col?: string): void {
  c.fillStyle = rad(c, 50, 50, 35, 78, [[0, alpha(col || "#000", 0)], [1, alpha(col || "#000", a)]]);
  c.fillRect(0, 0, 100, 100);
}

// ---- Type ----

export function setFont(c: Ctx, weight: string | number, size: number, family: string): void {
  c.font = weight + " " + size + "px " + family;
}

export function track(c: Ctx, em: number, size: number): void {
  if ("letterSpacing" in c) c.letterSpacing = (em * size).toFixed(3) + "px";
}

function wrap(c: Ctx, words: string[], w: number): string[] {
  const lines: string[] = [];
  let cur = "";
  for (let i = 0; i < words.length; i++) {
    const next = cur ? cur + " " + words[i] : words[i];
    if (cur && c.measureText(next).width > w) {
      lines.push(cur);
      cur = words[i];
    } else cur = next;
  }
  if (cur) lines.push(cur);
  return lines;
}

export interface FitOptions {
  x: number;
  y: number;
  w: number;
  h: number;
  family?: string;
  weight?: string | number;
  max?: number;
  min?: number;
  lines?: number;
  lead?: number;
  align?: "left" | "center" | "right";
  valign?: "top" | "middle" | "bottom";
  fill?: Fill;
  upper?: boolean;
  track?: number;
}

export interface FitResult {
  size: number;
  top: number;
  bottom: number;
  lines: string[];
}

/**
 * Sets a title inside a box at the largest size that fits. Returns the size and the block's top and bottom
 * so a cover can hang rules from it.
 */
export function fit(c: Ctx, str: string, o: FitOptions): FitResult {
  str = String(str || "").trim();
  if (!str) return { size: 0, top: o.y, bottom: o.y, lines: [] };
  if (o.upper) str = str.toUpperCase();
  const words = str.split(/\s+/), family = o.family || '"Segoe UI", sans-serif', weight = o.weight || 700;
  const lead = o.lead || 1.05, maxLines = o.lines || 3, min = o.min || 3;
  let size = o.max || 20, lines: string[];
  c.save();
  for (;;) {
    setFont(c, weight, size, family);
    track(c, o.track || 0, size);
    lines = wrap(c, words, o.w);
    let wide = 0;
    for (let i = 0; i < lines.length; i++) wide = Math.max(wide, c.measureText(lines[i]).width);
    if ((lines.length <= maxLines && lines.length * size * lead <= o.h && wide <= o.w) || size <= min) break;
    size *= 0.94;
  }
  if (lines.length > maxLines) {
    lines = lines.slice(0, maxLines);
    lines[maxLines - 1] += "...";
  }
  const block = lines.length * size * lead;
  const top = o.valign === "bottom" ? o.y + o.h - block : o.valign === "middle" ? o.y + (o.h - block) / 2 : o.y;
  c.fillStyle = o.fill || "#000";
  c.textBaseline = "alphabetic";
  c.textAlign = o.align || "left";
  const x = o.align === "center" ? o.x + o.w / 2 : o.align === "right" ? o.x + o.w : o.x;
  for (let l = 0; l < lines.length; l++) c.fillText(lines[l], x, top + size * 0.82 + l * size * lead, o.w * 1.02);
  c.restore();
  return { size, top, bottom: top + block, lines };
}

export function text(
  c: Ctx,
  str: string,
  x: number,
  y: number,
  weight: string | number,
  size: number,
  family: string,
  col: Fill,
  align?: CanvasTextAlign,
  tr?: number,
): void {
  c.save();
  setFont(c, weight, size, family);
  track(c, tr || 0, size);
  c.fillStyle = col;
  c.textAlign = align || "left";
  c.textBaseline = "alphabetic";
  c.fillText(str, x, y);
  c.restore();
}

// ---- Registry ----

const UNTITLED = "Untitled";

/** Builds a type from its covers; each paint draws in the 100 unit box. */
export function defineType(typeId: string, covers: CoverDef[]): CoverType {
  return {
    id: typeId,
    covers: covers.map(([name, label, paint]) => {
      const id = typeId + "-" + name;
      return {
        id,
        name: label,
        draw(ctx: Ctx, size: number, opts: DrawOptions = {}) {
          const seeded = opts.seed != null && opts.seed !== "";
          const v = rng(hash(id + "|" + (seeded ? opts.seed : "plain")));
          const drift = seeded ? (v() - 0.5) * 22 : 0;
          const k: CoverContext = {
            r: rng(hash(id)),
            v,
            seeded,
            size,
            px: 100 / size,
            title: opts.title ? String(opts.title) : "",
            untitled: opts.untitled || UNTITLED,
            s: (amt) => (seeded ? (v() - 0.5) * 2 * amt : 0),
            p: (cols) => cols.map((col) => hue(col, drift)),
          };
          ctx.save();
          ctx.beginPath();
          ctx.rect(0, 0, size, size);
          ctx.clip();
          ctx.scale(size / 100, size / 100);
          ctx.lineCap = "butt";
          ctx.lineJoin = "miter";
          ctx.globalAlpha = 1;
          ctx.globalCompositeOperation = "source-over";
          paint(ctx, k);
          ctx.restore();
        },
      };
    }),
  };
}

export const FONT = {
  ui: '"Segoe UI", sans-serif',
  din: 'Bahnschrift, "Segoe UI", sans-serif',
  black: '"Arial Black", "Segoe UI Black", "Segoe UI", sans-serif',
  impact: 'Impact, "Arial Black", sans-serif',
  serif: 'Georgia, "Times New Roman", serif',
  didone: '"Sitka Display", "Sitka Text", Constantia, Georgia, serif',
  slab: '"Courier New", Consolas, monospace',
  mono: 'Consolas, "Cascadia Mono", "Courier New", monospace',
  hand: '"Segoe Print", "Ink Free", "Comic Sans MS", cursive',
  marker: '"Ink Free", "Segoe Print", cursive',
  script: '"Segoe Script", "Segoe Print", cursive',
  franklin: '"Franklin Gothic Medium", "Segoe UI", sans-serif',
};
