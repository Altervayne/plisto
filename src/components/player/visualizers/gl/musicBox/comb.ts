/*
 * The Music Box's working parts, drawn each frame over the turning disc: the punched projections and the flash of a
 * fresh punch, the lamp's sheen on the disc, the brass collar round the label and the spindle boss in the corner
 * place, the comb's tines, the bridge with its slot and star wheels, and the small lights a ringing tine or a beat
 * gives off.
 *
 * The parts that never move within a layout (the bridge and its slot) are built as paths once; the tines, whose tips
 * swing while they ring, are traced each frame. The lamp's sheen is filled only where it meets the stage.
 */

// -- Local Imports --
import { trackR } from "./layout";
import { LIGHT, TAU, clampTo, distToRect, mix, rgb, screw, starWheel } from "./shapes";

// -- Type Imports --
import type { MusicLayout } from "./layout";
import type { MusicMotion } from "./motion";
import type { Ctx2D } from "./shapes";

/** The comb's frame and the paths that hold still within a layout. */
export interface CombParts {
  // The bridge's unit vector, the side the tines run out on, and the bridge's own normal.
  ux: number;
  uy: number;
  nx: number;
  ny: number;
  // The bridge's width, the slot's width, and its two end screws.
  bw: number;
  sw: number;
  b0: [number, number];
  b1: [number, number];
  bridge: Path2D;
  bridgeShadow: Path2D;
  slot: Path2D;
}

/** Traces tine i, its tip swung by its ring and bent a further `off` sideways. */
function traceTine(ctx: Ctx2D, L: MusicLayout, cp: CombParts, S: MusicMotion, i: number, off: number) {
  const { ux, uy, nx, ny, bw } = cp;
  const t = S.tines[i];
  const u = t.u;
  const d = t.a * Math.sin(t.ph) * L.pitch * 0.35 + off;
  const r = trackR(L, i);
  const len = bw * (0.9 + 2.3 * u) + 8;
  const wd = L.pitch * 0.36;
  const px = L.cx + ux * r;
  const py = L.cy + uy * r;
  const ex = px - nx * (bw / 2 + len);
  const ey = py - ny * (bw / 2 + len);
  ctx.moveTo(px + ux * wd - (nx * bw) / 2, py + uy * wd - (ny * bw) / 2);
  ctx.lineTo(ex + ux * (wd * 0.75 + d), ey + uy * (wd * 0.75 + d));
  ctx.lineTo(ex - ux * (wd * 0.75 - d), ey - uy * (wd * 0.75 - d));
  ctx.lineTo(px - ux * wd - (nx * bw) / 2, py - uy * wd - (ny * bw) / 2);
  ctx.closePath();
}

/** Builds the comb's frame and its still paths for a layout. */
export function buildComb(L: MusicLayout): CombParts {
  const { cx, cy, A, r0, span, N } = L;
  const ux = Math.cos(A);
  const uy = Math.sin(A);
  const nx = -uy * L.side;
  const ny = ux * L.side;
  const bnx = -uy;
  const bny = ux;
  const bw = clampTo(L.pitch * 3.8, 36, 58);
  const sw = bw * 0.42;
  const b0: [number, number] = [cx + ux * (r0 + 4), cy + uy * (r0 + 4)];
  const b1: [number, number] = [cx + ux * (r0 + span + 18), cy + uy * (r0 + span + 18)];
  const bridgeAt = (ox: number, oy: number) => {
    const p = new Path2D();
    p.moveTo(b0[0] + (bnx * bw) / 2 + ox, b0[1] + (bny * bw) / 2 + oy);
    p.lineTo(b1[0] + (bnx * bw) / 2 + ox, b1[1] + (bny * bw) / 2 + oy);
    p.arc(b1[0] + ox, b1[1] + oy, bw / 2, A + Math.PI / 2, A - Math.PI / 2, true);
    p.lineTo(b0[0] - (bnx * bw) / 2 + ox, b0[1] - (bny * bw) / 2 + oy);
    p.arc(b0[0] + ox, b0[1] + oy, bw / 2, A - Math.PI / 2, A + Math.PI / 2, true);
    p.closePath();
    return p;
  };
  const slot = new Path2D();
  const s0 = trackR(L, -0.5);
  const s1 = trackR(L, N - 0.5);
  slot.moveTo(cx + ux * s0 + (nx * sw) / 2, cy + uy * s0 + (ny * sw) / 2);
  slot.lineTo(cx + ux * s1 + (nx * sw) / 2, cy + uy * s1 + (ny * sw) / 2);
  slot.lineTo(cx + ux * s1 - (nx * sw) / 2, cy + uy * s1 - (ny * sw) / 2);
  slot.lineTo(cx + ux * s0 - (nx * sw) / 2, cy + uy * s0 - (ny * sw) / 2);
  slot.closePath();
  return { ux, uy, nx, ny, bw, sw, b0, b1, bridge: bridgeAt(0, 0), bridgeShadow: bridgeAt(4, 7), slot };
}

/** How much a mark at (px, py) shows: it fades out where the disc passes under a text block lying over it. */
function underFar(L: MusicLayout, px: number, py: number) {
  let k = 1;
  for (const q of L.far) k *= clampTo((distToRect(px, py, q) - 6) / 34, 0, 1);
  return k;
}

/** The projections riding on the disc, then the flash of each fresh punch at the bridge. */
export function drawNotes(ctx: Ctx2D, L: MusicLayout, S: MusicMotion, lt: number) {
  const { cx, cy } = L;
  const rot = S.rot;
  const tw = Math.max(3, L.pitch * 0.42);
  const pit = lt > 0.5 ? "rgba(40, 32, 24, 0.85)" : "rgba(0, 0, 0, 0.9)";
  const rim = lt > 0.5 ? "rgba(255, 255, 255, 0.7)" : "rgba(255, 255, 255, 0.12)";
  // A punched slot with its tab bent down; the lip catches the light on the lamp side.
  ctx.save();
  ctx.translate(cx, cy);
  ctx.rotate(rot);
  for (const n of S.notes) {
    const r = trackR(L, n.track);
    const wa = n.p + rot;
    let fade = n.keep ? 1 : Math.min(1, n.age / 0.08) * clampTo((TAU - n.trav) / 0.5, 0, 1);
    if (L.far.length) fade *= underFar(L, cx + Math.cos(wa) * r, cy + Math.sin(wa) * r);
    if (fade <= 0.01) continue;
    const len = (n.big ? 4.6 : 2.3) * tw;
    const lit = 0.5 + 0.5 * Math.cos(wa - LIGHT - Math.PI / 2);
    ctx.save();
    ctx.rotate(n.p);
    ctx.translate(r, 0);
    ctx.globalAlpha = fade;
    // A beat is a long staple across the three outer tracks, so the beats line up as spokes round the disc.
    const rw = n.big ? L.pitch * 2.7 : tw;
    const tl = n.big ? tw * 1.3 : len;
    ctx.fillStyle = pit;
    ctx.fillRect(-rw / 2, -tl / 2, rw, tl);
    ctx.fillStyle = rgb([mix(150, 255, lit), mix(150, 244, lit), mix(150, 214, lit)], 0.9);
    ctx.fillRect(-rw / 2, tl / 2 - 1.8, rw, 2);
    ctx.fillStyle = rim;
    ctx.fillRect(-rw / 2 - 1, -tl / 2 - 1, rw + 2, 1);
    ctx.restore();
  }
  ctx.globalAlpha = 1;
  ctx.restore();

  ctx.globalCompositeOperation = "lighter";
  for (const n of S.notes) {
    if (n.keep || n.age > 0.25) continue;
    const r = trackR(L, n.track);
    const wa = n.p + rot;
    const px = cx + Math.cos(wa) * r;
    const py = cy + Math.sin(wa) * r;
    const k = (1 - n.age / 0.25) * underFar(L, px, py);
    const g = ctx.createRadialGradient(px, py, 0, px, py, tw * 4);
    g.addColorStop(0, `rgba(255, 236, 200, ${0.7 * k})`);
    g.addColorStop(1, "rgba(255, 236, 200, 0)");
    ctx.fillStyle = g;
    ctx.fillRect(px - tw * 4, py - tw * 4, tw * 8, tw * 8);
  }
  ctx.globalCompositeOperation = "source-over";
}

// The sheen's stops round the disc: two warm lobes along the lamp, two dark ones across it.
const SHEEN: readonly [number, number, boolean][] = [
  [0, 0.9, true],
  [0.06, 0.2, true],
  [0.18, 0, false],
  [0.25, 1, false],
  [0.32, 0, false],
  [0.44, 0.2, true],
  [0.5, 0.7, true],
  [0.56, 0.2, true],
  [0.68, 0, false],
  [0.75, 1, false],
  [0.82, 0, false],
  [0.94, 0.2, true],
  [1, 0.9, true],
];

/** The lamp's still sheen on the turning disc, the brass collar round the label, and the corner place's spindle. */
export function drawSheenAndCollar(ctx: Ctx2D, L: MusicLayout, S: MusicMotion, lt: number, W: number, H: number) {
  const { cx, cy, R, r0 } = L;
  ctx.save();
  ctx.beginPath();
  ctx.arc(cx, cy, R, 0, TAU);
  ctx.arc(cx, cy, r0 + 6, 0, TAU, true);
  ctx.clip("evenodd");
  const cg = ctx.createConicGradient(LIGHT, cx, cy);
  const wk = (lt > 0.5 ? 0.6 : 0.32) * (0.6 + 0.6 * S.loud);
  const bk = lt > 0.5 ? 0.12 : 0.3;
  for (const [p, a, warm] of SHEEN) cg.addColorStop(p, warm ? `rgba(255, 246, 225, ${a * wk})` : `rgba(0, 0, 0, ${a * bk})`);
  ctx.globalCompositeOperation = lt > 0.5 ? "soft-light" : "screen";
  ctx.fillStyle = cg;
  const x0 = Math.max(0, cx - R);
  const y0 = Math.max(0, cy - R);
  const x1 = Math.min(W, cx + R);
  const y1 = Math.min(H, cy + R);
  if (x1 > x0 && y1 > y0) ctx.fillRect(x0, y0, x1 - x0, y1 - y0);
  ctx.globalCompositeOperation = "source-over";
  ctx.restore();

  ctx.lineWidth = 9;
  const col = ctx.createConicGradient(LIGHT, cx, cy);
  col.addColorStop(0, "#fff0c0");
  col.addColorStop(0.2, "#b98a3a");
  col.addColorStop(0.5, "#f0d08a");
  col.addColorStop(0.75, "#7a5420");
  col.addColorStop(1, "#fff0c0");
  ctx.strokeStyle = "rgba(0, 0, 0, 0.45)";
  ctx.beginPath();
  ctx.arc(cx + 2, cy + 3, r0 - 2, 0, TAU);
  ctx.stroke();
  ctx.strokeStyle = col;
  ctx.beginPath();
  ctx.arc(cx, cy, r0 - 4, 0, TAU);
  ctx.stroke();
  // With no cover over it, the spindle shows: a turned steel boss with a blued screw, turning with the disc.
  if (L.corner) {
    const rb = r0 * 0.3;
    const bg = ctx.createRadialGradient(cx - rb * 0.35, cy - rb * 0.4, rb * 0.1, cx, cy, rb);
    bg.addColorStop(0, "#f4f7fa");
    bg.addColorStop(0.5, "#9aa3ae");
    bg.addColorStop(1, "#3a4049");
    ctx.fillStyle = "rgba(0, 0, 0, 0.45)";
    ctx.beginPath();
    ctx.arc(cx + 2, cy + 3, rb, 0, TAU);
    ctx.fill();
    ctx.fillStyle = bg;
    ctx.beginPath();
    ctx.arc(cx, cy, rb, 0, TAU);
    ctx.fill();
    ctx.strokeStyle = "rgba(20, 24, 32, 0.6)";
    ctx.lineWidth = 0.8;
    ctx.stroke();
    screw(ctx, cx, cy, rb * 0.48, S.rot + 0.6, true);
  }
}

/** The comb's tines out from under the bridge, then the bridge, its slot and the star wheels. */
export function drawComb(ctx: Ctx2D, L: MusicLayout, cp: CombParts, S: MusicMotion, lt: number) {
  const { cx, cy, A, N } = L;
  const { ux, uy, nx, ny, bw, sw, b0 } = cp;
  ctx.fillStyle = `rgba(0, 0, 0, ${mix(0.5, 0.28, lt)})`;
  const comb = () => {
    ctx.beginPath();
    for (let i = 0; i < N; i++) traceTine(ctx, L, cp, S, i, 0);
  };
  ctx.save();
  ctx.translate(3, 5);
  comb();
  ctx.fill();
  ctx.restore();
  // A ringing tine shows as a faint blur either side of its rest.
  ctx.fillStyle = "rgba(214, 224, 236, 0.28)";
  ctx.beginPath();
  for (let i = 0; i < N; i++) {
    const t = S.tines[i];
    const e = t.a * L.pitch * 0.35;
    if (e > 0.5) {
      traceTine(ctx, L, cp, S, i, e);
      traceTine(ctx, L, cp, S, i, -e);
    }
  }
  ctx.fill();
  const tg = ctx.createLinearGradient(b0[0] - nx * bw * 2.5, b0[1] - ny * bw * 2.5, b0[0], b0[1]);
  tg.addColorStop(0, "#6a7380");
  tg.addColorStop(0.6, "#b8c1cc");
  tg.addColorStop(1, "#eef2f6");
  ctx.fillStyle = tg;
  comb();
  ctx.fill();
  ctx.strokeStyle = "rgba(20, 24, 32, 0.45)";
  ctx.lineWidth = 0.7;
  ctx.stroke();

  // Bridge: polished steel with a slot over the star wheels.
  ctx.fillStyle = `rgba(0, 0, 0, ${mix(0.55, 0.3, lt)})`;
  ctx.fill(cp.bridgeShadow);
  const bg = ctx.createLinearGradient(b0[0] - (nx * bw) / 2, b0[1] - (ny * bw) / 2, b0[0] + (nx * bw) / 2, b0[1] + (ny * bw) / 2);
  const st = lt > 0.5 ? ["#8b929c", "#f4f6f8", "#c5cad1", "#7b828c"] : ["#3c424b", "#e6ebf0", "#8e97a2", "#2b3037"];
  bg.addColorStop(0, st[0]);
  bg.addColorStop(0.18, st[1]);
  bg.addColorStop(0.5, st[2]);
  bg.addColorStop(1, st[3]);
  ctx.fillStyle = bg;
  ctx.fill(cp.bridge);
  ctx.strokeStyle = "rgba(255, 255, 255, 0.5)";
  ctx.lineWidth = 1;
  ctx.stroke(cp.bridge);
  ctx.fillStyle = "#0a0b0d";
  ctx.fill(cp.slot);
  const sr = Math.min(L.pitch * 0.62, sw * 0.6);
  for (let i = 0; i < N; i++) {
    const r = trackR(L, i);
    starWheel(ctx, cx + ux * r, cy + uy * r, sr, A + S.tines[i].star);
  }
  screw(ctx, b0[0], b0[1], bw * 0.2, A + 0.7, true);
  screw(ctx, cp.b1[0], cp.b1[1], bw * 0.2, A + 2.1, true);
}

/** Ringing tines glint and the beat blooms on the bridge; both are small and added in light. */
export function drawCombLights(ctx: Ctx2D, L: MusicLayout, cp: CombParts, S: MusicMotion) {
  const { cx, cy, N } = L;
  const { ux, uy, nx, ny, bw } = cp;
  ctx.globalCompositeOperation = "lighter";
  const gr = L.pitch * 2.4;
  for (let i = 0; i < N; i++) {
    const t = S.tines[i];
    if (t.a < 0.05) continue;
    const r = trackR(L, i);
    const px = cx + ux * r - nx * (bw / 2 + 6);
    const py = cy + uy * r - ny * (bw / 2 + 6);
    const g = ctx.createRadialGradient(px, py, 0, px, py, gr);
    g.addColorStop(0, `rgba(255, 240, 210, ${t.a * 0.65})`);
    g.addColorStop(1, "rgba(255, 240, 210, 0)");
    ctx.fillStyle = g;
    ctx.fillRect(px - gr, py - gr, gr * 2, gr * 2);
  }
  if (S.beatEnv > 0.01) {
    const r = trackR(L, N - 2);
    const px = cx + ux * r;
    const py = cy + uy * r;
    const br = bw * 2.4;
    const g = ctx.createRadialGradient(px, py, 0, px, py, br);
    g.addColorStop(0, `rgba(255, 226, 170, ${S.beatEnv * 0.4})`);
    g.addColorStop(1, "rgba(255, 226, 170, 0)");
    ctx.fillStyle = g;
    ctx.fillRect(px - br, py - br, br * 2, br * 2);
  }
  ctx.globalCompositeOperation = "source-over";
}
