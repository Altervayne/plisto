/*
 * The broken wall behind Shatter's panel, drawn as thick slabs over the buried mural. Every slab is a prism seen a
 * little from below and to the right: its face is an affine picture of the wall's own surface, its broken sides hang
 * below the edges turned down and right, and it shades what lies under it from the family's light at the upper left.
 *
 * The slab faces and the mural are painted once per stage, theme, cover and track. A frame only moves them, on the GPU
 * (wallGl.ts); the canvas drawing here is the still picture of an old wall as a new one dissolves in.
 */

// -- Local Imports --
import { crackLine, fractureSteps, planHubs, recessOf } from "./fracture";
import { buildMural } from "./mural";
import { mixPaints } from "./paints";
import { keepOf, poseOf, weighSteps } from "./slabs";
import { TAU, dRect, grow, mixRgb, offscreen, rgb, rng, tones } from "../shared/concrete";

// -- Type Imports --
import type { Pt } from "./blow";
import type { Hub } from "./fracture";
import type { Stage } from "./mural";
import type { Pose, Slab } from "./slabs";
import type { Ctx2D, Scratch } from "../shared/concrete";
import type { CoverGrid } from "../shared/coverPlay";
import type { VisRect } from "../../../../../visRuntime/protocol";

export interface WallSpec extends Stage {
  tile: VisRect;
  // The words and the controls.
  words: VisRect[];
  corner: boolean;
  seed: number;
}

/** A broken bar standing out of a slab's side: its root, its end, both from the slab's centre. */
interface Stub {
  a: Pt;
  b: Pt;
}

export interface Wall {
  st: WallSpec;
  slabs: Slab[];
  hubs: Hub[];
  stubs: Map<Slab, Stub[]>;
  mural: OffscreenCanvas;
  faces: OffscreenCanvas;
  grit: CanvasPattern | string;
  // The broken section as a tile, the source of `grit`.
  section: OffscreenCanvas;
  // The thickness of the casting, px.
  thick: number;
}

// How far the face of a slab shifts for each px it stands off the wall: up and to the left.
export const KX = 0.36;
export const KY = 0.52;
// How far a shadow falls for each px of height: down and to the right.
export const LX = 0.62;
export const LY = 0.84;

/** The broken section of the casting: grey paste, split stones and the holes others left. */
function buildSection(scratch: Scratch, c: Ctx2D, st: Stage): { section: OffscreenCanvas; grit: CanvasPattern | string } {
  const n = 220;
  const [cv, x] = offscreen(scratch, n, n, 1);
  const r = rng(29);
  const paste = st.light ? [140, 136, 130] : [84, 82, 82];
  x.fillStyle = rgb(paste);
  x.fillRect(0, 0, n, n);
  const stones = st.light
    ? [[176, 168, 154], [112, 108, 106], [150, 132, 114], [92, 94, 100]]
    : [[124, 119, 112], [58, 58, 62], [104, 90, 78], [44, 46, 52]];
  for (let i = 0; i < 900; i++) {
    x.fillStyle = r() > 0.5 ? `rgba(0, 0, 0, ${0.3 * r()})` : `rgba(255, 255, 255, ${0.16 * r()})`;
    x.fillRect(r() * n, r() * n, 1 + r() * 1.4, 1 + r() * 1.2);
  }
  for (let i = 0; i < 150; i++) {
    const px = r() * n;
    const py = r() * n;
    const q = 1.6 + 5.4 * r() * r();
    const k = 5 + Math.floor(r() * 4);
    const pts: Pt[] = Array.from({ length: k }, (_, j) => {
      const a = ((j + 0.5 * r()) / k) * TAU;
      const d = q * (0.7 + 0.4 * r());
      return [px + Math.cos(a) * d, py + Math.sin(a) * d * 0.8];
    });
    // Drawn on every side it runs over, so the tile repeats without a cut stone.
    for (const ox of [-n, 0, n]) {
      for (const oy of [-n, 0, n]) {
        if (px + ox < -9 || px + ox > n + 9 || py + oy < -9 || py + oy > n + 9) continue;
        x.save();
        x.translate(ox, oy);
        path(x, pts, 1, 1.2);
        x.fillStyle = "rgba(0, 0, 0, 0.5)";
        x.fill();
        path(x, pts);
        x.fillStyle = rgb(stones[i % stones.length]);
        x.fill();
        x.restore();
      }
    }
  }
  return { section: cv, grit: c.createPattern(cv, "repeat") ?? rgb(paste) };
}

function path(c: Ctx2D, pts: Pt[], ox = 0, oy = 0) {
  c.beginPath();
  addPath(c, pts, ox, oy);
}

function addPath(c: Ctx2D, pts: Pt[], ox = 0, oy = 0) {
  pts.forEach((q, i) => (i ? c.lineTo(q[0] + ox, q[1] + oy) : c.moveTo(q[0] + ox, q[1] + oy)));
  c.closePath();
}

const signed = (p: Pt[]) => p.reduce((s, q, i) => s + q[0] * p[(i + 1) % p.length][1] - p[(i + 1) % p.length][0] * q[1], 0);

/** The formwork's own marks, cast before the wall broke, so they jump where a slab has shifted. */
function formwork(c: Ctx2D, st: WallSpec) {
  const { w: W, h: H, s, light } = st;
  const pw = 236 * s;
  const ph = 158 * s;
  const words = st.words.map((q) => grow(q, 12));
  const clear = (x: number, y: number) => words.every((q) => dRect(x, y, q) > 0);
  const dark = `rgba(0, 0, 0, ${light ? 0.32 : 0.5})`;
  const lit = `rgba(255, 255, 255, ${light ? 0.42 : 0.1})`;
  let row = 0;
  for (let y = -40 * s; y < H + ph; y += ph, row++) {
    c.fillStyle = dark;
    c.fillRect(0, y, W, 1.8 * s);
    c.fillStyle = lit;
    c.fillRect(0, y + 1.8 * s, W, 1);
    for (let x = (row % 2 ? -pw * 0.5 : 0) - 20 * s; x < W + pw; x += pw) {
      c.fillStyle = dark;
      c.fillRect(x, y, 1.8 * s, ph);
      c.fillStyle = lit;
      c.fillRect(x + 1.8 * s, y, 1, ph);
      for (const [u, v] of [[0.2, 0.26], [0.8, 0.26], [0.2, 0.74], [0.8, 0.74]]) {
        const px = x + pw * u;
        const py = y + ph * v;
        if (!clear(px, py)) continue;
        // A tie cone: its upper rim shades the cup, its lower one is lit, the cut tie sits at the bottom.
        const q = 6.2 * s;
        c.fillStyle = light ? "rgb(96, 96, 98)" : "rgb(17, 17, 20)";
        c.beginPath();
        c.arc(px, py, q, 0, TAU);
        c.fill();
        c.fillStyle = light ? "rgb(132, 130, 126)" : "rgb(38, 38, 41)";
        c.beginPath();
        c.arc(px + q * 0.24, py + q * 0.3, q * 0.62, 0, TAU);
        c.fill();
        c.fillStyle = "rgb(74, 50, 36)";
        c.beginPath();
        c.arc(px + q * 0.1, py + q * 0.12, q * 0.24, 0, TAU);
        c.fill();
        c.strokeStyle = `rgba(255, 255, 255, ${light ? 0.65 : 0.26})`;
        c.lineWidth = 1.1 * s;
        c.beginPath();
        c.arc(px, py, q + 0.4, 0.1, 1.9);
        c.stroke();
      }
    }
  }
}

/** The surface up close: cement grain, sand, blow holes, scrapes and a bloom of lime, laid over the whole casting. */
function surface(c: Ctx2D, scratch: Scratch, st: WallSpec) {
  const n = 256;
  const [cv, x] = offscreen(scratch, n, n, 1);
  const r = rng(83);
  for (let i = 0; i < 9000; i++) {
    x.fillStyle = r() > 0.52 ? `rgba(0, 0, 0, ${0.05 + 0.17 * r()})` : `rgba(255, 252, 244, ${(st.light ? 0.2 : 0.075) * r()})`;
    x.fillRect(Math.floor(r() * n), Math.floor(r() * n), 1 + Math.floor(r() * 1.6), 1);
  }
  const grain = c.createPattern(cv, "repeat");
  if (grain) {
    c.save();
    // One texel a device pixel, so the grain stays crisp.
    c.scale(1 / st.dpr, 1 / st.dpr);
    c.fillStyle = grain;
    c.fillRect(0, 0, st.w * st.dpr, st.h * st.dpr);
    c.restore();
  }
  const away = (px: number, py: number, m: number) => st.words.every((q) => dRect(px, py, q) > m);
  for (let i = 0; i < 520; i++) {
    const px = r() * st.w;
    const py = r() * st.h;
    const q = (0.7 + 2.1 * r() * r()) * st.s;
    if (!away(px, py, 10)) continue;
    c.fillStyle = `rgba(0, 0, 0, ${st.light ? 0.5 : 0.62})`;
    c.beginPath();
    c.ellipse(px, py, q * 1.2, q, 0, 0, TAU);
    c.fill();
    c.fillStyle = `rgba(255, 255, 255, ${st.light ? 0.5 : 0.13})`;
    c.fillRect(px - q * 0.2, py + q, q * 1.2, 0.8);
  }
  for (let i = 0; i < 90; i++) {
    const px = r() * st.w;
    const py = r() * st.h;
    if (!away(px, py, 60 * st.s)) continue;
    const a = -0.5 + (r() - 0.5) * 0.8;
    c.strokeStyle = `rgba(255, 252, 244, ${(st.light ? 0.34 : 0.12) * (0.4 + r())})`;
    c.lineWidth = 0.7 + 0.7 * r();
    for (let k = 0; k < 4; k++) {
      const l = (10 + 40 * r()) * st.s;
      const oy = k * 2.6 * st.s + r() * 2;
      c.beginPath();
      c.moveTo(px + r() * 9, py + oy);
      c.lineTo(px + Math.cos(a) * l, py + oy + Math.sin(a) * l);
      c.stroke();
    }
  }
}

/** Breaks the rim of one slab: a spalled lip of bare section along every edge, wide and narrow by turns. */
function breakRim(c: Ctx2D, b: Slab, st: WallSpec, grit: CanvasPattern | string, r: () => number) {
  const p = b.poly;
  const n = p.length;
  const wind = signed(p) > 0 ? 1 : -1;
  const s = st.s;
  let wide = 3;
  let spall = 0;
  let deep = 0;
  const inner = p.map((q, i): Pt => {
    const u = p[(i + n - 1) % n];
    const v = p[(i + 1) % n];
    const tx = v[0] - u[0];
    const ty = v[1] - u[1];
    const l = Math.hypot(tx, ty) || 1;
    // The lip swells and dies along the edge, with a deep spall now and then.
    wide = Math.max(1, Math.min(6.5, wide + (r() - 0.5) * 3.2));
    // A spall runs over a few grains of the edge and is deepest in its middle.
    if (spall <= 0 && r() < 0.06) {
      spall = 4 + Math.floor(3 * r());
      deep = 6 + 9 * r();
    }
    const d = (spall > 0 ? wide * 0.6 + deep * (0.45 + 0.55 * r()) * (spall === 1 ? 0.4 : 1) : wide) * s * (b.held ? 0.7 : 1);
    spall--;
    return [q[0] + (-ty / l) * d * wind, q[1] + (tx / l) * d * wind];
  });
  for (let i = 0; i < n; i++) {
    const j = (i + 1) % n;
    const ex = p[j][0] - p[i][0];
    const ey = p[j][1] - p[i][1];
    const l = Math.hypot(ex, ey) || 1;
    // Outward normal against the light: 1 faces the upper left, -1 the lower right.
    const f = (-(ey / l) * 0.6 + (ex / l) * 0.8) * wind;
    path(c, [p[i], p[j], inner[j], inner[i]]);
    c.fillStyle = grit;
    c.fill();
    c.fillStyle = f > 0 ? `rgba(255, 250, 238, ${(st.light ? 0.5 : 0.24) * f})` : `rgba(0, 0, 0, ${-f * 0.55})`;
    c.fill();
  }
  path(c, inner);
  c.lineWidth = Math.max(0.8, 0.9 * s);
  c.strokeStyle = st.light ? "rgba(40, 36, 32, 0.32)" : "rgba(0, 0, 0, 0.34)";
  c.stroke();
}

/** A crack that never broke through: it runs in from the rim and thins out. */
function hairline(c: Ctx2D, b: Slab, st: WallSpec, r: () => number) {
  const k = Math.floor(r() * b.poly.length);
  const a = b.poly[k];
  const reach = 0.35 + 0.5 * r();
  const to: Pt = [a[0] + (b.c[0] - a[0]) * reach + (r() - 0.5) * 50 * st.s, a[1] + (b.c[1] - a[1]) * reach + (r() - 0.5) * 50 * st.s];
  const line = crackLine(a, to, st.s, r, 0.9);
  if (line.some((q) => st.words.some((w) => dRect(q[0], q[1], w) < 14))) return;
  const branch = line.length > 8 ? crackLine(line[Math.floor(line.length * 0.5)], [to[0] + (r() - 0.5) * 90 * st.s, to[1] + (r() - 0.5) * 90 * st.s], st.s, r, 0.8) : [];
  for (const run of [line, branch]) {
    for (let i = 1; i < run.length; i++) {
      const w = (run === line ? 2.6 : 1.4) * st.s * (1 - i / run.length) + 0.5;
      c.lineWidth = w;
      c.strokeStyle = `rgba(255, 255, 255, ${st.light ? 0.4 : 0.1})`;
      c.beginPath();
      c.moveTo(run[i - 1][0] + w * 0.7, run[i - 1][1] + w * 0.8);
      c.lineTo(run[i][0] + w * 0.7, run[i][1] + w * 0.8);
      c.stroke();
      c.strokeStyle = `rgba(0, 0, 0, ${st.light ? 0.62 : 0.85})`;
      c.beginPath();
      c.moveTo(run[i - 1][0], run[i - 1][1]);
      c.lineTo(run[i][0], run[i][1]);
      c.stroke();
    }
  }
}

/** Builds the broken wall. Yields between steps so no frame carries more than one of them. */
export function* buildBroken(scratch: Scratch, ctx: Ctx2D, st: WallSpec, cast: OffscreenCanvas, cells: CoverGrid): Generator<void, Wall> {
  const r = rng(st.seed);
  const keep = keepOf(st.words);
  const hubs = planHubs(st.w, st.h, st.tile, keep, st.corner);
  const plan = { w: st.w, h: st.h, s: st.s, tile: st.tile, hole: recessOf(st.tile, keep), keep, hubs };
  yield;
  const polys = yield* fractureSteps(plan, r);
  yield;
  const slabs = yield* weighSteps(polys, plan, r);
  const thick = 30 * st.s;
  yield;
  const paints = mixPaints(cells);
  yield;
  const mural = yield* buildMural(scratch, st, paints, hubs, thick, st.seed);
  yield;
  const { section, grit } = buildSection(scratch, ctx, st);
  yield;
  const [faces, c] = offscreen(scratch, st.w, st.h, st.dpr);
  c.drawImage(cast, 0, 0, st.w, st.h);
  yield;
  formwork(c, st);
  yield;
  surface(c, scratch, st);
  yield;
  let n = 0;
  for (const b of slabs) {
    if (b.gone) continue;
    c.save();
    path(c, b.poly);
    c.clip();
    // Each slab weathered on its own since it broke, so neighbours part in tone.
    const tone = b.held ? 0 : (r() - 0.45) * 0.3;
    c.fillStyle = tone > 0 ? `rgba(255, 250, 240, ${tone * (st.light ? 0.9 : 0.5)})` : `rgba(0, 0, 0, ${-tone})`;
    c.fillRect(b.bb[0], b.bb[1], b.bb[2], b.bb[3]);
    if (b.held && !st.light) {
      c.fillStyle = "rgba(0, 0, 0, 0.26)";
      c.fillRect(b.bb[0], b.bb[1], b.bb[2], b.bb[3]);
    }
    if (!b.held || r() < 0.5) hairline(c, b, st, r);
    if (b.m > 1.2) hairline(c, b, st, r);
    breakRim(c, b, st, grit, r);
    c.restore();
    if (++n % 8 === 0) yield;
  }
  const stubs = new Map<Slab, Stub[]>();
  for (const b of slabs) {
    if (b.gone || b.held) continue;
    const near = hubs.some((g) => Math.hypot(b.c[0] - g.x, b.c[1] - g.y) < Math.max(g.long, g.wide));
    if (!near) continue;
    const list: Stub[] = [];
    const wind = signed(b.poly) > 0 ? 1 : -1;
    for (let i = 0; i < b.poly.length; i++) {
      const u = b.poly[i];
      const v = b.poly[(i + 1) % b.poly.length];
      const nx = (v[1] - u[1]) * wind;
      const ny = -(v[0] - u[0]) * wind;
      if (nx * KX + ny * KY <= 0 || r() > 0.035) continue;
      const l = Math.hypot(nx, ny) || 1;
      const out = (8 + 26 * r() * r()) * st.s;
      const turn = (r() - 0.5) * 0.9;
      const a: Pt = [(u[0] + v[0]) / 2 - b.c[0], (u[1] + v[1]) / 2 - b.c[1]];
      list.push({ a, b: [a[0] + (nx / l - turn * (ny / l)) * out, a[1] + (ny / l + turn * (nx / l)) * out] });
    }
    if (list.length) stubs.set(b, list);
  }
  return { st, slabs, hubs, stubs, mural, faces, grit, section, thick };
}

export interface Placed {
  b: Slab;
  p: Pose;
  // The face's outline and the outline of the slab's foot, on screen.
  top: Pt[];
  foot: Pt[];
  z: number;
  // The affine that carries wall px to the screen.
  m: [number, number, number, number, number, number];
}

export function place(b: Slab, wall: Pick<Wall, "st" | "thick">): Placed {
  const p = poseOf(b, wall.st.s);
  const T = wall.thick;
  const ca = Math.cos(p.a);
  const sa = Math.sin(p.a);
  const z = p.z * T;
  // The face stays in the wall's plane: its height shows in the shadow it throws, never as a shift over a neighbour.
  const ox = b.c[0] + p.x;
  const oy = b.c[1] + p.y;
  const top = b.poly.map((q): Pt => {
    const lx = q[0] - b.c[0];
    const ly = q[1] - b.c[1];
    return [ox + ca * lx - sa * ly, oy + sa * lx + ca * ly];
  });
  const fx = KX * T;
  const fy = KY * T;
  return { b, p, top, foot: top.map((q): Pt => [q[0] + fx, q[1] + fy]), z, m: [ca, sa, -sa, ca, ox - ca * b.c[0] + sa * b.c[1], oy - sa * b.c[0] - ca * b.c[1]] };
}

/** Draws what of a slab lies under the faces: its shadow, its broken sides and its bars. */
function drawUnder(c: Ctx2D, q: Placed, wall: Wall) {
  const { st, thick: T, grit } = wall;
  const { b, top, foot, z } = q;
  const { light, s } = st;
  const lift = Math.max(0, z);
  if (lift > 0.8) {
    // Two steps of penumbra; the edge stays hard, as under one lamp.
    c.fillStyle = `rgba(0, 0, 0, ${light ? 0.11 : 0.19})`;
    for (const k of [1.1, 1.03, 0.96, 0.89]) {
      path(c, top, (LX + KX) * lift * k, (LY + KY) * lift * k);
      c.fill();
    }
  }
  const wind = signed(top) > 0 ? 1 : -1;
  c.save();
  c.translate(top[0][0], top[0][1]);
  const [x0, y0] = top[0];
  for (let i = 0; i < top.length; i++) {
    const j = (i + 1) % top.length;
    const nx = (top[j][1] - top[i][1]) * wind;
    const ny = -(top[j][0] - top[i][0]) * wind;
    if (nx * KX + ny * KY <= 0) continue;
    const l = Math.hypot(nx, ny) || 1;
    path(c, [top[i], top[j], foot[j], foot[i]], -x0, -y0);
    c.fillStyle = grit;
    c.fill();
    // Sides turned down are the darkest, sides turned right catch what comes off the floor.
    c.fillStyle = `rgba(0, 0, 0, ${(light ? 0.14 : 0.2) + 0.4 * Math.max(0, ny / l)})`;
    c.fill();
  }
  c.restore();
  // The foot of the sides sinks into shade.
  c.lineWidth = T * 0.3;
  c.save();
  path(c, foot);
  c.clip();
  c.strokeStyle = "rgba(0, 0, 0, 0.3)";
  path(c, foot);
  c.stroke();
  c.restore();
  const bars = wall.stubs.get(b);
  if (bars) {
    const at = (v: Pt): Pt => [q.m[0] * (v[0] + b.c[0]) + q.m[2] * (v[1] + b.c[1]) + q.m[4] + KX * T * 0.5, q.m[1] * (v[0] + b.c[0]) + q.m[3] * (v[1] + b.c[1]) + q.m[5] + KY * T * 0.5];
    c.lineCap = "butt";
    for (const bar of bars) {
      const u = at(bar.a);
      const v = at(bar.b);
      for (const [w, col, o] of [[6, "rgba(0, 0, 0, 0.45)", 7], [6, "rgb(44, 32, 26)", 0], [3.6, light ? "rgb(112, 88, 70)" : "rgb(82, 66, 54)", -0.7]] as [number, string, number][]) {
        c.lineWidth = w * s;
        c.strokeStyle = col;
        c.beginPath();
        c.moveTo(u[0] + o * s, u[1] + o * s);
        c.lineTo(v[0] + o * s, v[1] + o * s);
        c.stroke();
      }
    }
  }
}

/** Draws the face of a slab and its rim. */
function drawFace(c: Ctx2D, q: Placed, wall: Wall) {
  const { st } = wall;
  const { b, top } = q;
  const { light } = st;
  c.save();
  path(c, top);
  c.clip();
  c.transform(...q.m);
  const [bx, by, bw, bh] = b.bb;
  const x1 = Math.max(0, bx - 1);
  const y1 = Math.max(0, by - 1);
  const w1 = Math.min(st.w, bx + bw + 1) - x1;
  const h1 = Math.min(st.h, by + bh + 1) - y1;
  // What a slab hides past the stage edge is bare casting.
  c.fillStyle = rgb(mixRgb(tones(light).face, tones(light).shade, light ? 0 : 0.4));
  c.fillRect(bx, by, bw, bh);
  if (w1 > 0 && h1 > 0) c.drawImage(wall.faces, x1 * st.dpr, y1 * st.dpr, w1 * st.dpr, h1 * st.dpr, x1, y1, w1, h1);
  // A face that leans toward the light is lighter, one that leans away darker.
  const sh = q.p.lean * 0.9;
  c.fillStyle = sh > 0 ? `rgba(255, 250, 238, ${Math.min(0.3, sh * (light ? 0.8 : 0.5))})` : `rgba(0, 0, 0, ${Math.min(0.5, -sh)})`;
  c.fillRect(bx, by, bw, bh);
  c.restore();
  path(c, top);
  c.lineWidth = 1;
  c.strokeStyle = light ? "rgba(30, 28, 26, 0.3)" : "rgba(0, 0, 0, 0.42)";
  c.stroke();
}

/** Draws the wall as it stands now: the mural, the depth of every slab, then the faces, which never overlap. */
export function drawBroken(c: Ctx2D, wall: Wall) {
  const { st, thick: T } = wall;
  c.drawImage(wall.mural, 0, 0, st.w, st.h);
  const all = wall.slabs.filter((b) => !b.gone).map((b) => place(b, wall));
  // One flat shadow of the whole wall on the mural, so two slabs never shade it twice.
  for (const [k, a] of [[1.1, st.light ? 0.2 : 0.3], [0.86, st.light ? 0.32 : 0.46]]) {
    c.beginPath();
    for (const q of all) {
      const h = (T + Math.max(-T * 0.8, q.z)) * k;
      addPath(c, signed(q.top) > 0 ? q.top : q.top.slice().reverse(), (LX + KX) * h, (LY + KY) * h);
    }
    c.fillStyle = `rgba(0, 0, 0, ${a})`;
    c.fill("nonzero");
  }
  for (const q of all) drawUnder(c, q, wall);
  for (const q of all) drawFace(c, q, wall);
}

/** A point on the rim of a slab as it stands now, for the dust a jolt lets out. */
export function rimPoint(b: Slab, s: number, k: number): Pt {
  const p = poseOf(b, s);
  const q = b.poly[Math.floor(k * b.poly.length) % b.poly.length];
  return [q[0] + p.x, q[1] + p.y];
}

