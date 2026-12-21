/*
 * The desk's fixed hardware, laid once per layout on two cached canvases: under the moving parts, the painted strip
 * plates with their numbers, knobs and signal-lamp wells; over them, the bank gutters, the masking tape, the enamel
 * centre section under the cover and the master strip's plate. Each bank's EQ caps share one cover ink.
 */

// -- Local Imports --
import { bankRuns, rangeOf } from "./layout";
import { brushedPlate, deviceBody, screwHead, seeded, shadeBy } from "../shared/analog";
import { TAU, clamp, mix, rgba } from "../shared/lines";

// -- Type Imports --
import type { DeskLayout } from "./layout";
import type { Scratch } from "../shared/analog";
import type { LineCtx } from "../shared/lines";
import type { MockRgb, MockStage } from "../shared/mockStage";

/** The painted panel colour for the theme. */
export const panelOf = (st: MockStage): MockRgb => mix([38, 39, 44], [200, 201, 206], st.light);

/** How much of the desk lamp reaches a point, 0..1. */
export function lampReach(L: DeskLayout, x: number, y: number): number {
  const [lx, ly] = L.lamp;
  return clamp(1 - Math.hypot(x - lx, (y - ly) * 1.3) / (L.F.w * 1.15), 0, 1);
}

/** A strip-wide plate: brushed metal under paint that keeps only a trace of the brushing, with a lit left edge. */
function plate(c: LineCtx, scratch: Scratch, st: MockStage, x: number, w: number, base: MockRgb, seed: number, smooth = false) {
  c.drawImage(brushedPlate(scratch, Math.ceil(w), Math.ceil(st.h), base, seed, true), x, 0);
  c.fillStyle = rgba(base, smooth ? 0.9 : 0.5);
  c.fillRect(x, 0, w, st.h);
  c.fillStyle = st.light ? "rgba(40,40,60,0.28)" : "rgba(0,0,0,0.65)";
  c.fillRect(x, 0, 1.4, st.h);
  c.fillStyle = "rgba(255,255,255,0.07)";
  c.fillRect(x + 1.4, 0, 1, st.h);
}

function knob(c: LineCtx, st: MockStage, x: number, y: number, r: number, cap: MockRgb, lit: number) {
  c.fillStyle = st.light ? "rgba(30,30,50,0.25)" : "rgba(0,0,0,0.6)";
  c.beginPath();
  c.arc(x + 1.5, y + 2.5, r, 0, TAU);
  c.fill();
  const g = c.createRadialGradient(x - r * 0.35, y - r * 0.4, 0, x, y, r);
  g.addColorStop(0, rgba(shadeBy(cap, 0.15 + 0.3 * lit)));
  g.addColorStop(1, rgba(shadeBy(cap, -0.35)));
  c.fillStyle = g;
  c.beginPath();
  c.arc(x, y, r, 0, TAU);
  c.fill();
}

/** A strip of masking tape across [x, x + w] with torn ends, a slight tilt, and a word in pen. */
function tape(c: LineCtx, st: MockStage, x: number, y: number, w: number, word: string, seed: number) {
  const r = seeded(seed);
  const tilt = (r() - 0.5) * 0.03;
  const h = 17;
  c.save();
  c.translate(x + w / 2, y);
  c.rotate(tilt);
  c.beginPath();
  c.moveTo(-w / 2, -h / 2);
  c.lineTo(w / 2, -h / 2 + (r() - 0.5));
  for (let k = 0; k <= 5; k++) c.lineTo(w / 2 + (r() - 0.5) * 3, -h / 2 + (k / 5) * h);
  c.lineTo(-w / 2, h / 2);
  for (let k = 5; k >= 0; k--) c.lineTo(-w / 2 + (r() - 0.5) * 3, -h / 2 + (k / 5) * h);
  c.closePath();
  c.fillStyle = rgba(mix([196, 184, 150], [232, 222, 190], st.light), 0.94);
  c.fill();
  c.fillStyle = "rgba(120,90,40,0.10)";
  c.fillRect(-w / 2, h / 2 - 4, w, 4);
  c.fillStyle = "rgba(28,28,60,0.88)";
  c.font = '13px "Segoe Print", "Comic Sans MS", cursive';
  c.textAlign = "center";
  c.fillText(word, (r() - 0.5) * w * 0.2, 5);
  c.restore();
  c.textAlign = "start";
}

/** The channel strips' plates, numbers, knobs and signal-lamp wells, over the panel. */
export function drawUnder(c: LineCtx, scratch: Scratch, st: MockStage, L: DeskLayout, ink: readonly MockRgb[]) {
  const { F, rows } = L;
  const panel = panelOf(st);
  const print = deviceBody(st).print;
  c.fillStyle = rgba(panel);
  c.fillRect(F.x0, 0, F.w, st.h);
  L.cols.forEach((s, i) => {
    const mx = s.x + s.w / 2;
    const bankInk = ink[s.bank % 3];
    plate(c, scratch, st, s.x, s.w, shadeBy(panel, (s.bank % 2) * 0.025), i + 9);
    c.fillStyle = rgba(print, 0.6);
    c.font = '600 10px "Segoe UI", sans-serif';
    c.textAlign = "center";
    c.fillText(String(i + 1), mx, rows.num + 4);
    c.textAlign = "start";
    // Gain, EQ high, EQ low, pan: grey, the two EQ caps in the bank's ink, a black pan cap.
    const kr = clamp(s.w * 0.19, 7, 12.5);
    const caps: MockRgb[] = [[150, 150, 156], shadeBy(bankInk, 0.15), shadeBy(bankInk, -0.3), [52, 52, 58]];
    caps.forEach((cap, k) => {
      const ky = rows.knob + (k * (rows.ladder - rows.knob - 18)) / 3.4;
      const kx = mx + (k === 3 ? 0 : k % 2 ? 4 : -4);
      knob(c, st, kx, ky, kr, cap, lampReach(L, kx, ky));
      const a = -2.3 + seeded(i * 31 + k * 7)() * 4.6;
      c.strokeStyle = "rgba(255,255,255,0.9)";
      c.lineWidth = 1.6;
      c.beginPath();
      c.moveTo(kx, ky);
      c.lineTo(kx + Math.cos(a - Math.PI / 2) * kr * 0.85, ky + Math.sin(a - Math.PI / 2) * kr * 0.85);
      c.stroke();
    });
    c.fillStyle = rgba(shadeBy(panel, -0.28));
    c.fillRect(mx - 10, rows.fad0 - 12, 20, 9);
  });
}

/** The gutters, the tape, the centre section and the master's plate, over the channel strips. */
export function drawOver(c: LineCtx, scratch: Scratch, st: MockStage, L: DeskLayout) {
  const { F, rows } = L;
  const panel = panelOf(st);
  const metal = deviceBody(st).metal;
  const H = F.floor;
  for (const [gx, gw] of L.gutters) {
    c.fillStyle = rgba(shadeBy(panel, st.light ? -0.3 : -0.55));
    c.fillRect(gx, 0, gw, st.h);
    c.fillStyle = "rgba(255,255,255,0.06)";
    c.fillRect(gx + gw - 1, 0, 1, st.h);
    for (const y of [H * 0.03, H * 0.5, H * 0.95]) screwHead(c, gx + gw / 2, y, 2.6, metal, y * 0.01);
  }
  for (const run of bankRuns(L.cols)) {
    const a = run[0];
    const z = run[run.length - 1];
    const word = run.length > 1 ? rangeOf(a.bi) : rangeOf(a.bi).split(" ")[0];
    tape(c, st, a.x + 3, rows.tape, z.x + z.w - a.x - 6, word, a.bank * 13 + run.length);
  }
  if (L.gap) {
    const [g0, g1] = L.gap;
    plate(c, scratch, st, g0, g1 - g0, mix([30, 34, 44], [168, 172, 182], st.light), 77, true);
    c.fillStyle = st.light ? "rgba(40,40,60,0.28)" : "rgba(0,0,0,0.65)";
    c.fillRect(g1 - 1.4, 0, 1.4, st.h);
    for (const y of [H * 0.03, H * 0.95]) for (const x of [g0 + 9, g1 - 9]) screwHead(c, x, y, 4, metal);
  }
  const m = L.master;
  plate(c, scratch, st, m.x, m.w, shadeBy(panel, -0.06), 5);
  tape(c, st, m.x + 3, rows.tape, m.w - 6, "MIX", 3);
}
