/*
 * The recorder over the feed side of the paper. Its cast, powder-coated case carries an ink cartridge per pen in the
 * pen's colour along the top and a slot on its paper edge; it is laid once per layout and palette. Over it, each
 * pen's arm leaves its motor cap, whose pointer follows the arm, and the event pen's short arm kicks into the top
 * margin on the beat.
 */

// -- Local Imports --
import { LANES, laneY } from "./layout";
import { tipOf } from "./paper";
import { dropShadow, heat, lampGlow, screwHead, seeded, shadeBy } from "../shared/analog";
import { TAU, mix, rgba } from "../shared/lines";

// -- Type Imports --
import type { ChartLayout } from "./layout";
import type { ChartPens } from "./pens";
import type { LineCtx } from "../shared/lines";
import type { MockRgb, MockStage } from "../shared/mockStage";

const caseOf = (st: MockStage): MockRgb => mix([34, 35, 40], [92, 94, 102], st.light);
const armOf = (st: MockStage): MockRgb => mix([190, 190, 198], [80, 80, 90], st.light);

/** The case with its cartridges and paper slot, the fixed part of the recorder. */
export function drawCase(c: LineCtx, st: MockStage, L: ChartLayout, cols: readonly MockRgb[]) {
  const [bx, by, bw, bh] = L.box;
  const body = caseOf(st);
  dropShadow(
    c,
    st,
    () => {
      c.fillStyle = rgba(body);
      c.beginPath();
      c.roundRect(bx, by, bw, bh, 8);
      c.fill();
    },
    16,
    6,
  );
  // A soft fall of light across the casting and a fine sand texture, no brushing.
  const g = c.createLinearGradient(bx, by, bx + bw * 0.4, by + bh);
  g.addColorStop(0, rgba(shadeBy(body, 0.14)));
  g.addColorStop(1, rgba(shadeBy(body, -0.12)));
  c.fillStyle = g;
  c.beginPath();
  c.roundRect(bx + 3, by + 3, bw - 6, bh - 6, 6);
  c.fill();
  const sr = seeded(17);
  for (let i = 0; i < (bw * bh) / 90; i++) {
    c.fillStyle = sr() < 0.5 ? "rgba(255,255,255,0.07)" : "rgba(0,0,0,0.12)";
    c.fillRect(bx + 4 + sr() * (bw - 8), by + 4 + sr() * (bh - 8), 1, 1);
  }
  c.strokeStyle = "rgba(255,255,255,0.08)";
  c.lineWidth = 1;
  c.beginPath();
  c.roundRect(bx + 0.5, by + 0.5, bw - 1, bh - 1, 8);
  c.stroke();
  const metal = mix([120, 120, 128], [180, 180, 186], st.light);
  for (const [sx, sy] of [
    [bx + 12, by + 12],
    [bx + bw - 12, by + 12],
    [bx + 12, by + bh - 12],
    [bx + bw - 12, by + bh - 12],
  ]) {
    screwHead(c, sx, sy, 4, metal, sx);
  }
  const cw = Math.min(16, (bw - 40) / 5);
  for (let k = 0; k < LANES; k++) {
    const x = bx + 20 + k * (cw + 6);
    const y = by + 22;
    c.fillStyle = rgba(shadeBy(body, -0.4));
    c.fillRect(x - 1, y - 1, cw + 2, 36);
    c.fillStyle = rgba(cols[k]);
    c.fillRect(x, y + 8, cw, 26);
    c.fillStyle = "rgba(255,255,255,0.28)";
    c.fillRect(x + 2, y + 9, 2, 24);
  }
  c.fillStyle = rgba(shadeBy(body, -0.5));
  c.fillRect(L.dir > 0 ? bx + bw - 6 : bx, L.top + 10, 6, L.bot - L.top - 20);
}

/** The pen arms, tips and motor caps, the event pen, and at night the reading lamp over the pens. */
export function drawPens(c: LineCtx, st: MockStage, L: ChartLayout, p: ChartPens, cols: readonly MockRgb[]) {
  const { mx, dir, penX, top } = L;
  const body = caseOf(st);
  const arm = rgba(armOf(st));
  const mr = Math.min(15, L.lh * 0.36);
  for (let k = 0; k < LANES; k++) {
    const yc = laneY(L, k);
    const [tx, dy] = tipOf(L, k, p.at[k]);
    const ty = yc - dy;
    const ang = Math.atan2(ty - yc, tx - mx);
    c.strokeStyle = arm;
    c.lineWidth = 1.8;
    c.beginPath();
    c.moveTo(mx, yc);
    c.lineTo(tx, ty);
    c.stroke();
    c.fillStyle = rgba(shadeBy(cols[k], -0.15));
    c.beginPath();
    c.arc(tx, ty, 3.2, 0, TAU);
    c.fill();
    c.fillStyle = "rgba(255,255,255,0.5)";
    c.beginPath();
    c.arc(tx - 1, ty - 1, 1, 0, TAU);
    c.fill();
    const mg = c.createRadialGradient(mx - mr * 0.3, yc - mr * 0.3, 1, mx, yc, mr);
    mg.addColorStop(0, rgba(shadeBy(body, 0.5)));
    mg.addColorStop(1, rgba(shadeBy(body, -0.3)));
    c.fillStyle = mg;
    c.beginPath();
    c.arc(mx, yc, mr, 0, TAU);
    c.fill();
    c.strokeStyle = rgba(cols[k], 0.9);
    c.lineWidth = 2;
    c.beginPath();
    c.arc(mx, yc, mr - 1, 0, TAU);
    c.stroke();
    c.strokeStyle = "rgba(0,0,0,0.5)";
    c.lineWidth = 1.5;
    c.beginPath();
    c.moveTo(mx, yc);
    c.lineTo(mx + Math.cos(ang) * mr * 0.8, yc + Math.sin(ang) * mr * 0.8);
    c.stroke();
  }
  const ex = penX + dir * 40;
  const ey = top + 12 - p.ev * 8;
  c.strokeStyle = arm;
  c.lineWidth = 1.4;
  c.beginPath();
  c.moveTo(mx, top + 4);
  c.lineTo(ex, ey);
  c.stroke();
  lampGlow(c, st, ex, ey, 8, [255, 190, 120], p.ev * 0.5);
  if (!st.light) lampGlow(c, st, penX + dir * 50, top - 6, 170, heat(0.8), 0.14 + 0.2 * p.lamp);
}
