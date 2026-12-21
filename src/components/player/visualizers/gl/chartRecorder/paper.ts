/*
 * Chart's paper and what is written on it. The paper carries faint fibre, lane lines, printed figures and sprocket
 * holes that ride with it, and time lines printed as the arcs the pens swing. A trace's width follows the pen's
 * speed, thin on a fast stroke and heavy on a slow one, and the ink near the pens is still wet. At night the paper
 * falls into shadow away from the lamp over the pens.
 */

// -- Local Imports --
import { HISTORY } from "./pens";
import { LANES, laneY } from "./layout";
import { seeded, shadeBy } from "../shared/analog";
import { TAU, clamp, mix, rgba } from "../shared/lines";

// -- Type Imports --
import type { ChartLayout } from "./layout";
import type { ChartPens } from "./pens";
import type { LineCtx } from "../shared/lines";
import type { MockRgb, MockStage } from "../shared/mockStage";

/** The four pens' inks: the cover's three, and a dark blue-black for the loudness. */
export const penInks = (st: MockStage, ink: readonly MockRgb[]): MockRgb[] => [ink[0], ink[1], ink[2], st.light ? [36, 36, 56] : [70, 70, 100]];

/** Where pen k's tip sits at reading v: the x its arc gives, and its offset from the lane's centre line. */
export function tipOf(L: ChartLayout, k: number, v: number): [number, number] {
  const dy = (v - 0.5) * L.lh * 1.5;
  return [L.penX + L.dir * k * 7 - L.dir * (L.armR - Math.sqrt(Math.max(0, L.armR * L.armR - dy * dy))), dy];
}

const gridOf = (st: MockStage, ink: readonly MockRgb[]) => mix(shadeBy(ink[1], -0.15), shadeBy(ink[1], -0.1), st.light);

/** The paper band with its fibre, printed grid, figures and sprocket holes. */
export function drawPaper(c: LineCtx, st: MockStage, L: ChartLayout, off: number, ink: readonly MockRgb[]) {
  const { top, bot, pxa, pxb, dir, penX, armR, yc0, lh } = L;
  const span = pxb - pxa;
  c.fillStyle = rgba(mix([214, 208, 192], [251, 249, 242], st.light));
  c.fillRect(pxa, top, span, bot - top);
  // Fibre: faint short streaks along the run of the paper.
  const fr = seeded(31);
  const fibre = st.light ? "120,110,90" : "255,250,230";
  c.lineWidth = 0.6;
  for (let i = 0, n = Math.round((span * (bot - top)) / 1000); i < n; i++) {
    const x = pxa + ((((fr() * span + dir * off) % span) + span) % span);
    const y = top + fr() * (bot - top);
    c.strokeStyle = `rgba(${fibre},${0.04 + fr() * 0.05})`;
    c.beginPath();
    c.moveTo(x, y);
    c.lineTo(x + 4 + fr() * 8, y + (fr() - 0.5));
    c.stroke();
  }
  const grid = gridOf(st, ink);
  // Arc time lines every 20 px of paper, heavier every 100.
  const ga = dir > 0 ? 0 : Math.PI;
  for (let g = off % 20; g < span + armR * 0.2; g += 20) {
    const x = penX + dir * g;
    const heavy = Math.round((off - g) / 20) % 5 === 0;
    c.strokeStyle = rgba(grid, heavy ? 0.5 : 0.2);
    c.lineWidth = heavy ? 1 : 0.6;
    c.beginPath();
    c.arc(x - dir * armR, yc0, armR, ga - 0.5, ga + 0.5);
    c.stroke();
  }
  for (let k = 0; k <= LANES; k++) {
    const y = top + 18 + k * lh;
    c.strokeStyle = rgba(grid, 0.55);
    c.lineWidth = 1;
    c.beginPath();
    c.moveTo(pxa, y);
    c.lineTo(pxb, y);
    c.stroke();
    c.strokeStyle = rgba(grid, 0.17);
    c.lineWidth = 0.6;
    for (let q = 1; q < 5; q++) {
      c.beginPath();
      c.moveTo(pxa, y + (q * lh) / 5);
      c.lineTo(pxb, y + (q * lh) / 5);
      c.stroke();
    }
  }
  // Figures printed at every heavy time line.
  c.fillStyle = rgba(grid, 0.75);
  c.font = '9px "Consolas", monospace';
  for (let g = off % 100; g < span; g += 100) {
    const n = Math.round((off - g) / 100);
    if (n >= 0) c.fillText(String(n % 1000).padStart(3, "0"), penX + dir * g + 3, top + 14);
  }
  c.fillStyle = rgba(st.ground);
  for (let g = off % 24; g < span; g += 24) {
    for (const y of [top + 5, bot - 5]) {
      c.beginPath();
      c.arc(penX + dir * g, y, 2.4, 0, TAU);
      c.fill();
    }
  }
}

/** The four traces and the event track, from the paper's history. Each pen's tip is staggered along the paper. */
export function drawTraces(c: LineCtx, st: MockStage, L: ChartLayout, p: ChartPens, cols: readonly MockRgb[]) {
  const { top, bot, pxa, pxb, dir, penX } = L;
  const span = pxb - pxa;
  c.lineCap = "round";
  // The newest written pixel, rounded down to an even index so every frame samples the same pixels.
  const newest = Math.floor(p.off) - 1;
  const top0 = newest - (((newest % 2) + 2) % 2);
  c.save();
  c.beginPath();
  c.rect(pxa, top - 20, span, bot - top + 40);
  c.clip();
  for (let k = 0; k < LANES; k++) {
    const yc = laneY(L, k);
    const base = shadeBy(cols[k], st.light ? -0.3 : -0.2);
    const fresh = shadeBy(cols[k], 0.15);
    // The live tip leads the trace; history samples sit on a fixed grid of paper pixels, so the same points are drawn
    // every frame and slide with the paper by the fraction the paper has run past a whole pixel.
    const [tx0, tdy] = tipOf(L, k, p.at[k]);
    let px0 = tx0;
    let py0 = yc - tdy;
    for (let idx = top0; idx >= 0; idx -= 2) {
      const dist = p.off - idx - 1;
      if (dist >= span || dist > HISTORY - 2) break;
      const i = idx % HISTORY;
      const [x0, dy] = tipOf(L, k, p.hist[k][i]);
      const x = x0 + dir * dist;
      const y = yc - dy;
      const wdt = clamp(2.3 - p.speed[k][i] * 0.14, 0.6, 2.3);
      const wet = Math.max(0, 1 - dist / 90);
      c.strokeStyle = rgba(mix(base, fresh, wet * 0.6), 0.55 + 0.4 * (wdt / 2.3));
      c.lineWidth = wdt + wet * 0.6;
      c.beginPath();
      c.moveTo(px0, py0);
      c.lineTo(x, y);
      c.stroke();
      if (wet > 0.05) {
        c.strokeStyle = `rgba(255,255,255,${0.35 * wet})`;
        c.lineWidth = 0.6;
        c.beginPath();
        c.moveTo(px0, py0 - 0.5);
        c.lineTo(x, y - 0.5);
        c.stroke();
      }
      px0 = x;
      py0 = y;
    }
  }
  c.strokeStyle = st.light ? "rgba(40,40,60,0.85)" : "rgba(30,30,44,0.9)";
  c.lineWidth = 1.2;
  c.beginPath();
  for (let idx = top0, first = true; idx >= 0; idx -= 2) {
    const dist = p.off - idx - 1;
    if (dist >= span) break;
    const x = penX + dir * (dist + 40);
    const y = top + 12 - p.hist[LANES][idx % HISTORY] * 8;
    if (first) c.moveTo(x, y);
    else c.lineTo(x, y);
    first = false;
  }
  c.stroke();
  c.restore();
}

/** The take-up roller at the far end: the paper wraps a shaded cylinder. */
export function drawRoller(c: LineCtx, st: MockStage, L: ChartLayout) {
  const { top, bot, dir, far } = L;
  const rw = 24;
  const rx = dir > 0 ? far - rw : far;
  const rc = mix([150, 146, 136], [228, 226, 218], st.light);
  const g = c.createLinearGradient(rx, 0, rx + rw, 0);
  g.addColorStop(0, rgba(shadeBy(rc, dir > 0 ? -0.1 : -0.5)));
  g.addColorStop(0.45, rgba(shadeBy(rc, 0.25)));
  g.addColorStop(1, rgba(shadeBy(rc, dir > 0 ? -0.5 : -0.1)));
  c.fillStyle = g;
  c.fillRect(rx, top - 8, rw, bot - top + 16);
  c.fillStyle = rgba(shadeBy(rc, -0.6));
  c.fillRect(rx - 2, top - 12, rw + 4, 5);
  c.fillRect(rx - 2, bot + 7, rw + 4, 5);
}

/** At night the paper falls into shadow away from the lamp at the pens; the lamp's reach grows with the loudness. */
export function drawNight(c: LineCtx, st: MockStage, L: ChartLayout, lamp: number) {
  if (st.light) return;
  const { top, bot, pxa, pxb, dir, penX, yc0, wide, span } = L;
  const x = penX + dir * 60;
  const g = c.createRadialGradient(x, yc0, 30, x, yc0, span * (wide ? 0.95 + 0.3 * lamp : 0.5 + 0.25 * lamp));
  g.addColorStop(0, "rgba(0,0,0,0)");
  g.addColorStop(0.5, "rgba(8,8,10,0.5)");
  g.addColorStop(1, rgba(st.ground, 0.95));
  c.fillStyle = g;
  c.fillRect(pxa - 30, top - 14, pxb - pxa + 60, bot - top + 28);
}
