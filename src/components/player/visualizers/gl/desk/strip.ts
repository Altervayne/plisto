/*
 * The desk's moving parts as drawn each frame: the LED ladders, the lowest channel's signal lamp, the faders with the
 * grease-pencil tick and the rubbed paint round their long-run seat, then the desk lamp's pool and the shade it
 * leaves at the far end.
 */

// -- Local Imports --
import { dropShadow, heat, shadeBy } from "../shared/analog";
import { rgba } from "../shared/lines";

// -- Type Imports --
import type { DeskRows } from "./layout";
import type { AnalogFrame } from "../shared/analog";
import type { LineCtx } from "../shared/lines";
import type { MockRgb, MockStage } from "../shared/mockStage";

/** A ten-segment LED ladder at x, lit up to `v`, with the peak segment held. */
export function drawLadder(c: LineCtx, st: MockStage, rows: DeskRows, x: number, v: number, pk: number) {
  const segs = 10;
  const lh = rows.fad0 - rows.ladder - 22;
  for (let s = 0; s < segs; s++) {
    const u = (s + 0.5) / segs;
    const lit = u < v || Math.abs(u - pk) < 0.5 / segs;
    const col: MockRgb = s >= 9 ? [255, 170, 60] : s >= 7 ? [246, 214, 96] : [110, 222, 140];
    c.fillStyle = lit ? rgba(col, 0.95) : rgba(st.light ? [128, 128, 134] : [42, 46, 42], 0.65);
    c.fillRect(x, rows.ladder + lh - ((s + 1) * lh) / segs + 1, 5, lh / segs - 2.6);
  }
}

/** The signal lamp in its well above the first fader. */
export function drawSignalLamp(c: LineCtx, rows: DeskRows, mx: number, kick: number) {
  c.fillStyle = rgba([255, 190, 80], Math.min(1, 0.2 + 0.8 * kick));
  c.fillRect(mx - 8, rows.fad0 - 10, 16, 5);
}

/** A fader at `fad` 0..1 of its travel, its tick at `avg`, the cap in `capC`, on a strip `w` wide. */
export function drawFader(c: LineCtx, st: MockStage, rows: DeskRows, print: MockRgb, mx: number, fad: number, avg: number, capC: MockRgb, w: number) {
  const day = st.light === 1;
  const span = rows.fad1 - rows.fad0 - 6;
  const ay = rows.fad1 - avg * span;
  const wear = c.createRadialGradient(mx, ay, 0, mx, ay, w * 0.9);
  wear.addColorStop(0, day ? "rgba(255,255,255,0.22)" : "rgba(255,255,255,0.05)");
  wear.addColorStop(1, "rgba(255,255,255,0)");
  c.fillStyle = wear;
  c.fillRect(mx - w, ay - w, w * 2, w * 2);
  c.fillStyle = day ? "rgba(20,20,30,0.78)" : "rgba(0,0,0,0.88)";
  c.fillRect(mx - 1.6, rows.fad0 + 6, 3.2, span);
  c.fillStyle = rgba(print, 0.45);
  for (let s = 0; s <= 10; s++) c.fillRect(mx - 11, rows.fad0 + 6 + (s * span) / 10, s % 5 ? 4 : 7, 1);
  c.strokeStyle = day ? "rgba(190,40,40,0.85)" : "rgba(240,236,220,0.75)";
  c.lineWidth = 2.4;
  c.lineCap = "round";
  c.beginPath();
  c.moveTo(mx + 6, ay + 1);
  c.lineTo(mx + 13, ay - 0.6);
  c.stroke();
  c.lineCap = "butt";
  const fy = rows.fad1 - fad * span;
  const capW = Math.min(w * 0.55, 32);
  const capH = 19;
  dropShadow(
    c,
    st,
    () => {
      const g = c.createLinearGradient(0, fy - capH / 2, 0, fy + capH / 2);
      g.addColorStop(0, rgba(shadeBy(capC, 0.3)));
      g.addColorStop(0.5, rgba(shadeBy(capC, -0.12)));
      g.addColorStop(1, rgba(shadeBy(capC, 0.12)));
      c.fillStyle = g;
      c.beginPath();
      c.roundRect(mx - capW / 2, fy - capH / 2, capW, capH, 3);
      c.fill();
    },
    8,
    4,
  );
  c.fillStyle = "rgba(255,255,255,0.85)";
  c.fillRect(mx - capW / 2 + 3, fy - 0.6, capW - 6, 1.2);
}

/** The desk lamp: a warm pool near it on the loudness, the far end of the desk falling into shade. */
export function drawLampLight(c: LineCtx, st: MockStage, F: AnalogFrame, lamp: [number, number], glow: number) {
  const [lx, ly] = lamp;
  const day = st.light === 1;
  const R = F.w * 1.2;
  const warm = heat(0.8);
  let g = c.createRadialGradient(lx, ly, 0, lx, ly, R);
  g.addColorStop(0, rgba(warm, 0.08 + 0.16 * glow));
  g.addColorStop(0.5, rgba(warm, 0.03 * glow));
  g.addColorStop(1, "rgba(0,0,0,0)");
  c.save();
  c.globalCompositeOperation = day ? "source-over" : "lighter";
  c.fillStyle = g;
  c.fillRect(F.x0, 0, F.w, st.h);
  c.restore();
  g = c.createRadialGradient(lx, ly, R * 0.25, lx, ly, R);
  const a = day ? 0.16 : 0.5 - 0.12 * glow;
  g.addColorStop(0, "rgba(0,0,0,0)");
  g.addColorStop(1, day ? `rgba(40,40,70,${a})` : `rgba(0,0,0,${a})`);
  c.fillStyle = g;
  c.fillRect(F.x0, 0, F.w, st.h);
}
