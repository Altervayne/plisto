/*
 * Nixie's digit modules: a smoked window holding a row of digit tubes, each with a dome envelope, a hex mesh and all
 * ten cathodes stacked front to back, the unlit ones grey wire behind the lit one. A colon is two neon dots. The
 * module's name is printed under the window.
 */

// -- Local Imports --
import { HOT, envelope, neon, windowCut } from "./glass";
import { TAU, rgba } from "../shared/lines";

// -- Type Imports --
import type { NixieModule } from "./layout";
import type { LineCtx } from "../shared/lines";
import type { MockRgb } from "../shared/mockStage";

// The cathodes front to back, as a real tube stacks them.
const STACK = [1, 0, 2, 9, 3, 8, 4, 7, 5, 6];

function digitTube(c: LineCtx, light: 0 | 1, x: number, y: number, w: number, h: number, d: number) {
  const N = neon(light);
  const cx = x + w / 2;
  const cy = y + h * 0.54;
  const fs = Math.round(h * 0.64);
  envelope(c, x, y, w, h, null, w * 0.42);
  c.strokeStyle = "rgba(150,150,160,0.16)";
  c.lineWidth = 0.7;
  const hx = Math.max(4, w / 9);
  for (let row = 0, yy = y + h * 0.12; yy < y + h * 0.92; row++, yy += hx * 0.87) {
    for (let xx = x + 5 + ((row % 2) * hx) / 2; xx < x + w - 5; xx += hx) {
      c.beginPath();
      for (let k = 0; k < 6; k++) {
        const a = (k / 6) * TAU + Math.PI / 6;
        c.lineTo(xx + Math.cos(a) * hx * 0.5, yy + Math.sin(a) * hx * 0.5);
      }
      c.closePath();
      c.stroke();
    }
  }
  c.textAlign = "center";
  c.textBaseline = "middle";
  c.font = `300 ${fs}px "Bahnschrift", "Segoe UI", sans-serif`;
  c.fontStretch = "condensed";
  STACK.forEach((k, depth) => {
    if (k === d) return;
    const off = (depth - 4.5) * fs * 0.006;
    c.lineWidth = 1.1;
    c.strokeStyle = `rgba(150,150,160,${0.1 + (0.12 * depth) / 9})`;
    c.strokeText(String(k), cx + off, cy + off * 0.5);
  });
  c.save();
  c.shadowColor = rgba(N, 1);
  c.shadowBlur = 10 + fs * 0.12;
  c.lineWidth = Math.max(2.5, fs * 0.05);
  c.strokeStyle = rgba(N);
  c.strokeText(String(d), cx, cy);
  c.shadowBlur = 0;
  c.lineWidth = Math.max(1, fs * 0.018);
  c.strokeStyle = rgba(HOT);
  c.strokeText(String(d), cx, cy);
  c.restore();
  c.fontStretch = "normal";
  c.textAlign = "start";
  c.textBaseline = "alphabetic";
}

/** A module with its digits; a -1 is a colon. */
export function drawModule(c: LineCtx, light: 0 | 1, md: NixieModule, digits: readonly number[], print: MockRgb) {
  const { x0, y0, dw, dh, tot, colon } = md;
  windowCut(c, light, x0 - 10, y0 - 10, tot + 20, dh + 20, 10);
  const N = neon(light);
  let x = x0;
  for (const d of digits) {
    if (d < 0) {
      for (const yy of [0.4, 0.66]) {
        c.save();
        c.shadowColor = rgba(N);
        c.shadowBlur = 8;
        c.fillStyle = rgba(N, 0.95);
        c.beginPath();
        c.arc(x + (dw * colon) / 2, y0 + dh * yy, 3, 0, TAU);
        c.fill();
        c.restore();
      }
      x += dw * colon;
      continue;
    }
    digitTube(c, light, x + 3, y0, dw - 6, dh, d);
    x += dw;
  }
  c.fillStyle = rgba(print, 0.75);
  c.font = '600 10px "Segoe UI", sans-serif';
  c.textAlign = "center";
  c.fillText(md.label, x0 + tot / 2, y0 + dh + 21);
  c.textAlign = "start";
}
