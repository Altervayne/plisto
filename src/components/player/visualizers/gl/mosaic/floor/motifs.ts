/*
 * The ornaments of Mosaic's floor, each laid in courses that follow its own lines: the two-strand twist, the wheel of
 * triangles that grow outward, the running scroll, the fish scales, the rosette and the chain of lozenges. An ornament lays its
 * figures first and its ground after them; the mason fits the ground round the figures.
 *
 * A strip is a band of floor walked along `s` and across `d`, both in css px, so one border fits a circle and a frame.
 */

// -- Local Imports --
import { TAU } from "../../shared/lines";

// -- Type Imports --
import type { Mason, Pt, Stone } from "./mason";
import type { Marble, StoneBox } from "./stones";
import type { VisRect } from "../../../../../../visRuntime/protocol";

export interface Strip {
  len: number;
  at: (s: number, d: number) => Pt;
}

/** A circle's strip: `d` outward from radius `r`, `s` measured in the middle of a band `w` wide. */
export function ringStrip(cx: number, cy: number, r: number, w: number): Strip {
  const mid = r + w / 2;
  return {
    len: TAU * mid,
    at: (s, d) => {
      const a = s / mid - Math.PI / 2;
      return [cx + Math.cos(a) * (r + d), cy + Math.sin(a) * (r + d)];
    },
  };
}

/** A frame's strip: `d` outward from the rect, round corners of radius `rad` at the rect itself. */
export function frameStrip(q: VisRect, rad: number, w: number): Strip {
  const [x, y, rw, rh] = q;
  const sw = rw - 2 * rad;
  const sh = rh - 2 * rad;
  const arc = ((rad + w / 2) * Math.PI) / 2;
  // Each straight with the corner that ends it: start point, direction, corner centre.
  const sides = [
    { l: sw, p: [x + rad, y], t: [1, 0], c: [x + rw - rad, y + rad] },
    { l: sh, p: [x + rw, y + rad], t: [0, 1], c: [x + rw - rad, y + rh - rad] },
    { l: sw, p: [x + rw - rad, y + rh], t: [-1, 0], c: [x + rad, y + rh - rad] },
    { l: sh, p: [x, y + rh - rad], t: [0, -1], c: [x + rad, y + rad] },
  ];
  const len = 2 * (sw + sh) + 4 * arc;
  return {
    len,
    at: (s0, d) => {
      let s = ((s0 % len) + len) % len;
      for (const k of sides) {
        const n = [k.t[1], -k.t[0]];
        if (s <= k.l) return [k.p[0] + k.t[0] * s + n[0] * d, k.p[1] + k.t[1] * s + n[1] * d];
        s -= k.l;
        if (s <= arc) {
          const a = (s / arc) * (Math.PI / 2);
          const nx = n[0] * Math.cos(a) + k.t[0] * Math.sin(a);
          const ny = n[1] * Math.cos(a) + k.t[1] * Math.sin(a);
          return [k.c[0] + nx * (rad + d), k.c[1] + ny * (rad + d)];
        }
        s -= arc;
      }
      return [sides[0].p[0], sides[0].p[1] - d];
    },
  };
}

/** Courses of plain stones along a strip, `n` of them across `d0..d1`. */
export function courses(m: Mason, R: () => number, st: Strip, d0: number, d1: number, n: number, size: number, stone: (k: number) => Stone, late = true, vary = 1) {
  for (let k = 0; k < n; k++) {
    const a = d0 + ((d1 - d0) * k) / n;
    const b = d0 + ((d1 - d0) * (k + 1)) / n;
    const count = Math.max(3, Math.round(st.len / size));
    const cut = (i: number) => (i >= count ? st.len : i <= 0 ? 0 : ((i + (R() - 0.5) * 0.34) * st.len) / count);
    let s = cut(0);
    for (let i = 1; i <= count; i++) {
      const e = cut(i);
      const lean = i === count ? 0 : (R() - 0.5) * size * 0.16;
      m.lay(st.at(s, a), st.at(e - lean, a), st.at(e + lean, b), st.at(s, b), stone(k), late, vary);
      s = e;
    }
  }
}

/** A ribbon along a polyline, `n` courses across `-half..half`; stones taper with `half` along the way. */
export function ribbon(m: Mason, pts: readonly Pt[], half: (t: number) => number, n: number, size: number, stone: (k: number, t: number) => Stone) {
  const at: { p: Pt; n: Pt; s: number }[] = [];
  let s = 0;
  for (let i = 0; i < pts.length; i++) {
    const a = pts[Math.max(0, i - 1)];
    const b = pts[Math.min(pts.length - 1, i + 1)];
    const l = Math.max(1e-6, Math.hypot(b[0] - a[0], b[1] - a[1]));
    if (i) s += Math.hypot(pts[i][0] - pts[i - 1][0], pts[i][1] - pts[i - 1][1]);
    at.push({ p: pts[i], n: [-(b[1] - a[1]) / l, (b[0] - a[0]) / l], s });
  }
  const count = Math.max(1, Math.round(s / size));
  let j = 0;
  const walk = (t: number): { p: Pt; n: Pt } => {
    const w = t * s;
    while (j < at.length - 2 && at[j + 1].s < w) j++;
    const a = at[j];
    const b = at[j + 1];
    const k = (w - a.s) / Math.max(1e-6, b.s - a.s);
    return { p: [a.p[0] + (b.p[0] - a.p[0]) * k, a.p[1] + (b.p[1] - a.p[1]) * k], n: [a.n[0] + (b.n[0] - a.n[0]) * k, a.n[1] + (b.n[1] - a.n[1]) * k] };
  };
  let a = walk(0);
  for (let i = 1; i <= count; i++) {
    const t0 = (i - 1) / count;
    const t1 = i / count;
    const b = walk(t1);
    const ha = half(t0);
    const hb = half(t1);
    for (let k = 0; k < n; k++) {
      const u0 = (2 * k) / n - 1;
      const u1 = (2 * (k + 1)) / n - 1;
      m.lay(
        [a.p[0] + a.n[0] * ha * u0, a.p[1] + a.n[1] * ha * u0],
        [b.p[0] + b.n[0] * hb * u0, b.p[1] + b.n[1] * hb * u0],
        [b.p[0] + b.n[0] * hb * u1, b.p[1] + b.n[1] * hb * u1],
        [a.p[0] + a.n[0] * ha * u1, a.p[1] + a.n[1] * ha * u1],
        stone(k, (t0 + t1) / 2),
      );
    }
    a = b;
  }
}

export interface Twist {
  loops: number;
  pitch: number;
  // Half a strand's width, and how far its middle swings off the strip's.
  half: number;
  swing: number;
}

/** The measures of a twist `w` wide on a strip: an even number of loops, so the strands meet themselves. */
export function twistOf(len: number, w: number): Twist {
  const loops = Math.max(4, 2 * Math.round(len / (w * 0.92) / 2));
  return { loops, pitch: len / loops, half: w * 0.18, swing: w * 0.285 };
}

/** One strand of loop `k`, from one turn to the next, in strip coordinates. `side` is 1 or -1. */
export function strand(t: Twist, w: number, k: number, side: number, steps = 14): Pt[] {
  const out: Pt[] = [];
  for (let i = -1; i <= steps + 1; i++) {
    const s = (k + i / steps) * t.pitch;
    out.push([s, w / 2 + side * t.swing * Math.cos((Math.PI * s) / t.pitch)]);
  }
  return out;
}

/** The two-strand twist, one marble a strand, with a bead in every eye. */
export function* layTwist(m: Mason, R: () => number, st: Strip, w: number, size: number, box: StoneBox, a: Marble, b: Marble) {
  const t = twistOf(st.len, w);
  const n = 4;
  // The strand that rises across the strip is laid first, so it lies over the other at every crossing.
  for (const over of [-1, 1]) {
    for (let k = 0; k < t.loops; k++) {
      const side = k % 2 ? -over : over;
      const mar = side === 1 ? a : b;
      const look = [box.line, mar.pale, mar.base, mar.deep];
      ribbon(m, strand(t, w, k, side).map((p) => st.at(p[0], p[1])), () => t.half, n, size, (c) => look[c]);
      if (k % 8 === 7) yield;
    }
  }
  const e = (t.swing - t.half) * 0.62;
  for (let k = 0; k < t.loops; k++) {
    const s = k * t.pitch;
    m.lay(st.at(s - e, w / 2), st.at(s, w / 2 - e), st.at(s + e, w / 2), st.at(s, w / 2 + e), box.line);
  }
  courses(m, R, st, 0, w, Math.round(w / (size * 0.95)), size, () => box.field);
  yield;
}

/** The rings of the wheel between two radii: each one's inner radius, and the rim last. */
export function wheelRings(r0: number, r1: number, sectors: number): number[] {
  const q = 1 + (TAU / sectors) * 0.92;
  const n = Math.max(1, Math.round(Math.log(r1 / r0) / Math.log(q)));
  return Array.from({ length: n + 1 }, (_, k) => r0 * (r1 / r0) ** (k / n));
}

/** Half the angle a wheel triangle spans at `t` of its height, 1 at its foot and 0 at its tip. */
export const taper = (t: number) => 1 - t ** 1.25;

/**
 * The wheel: rings of triangles pointing outward, each ring a half step round from the last and larger with its
 * radius. A triangle's stones are cut to its sides, so the edges run clean.
 */
export function* layWheel(m: Mason, cx: number, cy: number, rings: readonly number[], sectors: number, size: number, box: StoneBox, enter: (ring: number) => void) {
  const at = (a: number, r: number): Pt => [cx + Math.cos(a) * r, cy + Math.sin(a) * r];
  const step = TAU / sectors;
  for (let k = 0; k + 1 < rings.length; k++) {
    enter(k);
    const r0 = rings[k];
    const h = rings[k + 1] - r0;
    const n = Math.max(3, Math.round(h / size));
    const mar = box.marbles[k % 3];
    for (let i = 0; i < sectors; i++) {
      const mid = (i + (k % 2) / 2) * step - Math.PI / 2;
      for (let j = 0; j < n; j++) {
        const t0 = j / n;
        const t1 = (j + 1) / n;
        const ra = r0 + h * t0;
        const rb = r0 + h * t1;
        const wa = (step / 2) * taper(t0);
        const wb = (step / 2) * taper(t1);
        // The figure: a dark edge where there is room for one, the marble paling toward the tip.
        const c = Math.max(1, Math.round(((wa + wb) * (ra + rb)) / 2 / size));
        for (let q = 0; q < c; q++) {
          const f0 = (2 * q) / c - 1;
          const f1 = (2 * (q + 1)) / c - 1;
          const edge = c >= 4 && (q === 0 || q === c - 1);
          const s = edge || j === 0 ? mar.deep : t0 > 0.62 ? mar.pale : mar.base;
          m.lay(at(mid + f0 * wa, ra), at(mid + f1 * wa, ra), at(mid + f1 * wb, rb), at(mid + f0 * wb, rb), s);
        }
        // The open side between this figure and the next, a bright line against the figure and the ground inside.
        const o = step - 2 * wb;
        const g = Math.max(1, Math.round((o * rb + (step - 2 * wa) * ra) / 2 / size));
        for (let q = 0; q < g; q++) {
          const f = (v: number, wv: number) => mid + wv + (step - 2 * wv) * v;
          const edge = q === 0 || q === g - 1;
          m.lay(at(f(q / g, wa), ra), at(f((q + 1) / g, wa), ra), at(f((q + 1) / g, wb), rb), at(f(q / g, wb), rb), edge ? box.line : j === n - 1 ? box.mid : box.field, true);
        }
      }
      if (i % 8 === 7) yield;
    }
  }
}

/** The line of one running wave in strip coordinates, from its foot to the eye of its curl. */
export function wave(w: number, pitch: number, k: number): Pt[] {
  const cx = (k + 0.52) * pitch;
  const cy = w * 0.55;
  const r = Math.min(w * 0.33, pitch * 0.33);
  const out: Pt[] = [];
  const p0 = [(k - 0.42) * pitch, w * 0.13];
  const p1 = [cx - r * 1.02, w * 0.1];
  const p2 = [cx - r, cy];
  for (let i = 0; i < 12; i++) {
    const t = i / 12;
    out.push([
      p0[0] * (1 - t) ** 2 + 2 * p1[0] * t * (1 - t) + p2[0] * t * t,
      p0[1] * (1 - t) ** 2 + 2 * p1[1] * t * (1 - t) + p2[1] * t * t,
    ]);
  }
  const turns = 1.05 * TAU;
  for (let i = 0; i <= 34; i++) {
    const t = i / 34;
    const a = Math.PI - turns * t;
    const q = r * (1 - 0.72 * t);
    out.push([cx + Math.cos(a) * q, cy + Math.sin(a) * q]);
  }
  return out;
}

/** How many waves run round a strip, a whole number of them. */
export const waves = (len: number, w: number) => Math.max(3, Math.round(len / (w * 1.12)));

/** The running scroll: a bright crest over a body of marble, on the ground. */
export function* layScroll(m: Mason, R: () => number, st: Strip, w: number, size: number, box: StoneBox, mar: Marble) {
  const n = waves(st.len, w);
  const pitch = st.len / n;
  const look = [mar.pale, box.line];
  for (let k = 0; k < n; k++) {
    const pts = wave(w, pitch, k).map((p) => st.at(p[0], p[1]));
    ribbon(m, pts, (t) => w * (0.13 - 0.05 * t), 2, size, (c) => look[c]);
    if (k % 6 === 5) yield;
  }
  courses(m, R, st, 0, w * 0.2, 2, size, () => mar.base);
  yield;
  courses(m, R, st, w * 0.2, w, Math.round((w * 0.8) / size), size, () => box.field);
  yield;
}

/** The centres of the scales over a box, front row first, with the marble each is cut from. */
export function scaleGrid(w: number, h: number, r: number): { x: number; y: number; kind: number }[] {
  const out: { x: number; y: number; kind: number }[] = [];
  const rows = Math.ceil(h / r) + 2;
  for (let j = 0; j < rows; j++) {
    const y = h + r * 0.4 - j * r;
    const off = j % 2 ? r : 0;
    for (let i = -1; i * 2 * r + off < w + r; i++) out.push({ x: i * 2 * r + off, y, kind: (((i + (j >> 1)) % 3) + 3) % 3 });
  }
  return out;
}

/** The fish scales: fans of curved courses, each row lying over the one above it. */
export function* layScales(m: Mason, w: number, h: number, r: number, size: number, box: StoneBox, skip: (x: number, y: number) => boolean, enter: (x: number, y: number) => void) {
  const n = Math.round(r / size);
  let done = 0;
  for (const c of scaleGrid(w, h, r)) {
    if (skip(c.x, c.y)) continue;
    enter(c.x, c.y);
    const mar = box.marbles[c.kind];
    for (let j = 0; j < n; j++) {
      const ra = r * (1 - j / n);
      const rb = r * (1 - (j + 1) / n);
      const count = Math.max(4, Math.round((TAU * (ra + rb)) / 2 / size));
      const s = j === 0 ? box.line : j === 1 ? box.field : j < n * 0.5 ? mar.pale : j < n * 0.78 ? mar.base : mar.deep;
      for (let i = 0; i < count; i++) {
        const a = (i / count) * TAU;
        const b = ((i + 1) / count) * TAU;
        const p = (v: number, q: number): Pt => [c.x + Math.cos(v) * q, c.y + Math.sin(v) * q];
        m.lay(p(a, ra), p(b, ra), p(b, rb), p(a, rb), s, j > 1);
      }
    }
    if (++done % 6 === 0) yield;
  }
}

/** The rosette's leaves: two crowns of them round the middle, the inner one first. */
export function leaves(r: number): { a: number; from: number; to: number; half: number; crown: number }[] {
  const out: { a: number; from: number; to: number; half: number; crown: number }[] = [];
  for (let i = 0; i < 8; i++) out.push({ a: (i / 8) * TAU, from: r * 0.2, to: r * 0.7, half: r * 0.135, crown: 0 });
  for (let i = 0; i < 8; i++) out.push({ a: ((i + 0.5) / 8) * TAU, from: r * 0.3, to: r * 0.97, half: r * 0.17, crown: 1 });
  return out;
}

export const leafWidth = (t: number) => Math.sin(Math.PI * Math.min(1, t) ** 0.85);

/** The rosette: a bead, two crowns of leaves shaded down one side, and a round ground. */
export function* layRosette(m: Mason, R: () => number, cx: number, cy: number, r: number, size: number, box: StoneBox) {
  const [a, b, c] = box.marbles;
  const small = size * 0.78;
  courses(m, R, ringStrip(cx, cy, 0, r * 0.08), 0, r * 0.08, 1, small, () => box.line, false);
  courses(m, R, ringStrip(cx, cy, r * 0.08, r * 0.12), 0, r * 0.12, 2, small, (k) => (k ? box.line : c.base), false);
  yield;
  for (const l of leaves(r)) {
    const dir: Pt = [Math.cos(l.a), Math.sin(l.a)];
    const pts = Array.from({ length: 17 }, (_, i): Pt => {
      const q = l.from + ((l.to - l.from) * i) / 16;
      return [cx + dir[0] * q, cy + dir[1] * q];
    });
    const mar = l.crown ? a : b;
    const n = Math.max(4, 2 * Math.round(l.half / small));
    ribbon(m, pts, (t) => l.half * leafWidth(t) + 0.4, n, small * 1.15, (k) => (k === 0 || k === n - 1 ? box.line : k < n / 2 ? mar.pale : k < n / 2 + 1 ? mar.deep : mar.base));
    yield;
  }
  courses(m, R, ringStrip(cx, cy, r * 0.2, r * 0.8), 0, r * 0.8, Math.round((r * 0.8) / small), size, () => box.field);
  yield;
}

/** The four sides of a border `w` wide just outside a rect, each a straight strip that stops at the corners. */
export function sidesOf(q: VisRect, w: number): Strip[] {
  const [x, y, rw, rh] = q;
  return [
    { len: rw, at: (s, d) => [x + s, y - w + d] },
    { len: rw, at: (s, d) => [x + s, y + rh + d] },
    { len: rh, at: (s, d) => [x - w + d, y + s] },
    { len: rh, at: (s, d) => [x + rw + d, y + s] },
  ];
}

/** The courses of the chain, and the stones from one lozenge to the next. */
export const CHAIN = 9;
export const LINK = 8;

/** How many stones a chain takes along a side: whole lozenges, so each corner meets the same gap. */
export const chainOf = (len: number, w: number) => LINK * Math.max(1, Math.round(len / ((w / CHAIN) * LINK)));

/** The chain of stepped lozenges round a rect, square stones in straight courses, a square knot at each corner. */
export function* layChain(m: Mason, q: VisRect, w: number, box: StoneBox, mar: Marble, heart: Marble) {
  const c = w / CHAIN;
  const mid = (CHAIN - 1) / 2;
  for (const st of sidesOf(q, w)) {
    const n = chainOf(st.len, w);
    const step = st.len / n;
    for (let i = 0; i < n; i++) {
      for (let j = 0; j < CHAIN; j++) {
        const far = Math.abs((i % LINK) - LINK / 2) + Math.abs(j - mid);
        const rule = j === 0 || j === CHAIN - 1;
        const s = rule ? mar.base : far > 3 ? box.field : far === 3 ? box.line : far > 0 ? heart.base : box.line;
        m.lay(st.at(i * step, j * c), st.at((i + 1) * step, j * c), st.at((i + 1) * step, (j + 1) * c), st.at(i * step, (j + 1) * c), s, !rule && far > 3);
      }
      if (i % 40 === 39) yield;
    }
  }
  for (const x0 of [q[0] - w, q[0] + q[2]]) {
    for (const y0 of [q[1] - w, q[1] + q[3]]) {
      for (let j = 0; j < CHAIN; j++) {
        for (let i = 0; i < CHAIN; i++) {
          const r = Math.max(Math.abs(i - mid), Math.abs(j - mid));
          const s = r === 4 ? mar.base : r === 3 ? box.field : r === 2 ? box.line : r === 1 ? heart.base : box.line;
          const x = x0 + i * c;
          const y = y0 + j * c;
          m.lay([x, y], [x + c, y], [x + c, y + c], [x, y + c], s, r === 3);
        }
      }
    }
  }
  yield;
}

/** Straight courses over a rect, the joints of one course off the next. */
export function layPlain(m: Mason, R: () => number, q: VisRect, size: number, stone: Stone, vary = 0.6) {
  const rows = Math.max(1, Math.round(q[3] / size));
  const h = q[3] / rows;
  for (let j = 0; j < rows; j++) {
    const y = q[1] + j * h;
    let x = q[0];
    while (x < q[0] + q[2] - 0.5) {
      let e = x + size * (0.8 + R() * 0.55);
      if (q[0] + q[2] - e < size * 0.5) e = q[0] + q[2];
      m.lay([x, y], [e, y], [e, y + h], [x, y + h], stone, false, vary);
      x = e;
    }
  }
}
