/*
 * The Gear Train's gear sprites, drawn once per metal, tooth count, module, resolution and depth blur and kept in
 * a cache: a body that turns with the wheel and a sheen that stays with the light. The deep layers take a blurred
 * copy for their depth of field. Each frame only rotates and places the sprites.
 */

// -- Local Imports --
import { METALS, TAU, disc, screw } from "./shapes";

// -- Type Imports --
import type { Gear } from "./train";
import type { Ctx2D, MetalName } from "./shapes";

export interface GearSprite {
  body: OffscreenCanvas;
  sheen: OffscreenCanvas;
  half: number;
}

export type Scratch = (w: number, h: number) => OffscreenCanvas;

// A sprite is never wider than this many device pixels.
const MAX_SPRITE = 1500;
// Past this many sprites the cache starts over.
const MAX_SPRITES = 260;
const SHEEN_STOPS: [number, number][] = [
  [0, 0.95],
  [0.045, 0.25],
  [0.1, 0],
  [0.2, 0],
  [0.26, 0.2],
  [0.32, 0],
  [0.42, 0],
  [0.5, 0.55],
  [0.58, 0],
  [0.7, 0],
  [0.76, 0.16],
  [0.82, 0],
  [0.9, 0],
  [0.955, 0.25],
  [1, 0.95],
];

/** An outline with a tooth centred on angle 0. */
function gearOutline(c: Ctx2D, N: number, rr: number, ra: number) {
  const p = TAU / N;
  c.beginPath();
  for (let i = 0; i < N; i++) {
    const a = i * p;
    const pts: [number, number][] = [
      [rr, a - 0.31 * p],
      [ra, a - 0.14 * p],
      [ra, a + 0.14 * p],
      [rr, a + 0.31 * p],
    ];
    for (let k = 0; k < 4; k++) {
      const x = Math.cos(pts[k][1]) * pts[k][0];
      const y = Math.sin(pts[k][1]) * pts[k][0];
      if (i === 0 && k === 0) c.moveTo(x, y);
      else c.lineTo(x, y);
    }
  }
  c.closePath();
}

/** The light's sheen across a wheel face: a fixed conic of bright lobes. */
export function sheenGradient(c: Ctx2D, x: number, y: number): CanvasGradient {
  const g = c.createConicGradient(-2.36, x, y);
  for (const [p, a] of SHEEN_STOPS) g.addColorStop(p, `rgba(255, 234, 190, ${a})`);
  return g;
}

/** The soft round shadow every part casts. */
export function shadowSprite(scratch: Scratch): OffscreenCanvas {
  const cv = scratch(128, 128);
  const c = cv.getContext("2d");
  if (!c) return cv;
  const g = c.createRadialGradient(64, 64, 0, 64, 64, 64);
  g.addColorStop(0, "rgba(0, 0, 0, 0.6)");
  g.addColorStop(0.78, "rgba(0, 0, 0, 0.55)");
  g.addColorStop(1, "rgba(0, 0, 0, 0)");
  c.fillStyle = g;
  c.fillRect(0, 0, 128, 128);
  return cv;
}

export function createSpriteCache(scratch: Scratch) {
  const sprites = new Map<string, GearSprite>();

  const blank = (half: number, res: number): [OffscreenCanvas, Ctx2D] => {
    const side = Math.max(2, Math.ceil(2 * half * res));
    const cv = scratch(side, side);
    const c = cv.getContext("2d");
    if (!c) throw new Error("2d context unavailable");
    const k = cv.width / (2 * half);
    c.setTransform(k, 0, 0, k, cv.width / 2, cv.width / 2);
    return [cv, c];
  };

  // Depth of field: a soft copy for the layers behind the focal plane.
  const soften = (src: OffscreenCanvas, blur: number, res: number) => {
    if (!blur) return src;
    const out = scratch(src.width, src.height);
    const oc = out.getContext("2d");
    if (!oc) return src;
    oc.filter = `blur(${(blur * res).toFixed(2)}px)`;
    oc.drawImage(src, 0, 0);
    return out;
  };

  /** The sprite for a gear; `bore` > 0 cuts the ring round the cover. */
  function sprite(metal: MetalName, N: number, mu: number, resIn: number, bore: number, blur: number): GearSprite {
    const id = `${metal}:${N}:${mu.toFixed(2)}:${resIn.toFixed(2)}:${bore ? bore.toFixed(1) : 0}:${blur}`;
    const hit = sprites.get(id);
    if (hit) return hit;
    if (sprites.size > MAX_SPRITES) sprites.clear();
    const M = METALS[metal];
    const r = N * mu;
    const ra = r + 2 * mu;
    const rr = r - 2.5 * mu;
    const half = Math.ceil(ra + 2);
    const res = Math.min(resIn, MAX_SPRITE / (2 * half));
    const [body, c] = blank(half, res);
    const [sheen, sc] = blank(half, res);
    const rb = Math.max(4.2, 0.2 * rr);
    const rw = rb + Math.max(2, 0.07 * rr);
    const ri = rr - Math.max(2.2 * mu, 0.13 * rr);
    const spoked = !bore && N >= 16 && ri - rw > 6;
    const rj = bore ? 0 : Math.max(1.8, Math.min(rb * 0.55, 7));

    gearOutline(c, N, rr, ra);
    const g = c.createRadialGradient(0, 0, bore || 0, 0, 0, ra);
    if (bore) {
      const q = (v: number) => (v - bore) / (ra - bore);
      g.addColorStop(0, M.mid);
      g.addColorStop(q(bore + 4), M.hi);
      g.addColorStop(q((bore + rr) / 2), M.mid);
      g.addColorStop(q(rr - 3), M.lo);
      g.addColorStop(q(rr), M.hi);
      g.addColorStop(1, M.mid);
    } else if (spoked) {
      g.addColorStop(0, M.hi);
      g.addColorStop(0.24, M.mid);
      g.addColorStop(Math.max(0.26, ri / ra - 0.03), M.lo);
      g.addColorStop(ri / ra, M.mid);
      g.addColorStop((ri + rr) / 2 / ra, M.hi);
      g.addColorStop(rr / ra, M.mid);
      g.addColorStop(1, M.mid);
    } else {
      g.addColorStop(0, M.hi);
      g.addColorStop(0.5, M.mid);
      g.addColorStop(rr / ra, M.lo);
      g.addColorStop(1, M.mid);
    }
    c.fillStyle = g;
    c.fill();
    c.lineJoin = "round";
    c.lineWidth = 1.1;
    c.strokeStyle = M.edge;
    c.stroke();

    // Lathe rings.
    c.lineWidth = 0.7;
    for (let q = (bore || rb) + 2, i = 0; q < rr - 1; q += 2.4, i++) {
      c.strokeStyle = i % 2 ? "rgba(255, 255, 255, 0.07)" : "rgba(0, 0, 0, 0.09)";
      disc(c, 0, 0, q);
      c.stroke();
    }
    c.lineWidth = 1;
    c.strokeStyle = "rgba(0, 0, 0, 0.4)";
    disc(c, 0, 0, rr);
    c.stroke();
    c.strokeStyle = "rgba(255, 244, 214, 0.45)";
    disc(c, 0, 0, rr - 1.4);
    c.stroke();

    if (spoked) {
      const n = N >= 42 ? 6 : N >= 24 ? 5 : 4;
      const ws = Math.max(2.2, 0.075 * rr);
      const di = Math.asin(Math.min(0.9, ws / ri));
      const db = Math.asin(Math.min(0.9, ws / rw));
      const windows = () => {
        c.beginPath();
        for (let i = 0; i < n; i++) {
          const a0 = (i * TAU) / n;
          const a1 = ((i + 1) * TAU) / n;
          c.moveTo(Math.cos(a0 + di) * ri, Math.sin(a0 + di) * ri);
          c.arc(0, 0, ri, a0 + di, a1 - di);
          c.lineTo(Math.cos(a1 - db) * rw, Math.sin(a1 - db) * rw);
          c.arc(0, 0, rw, a1 - db, a0 + db, true);
          c.closePath();
        }
      };
      windows();
      c.lineWidth = 4.2;
      c.strokeStyle = "rgba(255, 240, 205, 0.35)";
      c.stroke();
      c.lineWidth = 2.2;
      c.strokeStyle = M.edge;
      c.stroke();
      c.globalCompositeOperation = "destination-out";
      c.fillStyle = "#000";
      c.fill();
      c.globalCompositeOperation = "source-over";
    }

    if (bore) {
      c.globalCompositeOperation = "destination-out";
      disc(c, 0, 0, bore);
      c.fillStyle = "#000";
      c.fill();
      c.globalCompositeOperation = "source-over";
      c.lineWidth = 1.6;
      c.strokeStyle = M.edge;
      disc(c, 0, 0, bore + 0.6);
      c.stroke();
      c.lineWidth = 1.2;
      c.strokeStyle = "rgba(255, 244, 214, 0.7)";
      disc(c, 0, 0, bore + 2.2);
      c.stroke();
      // Engraved minute marks and six blued screws.
      const m0 = bore + (rr - bore) * 0.3;
      const m1 = bore + (rr - bore) * 0.62;
      c.strokeStyle = "rgba(40, 24, 6, 0.75)";
      for (let i = 0; i < 60; i++) {
        const a = (i * TAU) / 60;
        const long = i % 5 === 0;
        const q0 = long ? m0 : (m0 + m1) / 2;
        c.lineWidth = long ? 1.8 : 1;
        c.beginPath();
        c.moveTo(Math.cos(a) * q0, Math.sin(a) * q0);
        c.lineTo(Math.cos(a) * m1, Math.sin(a) * m1);
        c.stroke();
      }
      const sr = Math.max(3, (rr - bore) * 0.14);
      const sq = bore + (rr - bore) * 0.8;
      for (let i = 0; i < 6; i++) {
        const a = (i * TAU) / 6 + 0.26;
        c.save();
        c.translate(Math.cos(a) * sq, Math.sin(a) * sq);
        screw(c, sr, a * 3);
        c.restore();
      }
    } else {
      // Boss, then a ruby in a chaton (wheels) or a blued screw (pinions).
      const bg = c.createRadialGradient(-rb * 0.3, -rb * 0.3, 0, 0, 0, rb);
      bg.addColorStop(0, M.hi);
      bg.addColorStop(1, M.mid);
      disc(c, 0, 0, rb);
      c.fillStyle = bg;
      c.fill();
      c.lineWidth = 0.9;
      c.strokeStyle = M.edge;
      c.stroke();
      if (metal === "steel") screw(c, rj, 0.6);
      else {
        disc(c, 0, 0, rj + 1.1);
        c.fillStyle = "#e9c873";
        c.fill();
        c.strokeStyle = "#5a3d14";
        c.lineWidth = 0.6;
        c.stroke();
        const jg = c.createRadialGradient(-rj * 0.35, -rj * 0.35, 0, 0, 0, rj);
        jg.addColorStop(0, "#ff9fb4");
        jg.addColorStop(0.45, "#c81d4c");
        jg.addColorStop(1, "#4d0a1f");
        disc(c, 0, 0, rj);
        c.fillStyle = jg;
        c.fill();
        disc(c, -rj * 0.35, -rj * 0.35, Math.max(0.5, rj * 0.2));
        c.fillStyle = "rgba(255, 255, 255, 0.85)";
        c.fill();
      }
    }

    // Sheen: only on faces that are solid at every angle.
    sc.fillStyle = sheenGradient(sc, 0, 0);
    sc.beginPath();
    if (bore) {
      sc.arc(0, 0, rr - 0.5, 0, TAU);
      sc.arc(0, 0, bore + 2, 0, TAU, true);
    } else if (spoked) {
      sc.arc(0, 0, rr - 0.5, 0, TAU);
      sc.arc(0, 0, ri + 0.5, 0, TAU, true);
      sc.moveTo(rb, 0);
      sc.arc(0, 0, rb, 0, TAU);
      sc.moveTo(rj + 1.2, 0);
      sc.arc(0, 0, rj + 1.2, 0, TAU, true);
    } else {
      sc.arc(0, 0, rr - 0.5, 0, TAU);
      sc.arc(0, 0, rj + 1.4, 0, TAU, true);
    }
    sc.fill("evenodd");

    const s: GearSprite = { body: soften(body, blur, res), sheen: soften(sheen, blur, res), half };
    sprites.set(id, s);
    return s;
  }

  return { sprite, clear: () => sprites.clear() };
}

export type SpriteCache = ReturnType<typeof createSpriteCache>;

/** How one layer of gears is drawn. */
export interface LayerLook {
  mu: number;
  res: number;
  shadowA: number;
  sheenA: number;
  // The root's bore, 0 for a layer with no ring.
  bore: number;
  blur: number;
}

/** Draws one layer: shadows, the turning bodies, then the fixed sheen added over them. Off-stage gears are skipped. */
export function drawGears(ctx: Ctx2D, cache: SpriteCache, shadow: OffscreenCanvas, gears: Gear[], look: LayerLook, W: number, H: number, dpr: number) {
  const vis: Gear[] = [];
  for (const g of gears) if (g.px + g.ra > -4 && g.px - g.ra < W + 4 && g.py + g.ra > -4 && g.py - g.ra < H + 4) vis.push(g);
  const spriteOf = (g: Gear) => cache.sprite(g.metal, g.N, look.mu, look.res, g.parent ? 0 : look.bore, look.blur);
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  if (look.shadowA > 0) {
    ctx.globalAlpha = look.shadowA;
    for (const g of vis) {
      const d = g.ra * 2.25;
      ctx.drawImage(shadow, g.px - d / 2 + 3 + g.ra * 0.05, g.py - d / 2 + 5 + g.ra * 0.07, d, d);
    }
  }
  ctx.globalAlpha = 1;
  for (const g of vis) {
    const s = spriteOf(g);
    const co = Math.cos(g.th) * dpr;
    const si = Math.sin(g.th) * dpr;
    ctx.setTransform(co, si, -si, co, g.px * dpr, g.py * dpr);
    ctx.drawImage(s.body, -s.half, -s.half, 2 * s.half, 2 * s.half);
  }
  if (look.sheenA > 0) {
    ctx.globalCompositeOperation = "lighter";
    for (const g of vis) {
      const s = spriteOf(g);
      ctx.globalAlpha = Math.min(1, look.sheenA * (g.outer ? 0.3 + 0.7 * g.c : 1));
      ctx.setTransform(dpr, 0, 0, dpr, g.px * dpr, g.py * dpr);
      ctx.drawImage(s.sheen, -s.half, -s.half, 2 * s.half, 2 * s.half);
    }
    ctx.globalCompositeOperation = "source-over";
  }
  ctx.globalAlpha = 1;
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
}
