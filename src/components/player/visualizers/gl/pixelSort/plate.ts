/*
 * The drawing of the network round the tile: a plate of wires, comparators and merge blocks drawn once per layout,
 * the waves of colour running through it, and the comparators a beat fires. Bars of colour ride the lanes, and where
 * two swap they climb the comparator on thin risers, cut clear of the lanes they cross.
 */

// -- Local Imports --
import { fired, shown } from "./flow";
import { WAVES } from "./waves";
import { TAU, band, clamp, mix, rgba } from "../shared/lines";

// -- Type Imports --
import type { NetFlow } from "./flow";
import type { NetLayout, Piece, Pt } from "./layout";
import type { Route, Tones } from "./waves";
import type { LineCtx } from "../shared/lines";
import type { MockStage } from "../shared/mockStage";

type Stage = Pick<MockStage, "w" | "h" | "dpr" | "ground"> & { light: 0 | 1 };

/** The radius of a comparator's terminal on a lane of pitch t. */
const terminal = (t: number, unit: number) => clamp(t * 0.15, 1.5, Math.min(3.6, unit * 0.3));

/** Draws the resting network: merge blocks, wires, comparators and the tile's pads. */
export function drawPlate(c: LineCtx, st: Stage, net: NetLayout, ink: readonly number[]) {
  c.setTransform(st.dpr, 0, 0, st.dpr, 0, 0);
  c.fillStyle = rgba(st.ground);
  c.fillRect(0, 0, st.w, st.h);
  const day = st.light === 1;
  const snap = (v: number) => (Math.round(v * st.dpr) + 0.5) / st.dpr;

  // Each merge stands on its own block, one per run of lanes it joins, so the halving of the network shows.
  net.steps.forEach((s, i) => {
    const p = net.placed[i];
    if (!p.y || !p.t) return;
    for (let o = 0; o < net.n; o += s.block) {
      const a = o;
      const b = o + s.block - 1;
      const y0 = p.y[a] - p.t[a] * 0.44;
      const y1 = p.y[b] + p.t[b] * 0.44;
      c.fillStyle = rgba(ink, day ? 0.075 : 0.1);
      c.fillRect(p.x0, y0, p.x1 - p.x0, y1 - y0);
    }
  });

  const wire = mix(st.ground, ink, day ? 0.8 : 0.72);
  c.strokeStyle = rgba(wire);
  c.lineJoin = "round";
  net.lanes.forEach((pieces, i) => {
    const thick = i / (net.n - 1);
    for (const q of pieces) {
      c.lineWidth = net.corner && !q.flat && q.s0 < net.zones[0].x0 && q.pts.length > 4 ? 1 : 0.9 + 1.1 * thick ** 2;
      c.beginPath();
      q.pts.forEach((p, k) => {
        const y = q.flat ? snap(p.y) : p.y;
        if (k === 0) c.moveTo(p.x, y);
        else c.lineTo(p.x, y);
      });
      c.stroke();
    }
  });

  const bar = mix(st.ground, ink, day ? 1 : 0.95);
  c.strokeStyle = rgba(bar);
  c.fillStyle = rgba(bar);
  net.steps.forEach((s, i) => {
    const p = net.placed[i];
    const { y, t } = p;
    if (!y || !t) return;
    c.lineWidth = Math.min(1.4, p.unit * 0.14);
    s.comps.forEach((q, k) => {
      const x = snap(p.x[k]);
      c.beginPath();
      c.moveTo(x, y[q.a]);
      c.lineTo(x, y[q.b]);
      c.stroke();
      for (const l of [q.a, q.b]) {
        c.beginPath();
        c.arc(x, y[l], terminal(t[l], p.unit), 0, TAU);
        c.fill();
      }
    });
  });

  c.fillStyle = rgba(day ? ink : mix(ink, [255, 255, 255], 0.45));
  for (const r of net.pins) c.fillRect(r[0], r[1], r[2], r[3]);
}

/** The holes of the terminals, on their own canvas: laid over the colour, they keep the network legible under it. */
export function drawHoles(c: LineCtx, st: Stage, net: NetLayout) {
  c.setTransform(st.dpr, 0, 0, st.dpr, 0, 0);
  c.fillStyle = rgba(st.ground);
  net.steps.forEach((s, i) => {
    const p = net.placed[i];
    const { y, t } = p;
    if (!y || !t) return;
    c.beginPath();
    s.comps.forEach((q, k) => {
      for (const l of [q.a, q.b]) {
        const r = terminal(t[l], p.unit) * 0.55;
        c.moveTo(p.x[k] + r, y[l]);
        c.arc(p.x[k], y[l], r, 0, TAU);
      }
    });
    c.fill();
  });
}

const lerpPt = (a: Pt, b: Pt, s: number): Pt => {
  const u = (s - a.s) / Math.max(1e-6, b.s - a.s);
  return { s, x: a.x + (b.x - a.x) * u, y: a.y + (b.y - a.y) * u, t: a.t + (b.t - a.t) * u };
};

/** Fills the part of a routed piece between s = a and s = b as one mitred ribbon, `k` of the pitch wide. */
function ribbon(c: LineCtx, q: Piece, a: number, b: number, k: number) {
  const pts: Pt[] = [];
  for (let i = 0; i < q.pts.length - 1; i++) {
    const u = q.pts[i];
    const v = q.pts[i + 1];
    if (v.s <= a || u.s >= b) continue;
    if (!pts.length) pts.push(a > u.s ? lerpPt(u, v, a) : u);
    pts.push(b < v.s ? lerpPt(u, v, b) : v);
  }
  // An end that stops just past a turn squares off at the turn: a mitre longer than its own stretch would fold over.
  const short = (u: Pt, v: Pt) => Math.hypot(v.x - u.x, v.y - u.y) < u.t * k * 0.6;
  while (b < q.s1 && pts.length > 2 && short(pts[pts.length - 1], pts[pts.length - 2])) pts.pop();
  while (a > q.s0 && pts.length > 2 && short(pts[0], pts[1])) pts.shift();
  if (pts.length < 2) return;
  const off: number[] = [];
  for (let i = 0; i < pts.length; i++) {
    const p = pts[i];
    const u = pts[Math.max(0, i - 1)];
    const v = pts[Math.min(pts.length - 1, i + 1)];
    const la = Math.hypot(p.x - u.x, p.y - u.y) || 1;
    const lb = Math.hypot(v.x - p.x, v.y - p.y) || 1;
    let ax = (p.x - u.x) / la;
    let ay = (p.y - u.y) / la;
    let bx = (v.x - p.x) / lb;
    let by = (v.y - p.y) / lb;
    if (i === 0) [ax, ay] = [bx, by];
    if (i === pts.length - 1) [bx, by] = [ax, ay];
    // The mitre: along the mean normal, longer by the half angle.
    const nx = -(ay + by);
    const ny = ax + bx;
    const m = (p.t * k) / Math.max(0.5, 1 + ax * bx + ay * by) / 2;
    off.push(nx * m, ny * m);
  }
  c.beginPath();
  for (let i = 0; i < pts.length; i++) c.lineTo(pts[i].x + off[i * 2], pts[i].y + off[i * 2 + 1]);
  for (let i = pts.length - 1; i >= 0; i--) c.lineTo(pts[i].x - off[i * 2], pts[i].y - off[i * 2 + 1]);
  c.closePath();
  c.fill();
}

/** The share of its pitch each lane's bar fills: the lanes are shared out among the bands, bass at the foot. */
export function laneWidths(n: number, bands: ArrayLike<number>, level: number, out: Float32Array): Float32Array {
  for (let i = 0; i < n; i++) out[i] = clamp(0.36 + 0.12 * level + 0.42 * band(bands, (23 * (n - 1 - i)) / (n - 1)), 0, 0.84);
  return out;
}

/** Draws the waves: bars on the lanes first, then the risers over them. */
export function drawWaves(c: LineCtx, st: Stage, net: NetLayout, waves: readonly Route[][], flow: NetFlow, widths: Float32Array) {
  const px = (v: number) => Math.round(v * st.dpr) / st.dpr;
  const head = flow.dist * net.s1;
  const first = Math.floor((head - net.s1) / net.wave) - 1;
  const last = Math.floor((head - net.s0) / net.wave);
  const risers: { x: number; y0: number; y1: number; e0: number; e1: number; w: number; fill: string }[] = [];
  for (let k = first; k <= last; k++) {
    const front = head - k * net.wave;
    for (const r of waves[((k % WAVES) + WAVES) % WAVES]) {
      const grow = shown(Math.max(flow.fill, flow.flood), r.order);
      if (grow <= 0) continue;
      const len = net.wave * (r.len + (0.965 - r.len) * flow.flood) * grow;
      const tail = front - len;
      if (front < net.s0 || tail > net.s1) continue;
      for (let i = 0; i < r.lane.length; i++) {
        const from = i === 0 ? -1e9 : r.s[i - 1];
        const to = i === r.s.length ? 1e9 : r.s[i];
        if (to <= tail) continue;
        if (from >= front) break;
        const lane = r.lane[i];
        const a = Math.max(from, tail);
        const b = Math.min(to, front);
        for (const q of net.lanes[lane]) {
          const u = Math.max(a, q.s0);
          const v = Math.min(b, q.s1);
          if (v - u < 0.2) continue;
          c.fillStyle = r.fill;
          if (!q.flat) {
            ribbon(c, q, u, v, widths[lane]);
            continue;
          }
          const { y, t } = q.pts[0];
          const h = Math.max(1.5, t * widths[lane]);
          const x0 = px(u);
          const y0 = px(y - h / 2);
          c.fillRect(x0, y0, px(v) - x0, px(y + h / 2) - y0);
          if (v === front) {
            const w = Math.min(3, v - u);
            c.fillStyle = r.tip;
            c.fillRect(px(v) - w, y0, w, px(y + h / 2) - y0);
          }
        }
        // The crossing at the end of this stretch, once the head is past it.
        if (i < r.s.length && to < front && to > tail && !r.hid[i]) {
          const step = net.placed.find((p) => p.y && to >= p.x0 && to <= p.x1);
          if (!step?.y || !step.t) continue;
          const other = r.lane[i + 1];
          const [p, q] = lane < other ? [lane, other] : [other, lane];
          const hp = (step.t[p] * widths[p]) / 2;
          const hq = (step.t[q] * widths[q]) / 2;
          risers.push({ x: to, y0: step.y[p] - hp, y1: step.y[q] + hq, e0: step.y[p] + hp, e1: step.y[q] - hq, w: clamp(step.unit * 0.28, 2, 5), fill: r.fill });
        }
      }
    }
  }
  const gap = rgba(st.ground);
  for (const r of risers) {
    const x = px(r.x - r.w / 2);
    if (r.e1 > r.e0) {
      c.fillStyle = gap;
      c.fillRect(x - 1, r.e0, r.w + 2, r.e1 - r.e0);
    }
    c.fillStyle = r.fill;
    c.fillRect(x, r.y0, r.w, r.y1 - r.y0);
  }
}

/** Lights the comparators each front has just crossed. */
export function drawFires(c: LineCtx, st: Stage, net: NetLayout, flow: NetFlow, tone: Tones) {
  if (flow.fires.length === 0) return;
  const hot = st.light ? mix(tone.ink, [0, 0, 0], 0.55) : mix(tone.ink, [255, 255, 255], 0.86);
  c.strokeStyle = rgba(hot);
  c.fillStyle = rgba(hot);
  net.steps.forEach((s, i) => {
    const p = net.placed[i];
    const { y, t } = p;
    if (!y || !t) return;
    const z = net.zones.find((v) => p.x0 >= v.x0 - 1 && p.x1 <= v.x1 + 1);
    if (!z) return;
    s.comps.forEach((q, k) => {
      let a = 0;
      for (const f of flow.fires) a = Math.max(a, fired(f, (p.x[k] - z.x0) / Math.max(1, z.x1 - z.x0)));
      if (a < 0.04) return;
      const x = p.x[k];
      c.globalAlpha = Math.min(1, a * 1.15);
      c.lineWidth = Math.min(p.unit * 0.42, 1.2 + 2.6 * a);
      c.beginPath();
      c.moveTo(x, y[q.a]);
      c.lineTo(x, y[q.b]);
      c.stroke();
      c.beginPath();
      for (const l of [q.a, q.b]) {
        const r = terminal(t[l], p.unit) + 1.8 * a;
        c.moveTo(x + r, y[l]);
        c.arc(x, y[l], r, 0, TAU);
      }
      c.fill();
    });
  });
  c.globalAlpha = 1;
}
