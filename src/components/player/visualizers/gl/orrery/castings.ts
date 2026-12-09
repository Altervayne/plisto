/*
 * Draws the Orrery's furniture: each casting as a cast shadow, a polished brass rim and a calm grained field with an
 * engraved line (blackened in the dark theme, silvered in the light one), and the crank's ratchet turning one tooth
 * per notch in a well round the play button. The geometry comes from ./furniture.
 */

// -- Local Imports --
import { tracePart } from "./furniture";
import { TAU, circle, screw } from "./shapes";

// -- Type Imports --
import type { Casting, Crank } from "./furniture";
import type { Ctx2D } from "./shapes";

// The crank's ratchet: teeth on the wheel, and the crank turn one notch is.
export const TEETH = 24;
export const NOTCH = 0.11;

/** What a casting is drawn with this frame. */
export interface Brass {
  ctx: Ctx2D;
  s: number;
  dpr: number;
  light: boolean;
  grain: CanvasPattern | null;
}

/** Draws one casting. Its parts are filled as one shape at each step, so overlapping parts read as one piece. */
export function drawCasting(b: Brass, cast: Casting) {
  const { ctx, s, dpr, light, grain } = b;
  if (cast.alpha <= 0) return;
  const box = cast.box;
  const path = (d: number) => {
    ctx.beginPath();
    for (const p of cast.parts) tracePart(ctx, p, d);
  };
  ctx.save();
  ctx.globalAlpha = cast.alpha;
  ctx.shadowColor = `rgba(0, 0, 8, ${light ? 0.22 : 0.62})`;
  ctx.shadowBlur = 10 * s * dpr;
  ctx.shadowOffsetX = 3 * s * dpr;
  ctx.shadowOffsetY = 5 * s * dpr;
  path(-0.7);
  ctx.fillStyle = light ? "#7f6330" : "#0a0603";
  ctx.fill();
  ctx.shadowColor = "transparent";
  const rg = ctx.createLinearGradient(box[0], box[1], box[0] + box[3] * 0.45, box[1] + box[3]);
  if (light) {
    rg.addColorStop(0, "#fff8dc");
    rg.addColorStop(0.4, "#dcb962");
    rg.addColorStop(1, "#94702c");
  } else {
    rg.addColorStop(0, "#ffe7a6");
    rg.addColorStop(0.4, "#c2913e");
    rg.addColorStop(1, "#5c3f14");
  }
  path(0);
  ctx.fillStyle = rg;
  ctx.fill();
  const fg = ctx.createLinearGradient(0, box[1], 0, box[1] + box[3]);
  if (light) {
    fg.addColorStop(0, "#f8f6ef");
    fg.addColorStop(1, "#e9e5d9");
  } else {
    fg.addColorStop(0, "#2b2011");
    fg.addColorStop(1, "#19120a");
  }
  const field = (d: number) => {
    path(d);
    ctx.fillStyle = fg;
    ctx.fill();
    if (grain) {
      ctx.fillStyle = grain;
      ctx.fill();
    }
  };
  field(2.2 * s);
  path(5.4 * s);
  ctx.fillStyle = light ? "rgba(128, 96, 34, 0.5)" : "rgba(232, 190, 110, 0.34)";
  ctx.fill();
  field(5.4 * s + 0.9);
  for (const [x, y, slot] of cast.screws) screw(ctx, x, y, 3.1 * s, slot);
  ctx.restore();
}

/** Draws the crank's casting, the rule's divisions and the ratchet at `notch`, a crank turn in notches of NOTCH. */
export function drawCrank(b: Brass, k: Crank, notch: number) {
  const { ctx, s, light } = b;
  const { px, py, hub, tip, well, round, seek } = k;
  drawCasting(b, k.casting);
  if (k.casting.alpha <= 0) return;
  ctx.save();
  ctx.globalAlpha = k.casting.alpha;
  // The rule's divisions, engraved between the two times and stopped short of the boss.
  const y1 = seek[1] + seek[3] + 1.5;
  const x0 = seek[0] + 44;
  const x1 = seek[0] + seek[2] - 44;
  const count = Math.max(10, Math.round((x1 - x0) / 9 / 5) * 5);
  ctx.strokeStyle = light ? "rgba(70, 56, 30, 0.5)" : "rgba(236, 196, 120, 0.42)";
  ctx.lineWidth = 0.9;
  ctx.beginPath();
  for (let i = 0; i <= count; i++) {
    const x = x0 + ((x1 - x0) * i) / count;
    if (Math.abs(x - px) < round + 5) continue;
    ctx.moveTo(x, y1);
    ctx.lineTo(x, y1 - (i % 5 ? 4 : 8));
  }
  ctx.stroke();
  // The well: the ratchet turns one tooth per notch under a blued click.
  circle(ctx, px, py, well);
  const wg = ctx.createRadialGradient(px, py, hub, px, py, well);
  wg.addColorStop(0, light ? "#5d5648" : "#050402");
  wg.addColorStop(1, light ? "#8d8470" : "#120d06");
  ctx.fillStyle = wg;
  ctx.fill();
  ctx.lineWidth = 1;
  ctx.strokeStyle = light ? "rgba(60, 44, 14, 0.7)" : "rgba(0, 0, 0, 0.9)";
  ctx.stroke();
  const turn = (notch / NOTCH) * (TAU / TEETH);
  const root = hub + 2 * s;
  ctx.beginPath();
  for (let i = 0; i < TEETH; i++) {
    const q = turn + (i / TEETH) * TAU;
    const q1 = q + (TAU / TEETH) * 0.92;
    ctx.lineTo(px + Math.cos(q) * tip, py + Math.sin(q) * tip);
    ctx.lineTo(px + Math.cos(q1) * root, py + Math.sin(q1) * root);
  }
  ctx.closePath();
  const tg = ctx.createLinearGradient(px - tip, py - tip, px + tip, py + tip);
  tg.addColorStop(0, "#f1f4f8");
  tg.addColorStop(0.5, "#8e99a6");
  tg.addColorStop(1, "#3d444e");
  ctx.fillStyle = tg;
  ctx.fill();
  ctx.lineWidth = 0.6;
  ctx.strokeStyle = "rgba(10, 12, 16, 0.8)";
  ctx.stroke();
  // The hub under the play glyph: a plain polished cap, so the glyph reads.
  circle(ctx, px, py, hub + 0.5);
  const hg = ctx.createLinearGradient(px - hub, py - hub, px + hub, py + hub);
  if (light) {
    hg.addColorStop(0, "#fbf9f2");
    hg.addColorStop(1, "#e2ddce");
  } else {
    hg.addColorStop(0, "#3a2c16");
    hg.addColorStop(1, "#1b140a");
  }
  ctx.fillStyle = hg;
  ctx.fill();
  ctx.lineWidth = 1.2 * s;
  ctx.strokeStyle = light ? "#b08a3c" : "#a87a2c";
  ctx.stroke();
  // The click rides up a tooth's back and drops; its lift follows how far into the notch the wheel is.
  const part = (((notch / NOTCH) % 1) + 1) % 1;
  const lift = part * 0.2;
  const qa = -Math.PI / 2 - 0.62;
  const ax = px + Math.cos(qa) * (well + 3.5 * s);
  const ay = py + Math.sin(qa) * (well + 3.5 * s);
  const qb = -Math.PI / 2 - 0.05;
  const bx = px + Math.cos(qb) * (tip - 2.2 * s + lift * 14 * s);
  const by = py + Math.sin(qb) * (tip - 2.2 * s + lift * 14 * s);
  ctx.lineCap = "round";
  ctx.lineWidth = 3.4 * s;
  ctx.strokeStyle = "#0a1230";
  ctx.beginPath();
  ctx.moveTo(ax, ay);
  ctx.lineTo(bx, by);
  ctx.stroke();
  ctx.lineWidth = 2.2 * s;
  ctx.strokeStyle = "#3f66c4";
  ctx.beginPath();
  ctx.moveTo(ax, ay);
  ctx.lineTo(bx, by);
  ctx.stroke();
  circle(ctx, ax, ay, 2.6 * s);
  ctx.fillStyle = "#e4c26c";
  ctx.fill();
  ctx.lineWidth = 0.6;
  ctx.strokeStyle = "#3d2608";
  ctx.stroke();
  ctx.restore();
}
