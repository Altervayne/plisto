/*
 * The bed Mosaic's floor is laid on, drawn once per floor: raked lime mortar with the whole design set out on it the
 * way a workshop did, circles and rays scored with a compass and a rule, borders snapped with a chalked cord, then
 * every figure painted in thin colour as the guide for its stones. It is what shows wherever the floor is not laid.
 *
 * The drawing walks the same strips and grids as the stones, so a stone lands on the shape painted for it.
 */

// -- Local Imports --
import { CHAIN, LINK, chainOf, frameStrip, leafWidth, leaves, ringStrip, scaleGrid, sidesOf, strand, taper, twistOf, wave, waves, wheelRings } from "./motifs";
import { SCALE, SCROLL, wheelSpan } from "./pave";
import { growRect } from "./plan";
import { TAU, mix, rgba } from "../../shared/lines";

// -- Type Imports --
import type { Pt } from "./mason";
import type { Strip } from "./motifs";
import type { FloorPlan } from "./plan";
import type { StoneBox } from "./stones";
import type { LineCtx } from "../../shared/lines";
import type { MockRgb } from "../../shared/mockStage";

/** The mortar: broad lighter and darker patches, trowel sweeps, and grit. */
function* mortar(c: LineCtx, p: FloorPlan, box: StoneBox, R: () => number) {
  const light = mix(box.bed, [255, 248, 235], 0.3);
  const deep = mix(box.bed, [0, 0, 0], 0.4);
  c.fillStyle = rgba(box.bed);
  c.fillRect(0, 0, p.w, p.h);
  c.lineCap = "round";
  const sweeps = Math.round((p.w * p.h) / 620);
  for (let i = 0; i < sweeps; i++) {
    const x = R() * p.w;
    const y = R() * p.h;
    const r = 18 + R() * 60;
    const a = -0.7 + R() * 0.8;
    c.strokeStyle = rgba(R() < 0.5 ? light : deep, 0.05 + R() * 0.1);
    c.lineWidth = 0.6 + R() * R() * 5;
    c.beginPath();
    c.arc(x, y + r, r, a - Math.PI / 2 - 0.5, a - Math.PI / 2 + 0.2 + R() * 0.5);
    c.stroke();
    if (i % 300 === 299) yield;
  }
  const grit = Math.round((p.w * p.h) / 90);
  for (let i = 0; i < grit; i++) {
    const s = 0.5 + R() * R() * 1.7;
    c.fillStyle = rgba(R() < 0.45 ? light : deep, 0.2 + R() * 0.4);
    c.fillRect(R() * p.w, R() * p.h, s, s * (0.6 + R() * 0.6));
    if (i % 3000 === 2999) yield;
  }
}

export function* drawBed(c: LineCtx, p: FloorPlan, box: StoneBox, R: () => number): Generator<void, void> {
  const u = p.u;
  yield* mortar(c, p, box, R);
  yield;

  const trace = (pts: readonly Pt[], close = false) => {
    c.beginPath();
    pts.forEach((q, i) => (i ? c.lineTo(q[0], q[1]) : c.moveTo(q[0], q[1])));
    if (close) c.closePath();
  };
  /** A thin coat of colour, laid twice and never quite on its line. */
  const wash = (pts: readonly Pt[], col: readonly number[], a: number) => {
    for (let k = 0; k < 2; k++) {
      c.fillStyle = rgba(col, a * (0.6 + R() * 0.4));
      trace(pts.map((q): Pt => [q[0] + (R() - 0.5) * u * 0.28, q[1] + (R() - 0.5) * u * 0.28]), true);
      c.fill();
    }
  };
  /** A brush line that swells, thins and runs dry. */
  const brush = (pts: readonly Pt[], col: readonly number[], width: number, a: number) => {
    c.lineCap = "round";
    c.lineJoin = "round";
    const run = 5;
    for (let i = 0; i < pts.length - 1; i += run) {
      c.strokeStyle = rgba(col, a * (0.72 + R() * 0.28));
      c.lineWidth = width * (0.7 + R() * 0.6);
      trace(pts.slice(i, i + run + 1));
      c.stroke();
    }
  };
  /** A scored line: a dark groove with its lit lip. */
  const score = (draw: () => void, a = 1) => {
    c.lineWidth = 1.5;
    c.strokeStyle = rgba(mix(box.bed, [0, 0, 0], 0.72), 0.75 * a);
    draw();
    c.stroke();
    c.save();
    c.translate(0.9, 0.9);
    c.lineWidth = 0.7;
    c.strokeStyle = rgba(mix(box.bed, [255, 250, 238], 0.6), 0.6 * a);
    draw();
    c.stroke();
    c.restore();
  };
  const circle = (x: number, y: number, r: number) => () => {
    c.beginPath();
    c.arc(x, y, r, 0, TAU);
  };
  /** A cord snapped against the mortar: a broken row of chalk. */
  const cord = (a: Pt, b: Pt) => {
    const l = Math.hypot(b[0] - a[0], b[1] - a[1]);
    for (let s = 0; s < l; s += 2.2) {
      if (R() < 0.22) continue;
      const k = s / l;
      c.fillStyle = rgba(box.chalk, 0.16 + R() * 0.42);
      c.fillRect(a[0] + (b[0] - a[0]) * k + (R() - 0.5) * 1.5, a[1] + (b[1] - a[1]) * k + (R() - 0.5) * 1.5, 0.8 + R() * 1.2, 0.8 + R());
    }
  };
  const along = (st: Strip, d: number, s0 = 0, s1 = st.len, step = 6): Pt[] => {
    const n = Math.max(2, Math.round((s1 - s0) / step));
    return Array.from({ length: n + 1 }, (_, i) => st.at(s0 + ((s1 - s0) * i) / n, d));
  };

  const [a, b, d] = box.marbles;
  const [r0, r1] = wheelSpan(p);
  const outer = p.rim;

  // The outer field: a cord grid and the scales set on it.
  const sr = SCALE * u;
  c.save();
  c.beginPath();
  c.rect(0, 0, p.w, p.foot);
  c.arc(p.cx, p.cy, p.skirt, 0, TAU);
  c.clip("evenodd");
  let done = 0;
  for (const q of scaleGrid(p.w, p.foot, sr).reverse()) {
    if (Math.hypot(q.x - p.cx, q.y - p.cy) < p.skirt - sr * 1.6) continue;
    const mar = box.marbles[q.kind];
    const fan = (r: number) => Array.from({ length: 19 }, (_, i): Pt => [q.x - Math.cos((i / 18) * Math.PI) * r, q.y - Math.sin((i / 18) * Math.PI) * r]);
    c.fillStyle = rgba(box.bed, 0.8);
    trace(fan(sr), true);
    c.fill();
    wash(fan(sr * 0.76), mar.base.front, 0.46);
    wash(fan(sr * 0.4), mar.deep.front, 0.5);
    brush(fan(sr), box.earth, u * 0.24, 0.85);
    if (++done % 14 === 0) yield;
  }
  yield;
  for (let x = 0; x < p.w; x += sr) cord([x, 0], [x, p.foot]);
  for (let y = p.foot + sr * 0.4; y > 0; y -= sr) cord([0, y], [p.w, y]);
  yield;
  // The border along the edge stops at the wheel, as its stones do.
  if (p.chain > 0) {
    const q = growRect([0, 0, p.w, p.foot], -p.chain);
    c.fillStyle = rgba(box.bed, 0.85);
    for (const x of [0, p.w - p.chain]) c.fillRect(x, 0, p.chain, p.foot);
    for (const y of [0, p.foot - p.chain]) c.fillRect(0, y, p.w, p.chain);
    for (const side of sidesOf(q, p.chain)) {
      const links = chainOf(side.len, p.chain) / LINK;
      const l = side.len / links;
      const e = (3.4 * p.chain) / CHAIN;
      for (let i = 0; i < links; i++) {
        const s = (i + 0.5) * l;
        const v = p.chain / 2;
        const pts = [side.at(s - e, v), side.at(s, v - e), side.at(s + e, v), side.at(s, v + e)];
        wash(pts, a.base.front, 0.5);
        brush([...pts, pts[0]], box.earth, u * 0.22, 0.85);
      }
    }
    for (const k of [0, 1 / CHAIN, 1 - 1 / CHAIN, 1]) {
      const e = p.chain * k;
      cord([0, e], [p.w, e]);
      cord([0, p.foot - e], [p.w, p.foot - e]);
      cord([e, 0], [e, p.foot]);
      cord([p.w - e, 0], [p.w - e, p.foot]);
    }
  }
  c.restore();

  // The wheel: rays and circles scored first, then the triangles in thin colour.
  c.save();
  c.beginPath();
  c.arc(p.cx, p.cy, p.skirt, 0, TAU);
  c.clip();
  const step = TAU / p.sectors;
  const rings = wheelRings(r0, r1, p.sectors);
  const figures = function* (rings: readonly number[]) {
    for (let k = 0; k + 1 < rings.length; k++) {
    const h = rings[k + 1] - rings[k];
    for (let i = 0; i < p.sectors; i++) {
      const mid = (i + (k % 2) / 2) * step - Math.PI / 2;
      const side = (e: number) =>
        Array.from({ length: 7 }, (_, j): Pt => {
          const t = j / 6;
          const w = mid + (e * step * taper(t)) / 2;
          return [p.cx + Math.cos(w) * (rings[k] + h * t), p.cy + Math.sin(w) * (rings[k] + h * t)];
        });
      const l = side(-1);
      const r = side(1).reverse();
      wash([...l, ...r], box.marbles[k % 3].base.front, 0.5);
      brush([...l, ...r], box.earth, Math.max(0.9, h * 0.035), 0.8);
      }
      yield;
    }
  };
  yield* figures(rings);
  if (p.skirt > outer) {
    const wide = wheelRings(outer, p.skirt - u * 1.6, p.sectors);
    yield* figures(wide);
    for (const r of wide) score(circle(p.cx, p.cy, r), 0.8);
  }
  score(() => {
    c.beginPath();
    for (let i = 0; i < p.sectors * 2; i++) {
      const w = (i / 2) * step - Math.PI / 2;
      c.moveTo(p.cx + Math.cos(w) * r0 * 0.9, p.cy + Math.sin(w) * r0 * 0.9);
      c.lineTo(p.cx + Math.cos(w) * p.skirt, p.cy + Math.sin(w) * p.skirt);
    }
  }, 0.55);
  for (const r of rings) score(circle(p.cx, p.cy, r), 0.8);

  yield;

  // The scroll: a coat under the band, the waves in one stroke each.
  const w = SCROLL * u;
  const st = ringStrip(p.cx, p.cy, r1 + u * 0.8, w);
  c.strokeStyle = rgba(box.bed);
  c.lineWidth = outer - r1;
  circle(p.cx, p.cy, (outer + r1) / 2)();
  c.stroke();
  c.strokeStyle = rgba(a.base.front, 0.22);
  c.stroke();
  const n = waves(st.len, w);
  for (let k = 0; k < n; k++) {
    const pts = wave(w, st.len / n, k).map((q) => st.at(q[0], q[1]));
    brush(pts, a.base.front, u * 0.8, 0.55);
    brush(pts, box.earth, u * 0.3, 0.9);
  }
  c.restore();
  score(circle(p.cx, p.cy, r1));
  score(circle(p.cx, p.cy, outer));

  yield;

  // The twist and what it goes round.
  const twist = function* (ts: Strip) {
    const t = twistOf(ts.len, p.twist);
    brush(along(ts, p.twist / 2), box.bed, p.twist, 1);
    for (const side of [-1, 1]) {
      const col: MockRgb = (side === 1 ? (p.corner ? b : a) : p.corner ? d : b).base.front;
      for (let k = 0; k < t.loops; k++) {
        const pts = strand(t, p.twist, k, side, 10).map((q) => ts.at(q[0], q[1]));
        c.globalAlpha = 0.5;
        brush(pts, col, t.half * 1.7, 0.7);
        c.globalAlpha = 1;
        for (const e of [-1, 1]) {
          const edge = strand(t, p.twist, k, side, 10).map((q) => ts.at(q[0], q[1] + e * t.half));
          brush(edge, box.earth, u * 0.2, 0.85);
        }
        if (k % 10 === 9) yield;
      }
    }
    score(() => trace(along(ts, 0), true));
    score(() => trace(along(ts, p.twist), true));
  };
  if (p.corner) {
    c.fillStyle = rgba(box.bed);
    circle(p.cx, p.cy, r0)();
    c.fill();
    yield* twist(ringStrip(p.cx, p.cy, p.hub, p.twist));
    for (const l of [...leaves(p.hub)].reverse()) {
      const edge = (e: number) =>
        Array.from({ length: 13 }, (_, i): Pt => {
          const t = i / 12;
          const q = l.from + (l.to - l.from) * t;
          const o = e * l.half * leafWidth(t);
          return [p.cx + Math.cos(l.a) * q - Math.sin(l.a) * o, p.cy + Math.sin(l.a) * q + Math.cos(l.a) * o];
        });
      const pts = [...edge(-1), ...edge(1).reverse()];
      c.fillStyle = rgba(box.bed);
      trace(pts, true);
      c.fill();
      wash(pts, (l.crown ? a : b).base.front, 0.42);
      brush(pts, box.earth, u * 0.26, 0.9);
    }
    for (const k of [0.2, 0.7, 0.97]) score(circle(p.cx, p.cy, p.hub * k), 0.6);
    c.fillStyle = rgba(mix(box.bed, [0, 0, 0], 0.8));
    c.beginPath();
    c.arc(p.cx, p.cy, 2.4, 0, TAU);
    c.fill();
  } else {
    yield* twist(frameStrip(growRect(p.mat, u * 1.5), u * 2.4, p.twist));
    cord([p.cx, 0], [p.cx, p.foot]);
    cord([0, p.cy], [p.w, p.cy]);
  }
}
