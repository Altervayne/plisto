/*
 * What lies under Shatter's wall: a painted wall that was cast over. Two coats of mural in the cover's colours, the
 * upper a supergraphic of wide ribbons that turn corners across the whole wall, over an older one of large diamonds,
 * over plaster. Each coat has flaked in hard-edged chips, so its edge shows its thickness and the coat below. The
 * chisel keys cut to hold the casting, the cement film it left behind and the rebar mat lie on top.
 *
 * Built once per stage, theme, cover and track, as a job that yields between its steps.
 */

// -- Local Imports --
import { TAU, mixRgb, offscreen, rgb, rng } from "../shared/concrete";

// -- Type Imports --
import type { Pt } from "./blow";
import type { Hub } from "./fracture";
import type { Paints, Rgb } from "./paints";
import type { Ctx2D, Scratch } from "../shared/concrete";

export interface Stage {
  w: number;
  h: number;
  dpr: number;
  s: number;
  light: boolean;
}

type R = () => number;

/** The outline `off` px to the left of an open path, its corners mitred. */
export function offsetPath(p: Pt[], off: number): Pt[] {
  return p.map((q, i): Pt => {
    const n = (a: Pt, b: Pt): Pt => {
      const l = Math.hypot(b[0] - a[0], b[1] - a[1]) || 1;
      return [-(b[1] - a[1]) / l, (b[0] - a[0]) / l];
    };
    const a = i ? n(p[i - 1], q) : n(q, p[i + 1]);
    const b = i + 1 < p.length ? n(q, p[i + 1]) : a;
    const k = Math.max(0.35, 1 + a[0] * b[0] + a[1] * b[1]);
    return [q[0] + ((a[0] + b[0]) * off) / k, q[1] + ((a[1] + b[1]) * off) / k];
  });
}

function fillPoly(c: Ctx2D, pts: Pt[], fill: string) {
  c.beginPath();
  pts.forEach((q, i) => (i ? c.lineTo(q[0], q[1]) : c.moveTo(q[0], q[1])));
  c.closePath();
  c.fillStyle = fill;
  c.fill();
}

/** One ribbon: stripes of uneven width laid side by side along a path. */
function ribbon(c: Ctx2D, path: Pt[], widths: number[], cols: Rgb[]) {
  let o = -widths.reduce((a, b) => a + b, 0) / 2;
  widths.forEach((w, i) => {
    // Half a pixel of overlap, as a painter would, so no ground shows between two stripes.
    fillPoly(c, offsetPath(path, o).concat(offsetPath(path, o + w + 0.6).reverse()), rgb(cols[i % cols.length]));
    o += w;
  });
}

/** A hard-edged chip of paint: straight breaks around an uneven, slightly drawn-out blob. */
function chip(c: Ctx2D, x: number, y: number, rad: number, r: R) {
  const n = 7 + Math.floor(r() * 5 + rad * 0.16);
  const turn = r() * TAU;
  const thin = 0.4 + 0.6 * r();
  const ca = Math.cos(turn);
  const sa = Math.sin(turn);
  for (let i = 0; i < n; i++) {
    const a = ((i + (r() - 0.5) * 0.7) / n) * TAU;
    const q = rad * (0.5 + 0.7 * r());
    const px = Math.cos(a) * q;
    const py = Math.sin(a) * q * thin;
    if (i) c.lineTo(x + px * ca - py * sa, y + px * sa + py * ca);
    else c.moveTo(x + px * ca - py * sa, y + px * sa + py * ca);
  }
  c.closePath();
}

/** Knocks clusters of chips out of a coat: a few wide losses, their crumbled rims, and single flakes everywhere. */
function flake(c: Ctx2D, st: Stage, n: number, size: number, r: R) {
  c.save();
  c.globalCompositeOperation = "destination-out";
  c.fillStyle = "#000";
  for (let i = 0; i < n; i++) {
    const x = r() * st.w;
    const y = r() * st.h;
    const rad = size * st.s * (0.3 + 1.1 * r() * r());
    const lean = r() * TAU;
    c.beginPath();
    for (let k = 0; k < 16; k++) {
      const a = r() * TAU;
      const d = rad * (0.1 + 1.25 * Math.sqrt(r()));
      const q = rad * (k < 5 ? 0.34 + 0.4 * r() : 0.05 + 0.13 * r());
      const px = Math.cos(a) * d;
      const py = Math.sin(a) * d * 0.55;
      chip(c, x + px * Math.cos(lean) - py * Math.sin(lean), y + px * Math.sin(lean) + py * Math.cos(lean), q, r);
      c.fill();
      c.beginPath();
    }
  }
  c.beginPath();
  for (let i = 0; i < n * 14; i++) chip(c, r() * st.w, r() * st.h, st.s * (0.8 + 3.4 * r() * r()), r);
  c.fill();
  c.restore();
}

/** Roller laps and wear in a coat: long upright strokes a shade off, held to the paint. */
function brushed(c: Ctx2D, st: Stage, r: R) {
  c.save();
  c.globalCompositeOperation = "source-atop";
  for (let i = 0; i < (st.w / st.s) * 0.5; i++) {
    c.fillStyle = r() > 0.5 ? `rgba(255, 250, 235, ${0.02 + 0.05 * r()})` : `rgba(0, 0, 0, ${0.03 + 0.07 * r()})`;
    c.fillRect(r() * st.w, r() * st.h - 60, (1 + 16 * r() * r()) * st.s, (50 + 240 * r()) * st.s);
  }
  c.restore();
}

/** Lays a coat over what is under it, its broken edge lit on the upper left and casting a hair of shadow. */
function lay(to: Ctx2D, coat: OffscreenCanvas, st: Stage, thick: number) {
  to.save();
  to.shadowBlur = 0;
  to.shadowColor = "rgba(0, 0, 0, 0.62)";
  to.shadowOffsetX = thick * st.dpr;
  to.shadowOffsetY = thick * 1.3 * st.dpr;
  to.drawImage(coat, 0, 0, st.w, st.h);
  to.shadowColor = "rgba(255, 248, 230, 0.5)";
  to.shadowOffsetX = -0.8 * st.dpr;
  to.shadowOffsetY = -0.8 * st.dpr;
  to.drawImage(coat, 0, 0, st.w, st.h);
  to.restore();
}

function plaster(c: Ctx2D, st: Stage, p: Paints, r: R) {
  const base = mixRgb(mixRgb(p.pale, [196, 186, 168], 0.55), [0, 0, 0], 0.16);
  c.fillStyle = rgb(base);
  c.fillRect(0, 0, st.w, st.h);
  c.lineCap = "round";
  for (let i = 0; i < 260; i++) {
    c.strokeStyle = r() > 0.5 ? "rgba(255, 255, 255, 0.07)" : "rgba(0, 0, 0, 0.06)";
    c.lineWidth = (2 + 9 * r()) * st.s;
    c.beginPath();
    const a = r() * TAU;
    c.arc(r() * st.w, r() * st.h, (40 + 90 * r()) * st.s, a, a + 0.5 + r());
    c.stroke();
  }
  for (let i = 0; i < 2600; i++) {
    c.fillStyle = `rgba(0, 0, 0, ${0.08 + 0.2 * r()})`;
    c.fillRect(r() * st.w, r() * st.h, 0.7 + 1.6 * r(), 0.7 + 1.4 * r());
  }
}

/** The older mural: large diamonds set edge to edge, every third one split. */
function older(c: Ctx2D, st: Stage, p: Paints, r: R) {
  const w = 118 * st.s;
  const h = 164 * st.s;
  const cols = [p.dark, p.pale, p.second, p.loud, p.dado].map((q) => mixRgb(q, [128, 120, 108], 0.16) as Rgb);
  c.fillStyle = rgb(cols[4]);
  c.fillRect(0, 0, st.w, st.h);
  let k = Math.floor(r() * 5);
  for (let j = -1; j * h * 0.5 < st.h + h; j++) {
    for (let i = -1; i * w < st.w + w; i++) {
      const x = i * w + (j % 2 ? w / 2 : 0);
      const y = j * h * 0.5;
      k = (k + 1 + Math.floor(r() * 3)) % 4;
      fillPoly(c, [[x, y - h / 2], [x + w / 2, y], [x, y + h / 2], [x - w / 2, y]], rgb(cols[k]));
      if (r() < 0.34) fillPoly(c, [[x, y - h / 2], [x + w / 2, y], [x, y + h / 2]], rgb(cols[(k + 2) % 4]));
    }
  }
}

/** The upper mural: two fields, a half disc and a saw of triangles, and two ribbons that turn across the openings. */
function upper(c: Ctx2D, st: Stage, p: Paints, hubs: Hub[], r: R) {
  const { w: W, h: H, s } = st;
  const a = hubs[0] ?? { x: W / 2, y: H / 2, ax: 1, ay: 0, long: W / 3, wide: H / 3 };
  const b = hubs[1] ?? { ...a, x: a.x - a.long * 0.8, y: a.y + a.wide * 0.3 };
  c.fillStyle = rgb(p.field);
  c.fillRect(0, 0, W, H);
  const line = H * (0.56 + 0.1 * r());
  c.fillStyle = rgb(p.dado);
  c.fillRect(0, line, W, H - line);
  // The half disc stands on the line between the fields, off the centre of the first opening.
  const R0 = Math.min(230 * s, a.wide * 0.95);
  const lean = (r() - 0.5) * 0.9;
  for (const [x, y, rad, turn, col, back] of [
    [a.x + a.long * 0.22, a.y + a.wide * 0.18, R0, lean, p.second, p.pale],
    [b.x - b.long * 0.2, b.y - b.wide * 0.35, R0 * 0.78, lean + Math.PI * 0.5, p.loud, p.dark],
  ] as [number, number, number, number, Rgb, Rgb][]) {
    c.fillStyle = rgb(col);
    c.beginPath();
    c.arc(x, y, rad, turn + Math.PI, turn + TAU);
    c.fill();
    c.fillStyle = rgb(back);
    c.beginPath();
    c.arc(x, y, rad, turn, turn + Math.PI / 2);
    c.lineTo(x, y);
    c.fill();
  }
  // A saw of tall triangles along the lower field.
  const tw = 74 * s;
  for (let i = 0; i * tw < W + tw; i++) {
    const x = i * tw - tw * 0.4;
    const t = (90 + 34 * (i % 3)) * s;
    fillPoly(c, [[x, line + 2], [x + tw, line + 2], [x + (i % 2 ? tw : 0), line + t]], rgb(i % 4 === 1 ? p.pale : i % 2 ? p.second : p.dark));
  }
  const lay2 = (h: Hub, flip: number, widths: number[], cols: Rgb[]) => {
    // The ribbon crosses its opening against the fracture, then turns upright on one side and level on the other.
    const nx = -h.ay * flip;
    const ny = h.ax * flip;
    const q = Math.max(120 * s, h.wide * 0.62);
    const p1: Pt = [h.x + nx * q + h.ax * 26 * s, h.y + ny * q + h.ay * 26 * s];
    const p2: Pt = [h.x - nx * q - h.ax * 40 * s, h.y - ny * q - h.ay * 40 * s];
    const up = ny < 0 ? -1 : 1;
    ribbon(c, [[p1[0], up < 0 ? -200 : H + 200], p1, p2, [p2[0] < W / 2 ? -300 : W + 300, p2[1]]], widths.map((v) => v * s), cols);
  };
  lay2(b, -1, [38, 22, 50, 14], [p.pale, p.dark, p.second, p.pale]);
  lay2(a, 1, [52, 34, 18, 64, 26], [p.loud, p.dark, p.pale, p.loud, p.second]);
}

/** Rows of chisel keys, cement film and the fine cracks of old plaster, over both coats. */
function scars(c: Ctx2D, st: Stage, r: R) {
  const { w: W, h: H, s } = st;
  const film = st.light ? [168, 164, 156] : [128, 127, 125];
  for (let i = 0; i < 26; i++) {
    const x = r() * W;
    const y = r() * H;
    const rad = (16 + 46 * r()) * s;
    c.beginPath();
    for (let k = 0; k < 46; k++) {
      const a = r() * TAU;
      const d = rad * Math.sqrt(r()) * 1.3;
      chip(c, x + Math.cos(a) * d * 1.5, y + Math.sin(a) * d, (1 + 7 * r() * r()) * s, r);
    }
    c.fillStyle = rgb(film, 0.5 + 0.3 * r());
    c.fill();
  }
  const step = 58 * s;
  for (let y = step * 0.4; y < H; y += step) {
    for (let x = step * 0.5; x < W; x += step) {
      if (r() < 0.28) continue;
      const px = x + (r() - 0.5) * step * 0.6;
      const py = y + (r() - 0.5) * step * 0.5;
      const l = (5 + 6 * r()) * s;
      const a = -0.9 + (r() - 0.5) * 0.5;
      const ex = Math.cos(a) * l;
      const ey = Math.sin(a) * l;
      // A key is a wedge: its upper wall in shade, its lower one catching the light, the plaster white inside.
      fillPoly(c, [[px - ex, py - ey], [px + 2.4 * s, py + 2.8 * s], [px + ex, py + ey]], "rgba(226, 218, 200, 0.85)");
      fillPoly(c, [[px - ex, py - ey], [px + ex, py + ey], [px - 2 * s, py - 2.2 * s]], "rgba(0, 0, 0, 0.6)");
    }
  }
  c.lineWidth = Math.max(0.7, 0.8 * s);
  for (let i = 0; i < 34; i++) {
    let x = r() * W;
    let y = r() * H;
    let a = r() * TAU;
    c.strokeStyle = `rgba(0, 0, 0, ${0.35 + 0.35 * r()})`;
    c.beginPath();
    c.moveTo(x, y);
    for (let k = 0; k < 9; k++) {
      a += (r() - 0.5) * 1.3;
      x += Math.cos(a) * 15 * s;
      y += Math.sin(a) * 15 * s;
      c.lineTo(x, y);
    }
    c.stroke();
  }
}

/** The rebar mat that held the casting, some bars sheared where a slab tore out. */
function mat(c: Ctx2D, st: Stage, depth: number, r: R) {
  const { w: W, h: H, s } = st;
  const d = 6.4 * s;
  const body = st.light ? [104, 84, 68] : [86, 70, 58];
  for (const vert of [false, true]) {
    const span = vert ? H : W;
    for (let o = (30 + 50 * r()) * s; o < (vert ? W : H); o += (84 + 34 * r()) * s) {
      // Runs of a bar with a gap now and then; a sheared end bends off its line.
      for (let q = -20; q < span; ) {
        const end = q + (170 + 420 * r()) * s;
        const bend0 = (r() - 0.5) * 26 * s;
        const bend1 = (r() - 0.5) * 26 * s;
        const at = (k: number, off: number): Pt => (vert ? [o + off, k] : [k, o + off]);
        const line = (dx: number, dy: number) => {
          c.beginPath();
          const pts = [at(q, bend0), at(q + 34 * s, bend0 * 0.2), at(q + 60 * s, 0), at(end - 60 * s, 0), at(end - 34 * s, bend1 * 0.2), at(end, bend1)];
          pts.forEach((p, i) => (i ? c.lineTo(p[0] + dx, p[1] + dy) : c.moveTo(p[0] + dx, p[1] + dy)));
          c.stroke();
        };
        c.lineCap = "butt";
        c.lineJoin = "round";
        c.lineWidth = d;
        c.strokeStyle = "rgba(0, 0, 0, 0.5)";
        line(depth * 0.34, depth * 0.46);
        c.strokeStyle = rgb(mixRgb(body, [0, 0, 0], 0.55));
        line(0, 0);
        c.lineWidth = d * 0.62;
        c.strokeStyle = rgb(body);
        line(-d * 0.14, -d * 0.14);
        c.lineWidth = d * 0.2;
        c.strokeStyle = rgb(mixRgb(body, [232, 206, 176], 0.45));
        line(-d * 0.24, -d * 0.24);
        c.lineWidth = d * 0.9;
        c.strokeStyle = "rgba(0, 0, 0, 0.34)";
        c.setLineDash([1.6 * s, 5.4 * s]);
        line(0, 0);
        c.setLineDash([]);
        q = end + (r() < 0.55 ? 0 : (30 + 70 * r()) * s);
      }
    }
  }
}

/** Builds the buried mural, bars and all, at the stage size. Yields between steps. */
export function* buildMural(scratch: Scratch, st: Stage, p: Paints, hubs: Hub[], depth: number, seed: number): Generator<void, OffscreenCanvas> {
  const [cv, c] = offscreen(scratch, st.w, st.h, st.dpr);
  plaster(c, st, p, rng(seed + 1));
  yield;
  const [low, lc] = offscreen(scratch, st.w, st.h, st.dpr);
  older(lc, st, p, rng(seed + 2));
  brushed(lc, st, rng(seed + 3));
  yield;
  flake(lc, st, 20, 62, rng(seed + 4));
  yield;
  lay(c, low, st, 1.3);
  yield;
  const [top, tc] = offscreen(scratch, st.w, st.h, st.dpr);
  upper(tc, st, p, hubs, rng(seed + 5));
  brushed(tc, st, rng(seed + 6));
  yield;
  flake(tc, st, 34, 54, rng(seed + 7));
  yield;
  lay(c, top, st, 1.8);
  yield;
  scars(c, st, rng(seed + 8));
  yield;
  // Night dims the wall behind the slabs, so the panel stays the brightest thing on it.
  c.fillStyle = st.light ? "rgba(20, 16, 10, 0.06)" : "rgba(4, 4, 10, 0.24)";
  c.fillRect(0, 0, st.w, st.h);
  mat(c, st, depth, rng(seed + 9));
  return cv;
}
