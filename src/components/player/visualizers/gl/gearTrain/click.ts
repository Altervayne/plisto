/*
 * The Gear Train's click: a short steel pawl pivoted in the clear spot beside the root's teeth, its arm steep to
 * them, pressed by a blued spring from a screw further out. It is a rigid part: each frame it rests at the lowest
 * angle where its whole outline clears the tooth profile, so it lifts over a tooth and drops into the next gap as
 * the root is notched on, and never crosses a tooth.
 */

// -- Local Imports --
import { screwAt } from "./shapes";

// -- Type Imports --
import type { Pawl } from "./placement";
import type { Ctx2D } from "./shapes";

/** The pawl's shape for one layout: its pivot, rest direction, length, outline and path. */
export interface ClickShape {
  hx: number;
  hy: number;
  R0: number;
  N0: number;
  mu: number;
  ox: number;
  oy: number;
  // The tip's angle round the hub.
  ta: number;
  a0: number;
  len: number;
  wd: number;
  // Which way of turning lifts the tip off the hub.
  up: number;
  pts: [number, number][];
  // The outline as a path, built on the first draw.
  path: Path2D | null;
}

// The gap the pawl keeps from the teeth, in modules.
const GAP = 0.45;
const QUAD_STEPS = 48;
const SOLVE_STEPS = 22;

/** The root's tooth tip radius at angle a, with the root turned to ringA. */
export function toothProfile(a: number, ringA: number, R0: number, N0: number, mu: number) {
  const p = (2 * Math.PI) / N0;
  let ph = ((((a - ringA) % p) + p) % p) / p;
  if (ph > 0.5) ph -= 1;
  const q = Math.abs(ph);
  const ra = R0 + 2 * mu;
  const rr = R0 - 2.5 * mu;
  return q < 0.14 ? ra : q > 0.31 ? rr : ra + ((rr - ra) * (q - 0.14)) / 0.17;
}

/** Builds the pawl for a root of N0 teeth of module mu on (hx, hy), pivoted at `pawl`. */
export function clickShape(hx: number, hy: number, N0: number, mu: number, pawl: Pawl): ClickShape {
  const R0 = N0 * mu;
  const ra = R0 + 2 * mu;
  const ox = pawl.px;
  const oy = pawl.py;
  const ta = pawl.a - 0.2 + (7.3 * mu) / (R0 + 8 * mu);
  const tx0 = hx + Math.cos(ta) * (ra + 0.3 * mu);
  const ty0 = hy + Math.sin(ta) * (ra + 0.3 * mu);
  const a0 = Math.atan2(ty0 - oy, tx0 - ox);
  const len = Math.hypot(tx0 - ox, ty0 - oy);
  const wd = 2.6 * mu;

  const pts: [number, number][] = [];
  const quad = (x0: number, y0: number, cx: number, cy: number, x1: number, y1: number) => {
    for (let i = 0; i <= QUAD_STEPS; i++) {
      const t = i / QUAD_STEPS;
      const u = 1 - t;
      pts.push([u * u * x0 + 2 * t * u * cx + t * t * x1, u * u * y0 + 2 * t * u * cy + t * t * y1]);
    }
  };
  for (let i = 0; i <= 12; i++) {
    const a = Math.PI / 2 + (Math.PI * i) / 12;
    pts.push([Math.cos(a) * wd * 1.25, Math.sin(a) * wd * 1.25]);
  }
  quad(0, -wd * 1.25, len * 0.55, -wd * 1.1, len, -0.4 * mu);
  for (let i = 1; i < 6; i++) pts.push([len + 0.12 * i * mu, (-0.4 + 0.12 * i) * mu]);
  quad(len + 0.6 * mu, 0.2 * mu, len * 0.5, wd * 0.9, 0, wd * 1.25);

  const tipR = (ang: number) => Math.hypot(ox - hx + Math.cos(ang) * len, oy - hy + Math.sin(ang) * len);
  const up = tipR(a0 + 0.01) > tipR(a0) ? 1 : -1;
  return { hx, hy, R0, N0, mu, ox, oy, ta, a0, len, wd, up, pts, path: null };
}

/** The least gap between the pawl at angle `ang` and the teeth with the root at ringA: negative where they cross. */
export function clickClearance(k: ClickShape, ang: number, ringA: number) {
  const c = Math.cos(ang);
  const s = Math.sin(ang);
  let m = Infinity;
  for (const [lx, ly] of k.pts) {
    const x = k.ox - k.hx + c * lx - s * ly;
    const y = k.oy - k.hy + s * lx + c * ly;
    m = Math.min(m, Math.hypot(x, y) - toothProfile(Math.atan2(y, x), ringA, k.R0, k.N0, k.mu));
  }
  return m;
}

/** The pawl's angle at rest on the teeth with the root at ringA: the lowest that keeps the gap. */
export function clickAngle(k: ClickShape, ringA: number) {
  let d0 = -0.5;
  let d1 = 0.5;
  for (let i = 0; i < SOLVE_STEPS; i++) {
    const m = (d0 + d1) / 2;
    if (clickClearance(k, k.a0 + k.up * m, ringA) >= GAP * k.mu) d1 = m;
    else d0 = m;
  }
  return k.a0 + k.up * d1;
}

function pawlPath(k: ClickShape): Path2D {
  const { len, wd, mu } = k;
  const path = new Path2D();
  path.arc(0, 0, wd * 1.25, Math.PI / 2, Math.PI * 1.5);
  path.quadraticCurveTo(len * 0.55, -wd * 1.1, len, -0.4 * mu);
  path.lineTo(len + 0.6 * mu, 0.2 * mu);
  path.quadraticCurveTo(len * 0.5, wd * 0.9, 0, wd * 1.25);
  path.closePath();
  return path;
}

/** Draws the pawl at rest on the teeth, its shadow, the spring and the two screws. */
export function drawClick(ctx: Ctx2D, k: ClickShape, ringA: number, shA: number) {
  const { ox, oy, hx, hy, len, wd, mu, R0, ta } = k;
  const ang = clickAngle(k, ringA);
  k.path ??= pawlPath(k);
  const path = k.path;
  ctx.save();
  ctx.translate(ox + 2.5, oy + 4);
  ctx.rotate(ang);
  ctx.fillStyle = `rgba(0, 0, 0, ${shA * 0.7})`;
  ctx.fill(path);
  ctx.restore();
  ctx.save();
  ctx.translate(ox, oy);
  ctx.rotate(ang);
  const g = ctx.createLinearGradient(0, -wd, 0, wd);
  g.addColorStop(0, "#f4f7fa");
  g.addColorStop(0.35, "#9aa3ae");
  g.addColorStop(0.6, "#dfe4ea");
  g.addColorStop(1, "#59616c");
  ctx.fillStyle = g;
  ctx.fill(path);
  ctx.lineWidth = 0.9;
  ctx.strokeStyle = "#1e2329";
  ctx.stroke(path);
  ctx.restore();
  // The spring runs from a fixed screw further out to the back of the pawl, on the side away from the hub.
  const sa = ta + (1.5 * mu) / R0;
  const sx = hx + Math.cos(sa) * (R0 + 22 * mu);
  const sy = hy + Math.sin(sa) * (R0 + 22 * mu);
  const ca = Math.cos(ang);
  const sn = Math.sin(ang);
  const back = (s: number): [number, number] => [ox + ca * len * 0.55 - sn * s * wd * 0.95, oy + sn * len * 0.55 + ca * s * wd * 0.95];
  const b1 = back(1);
  const b2 = back(-1);
  const [bx, by] = Math.hypot(b1[0] - hx, b1[1] - hy) > Math.hypot(b2[0] - hx, b2[1] - hy) ? b1 : b2;
  const mx = (sx + bx) / 2 + Math.cos(ta + 0.9) * 2.5 * mu;
  const my = (sy + by) / 2 + Math.sin(ta + 0.9) * 2.5 * mu;
  ctx.lineCap = "round";
  ctx.beginPath();
  ctx.moveTo(sx, sy);
  ctx.quadraticCurveTo(mx, my, bx, by);
  ctx.lineWidth = 1.4 * mu;
  ctx.strokeStyle = "#0f1c4c";
  ctx.stroke();
  ctx.lineWidth = 0.6 * mu;
  ctx.strokeStyle = "#6f95ea";
  ctx.stroke();
  screwAt(ctx, ox, oy, 2 * mu, 0.7 + ox * 0.01);
  screwAt(ctx, sx, sy, 2 * mu, 0.7 + sx * 0.01);
}
