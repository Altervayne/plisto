/*
 * One sheet of gouache paper and the pin through it. A sheet is flat colour with faint brush streaks, a hard cut edge
 * that shows the white of the paper and a shadow that grows as it lifts off the wall.
 */

// -- Local Imports --
import { css, rng, shade, TAU } from "../shared/paint";

// -- Type Imports --
import type { Ctx2D, Rgb } from "../shared/paint";
import type { CutKind, CutPoint } from "./shapes";

export interface Sheet {
  kind: CutKind;
  x: number;
  y: number;
  size: number;
  rot: number;
  spin: number;
  brush: number;
  col: Rgb;
  seed: number;
  pts: CutPoint[];
  // 1 as it leaves the hand, 0 when it is pinned.
  fall: number;
  // Set down at the slow Calm pace.
  slow?: boolean;
}

const trace = (g: Ctx2D, s: Sheet) => {
  g.beginPath();
  s.pts.forEach(([x, y], i) => (i ? g.lineTo(x * s.size, y * s.size) : g.moveTo(x * s.size, y * s.size)));
  g.closePath();
};

/** Draws one sheet. `up` 0 is flat on the wall, 1 is a hand's width off it. */
export function drawSheet(g: Ctx2D, s: Sheet, up: number, dark: boolean, dpr: number) {
  g.save();
  g.translate(s.x, s.y - up * 40);
  g.rotate(s.rot + up * s.spin);
  g.scale(1 + up * 0.12, 1 + up * 0.12);
  g.save();
  g.shadowColor = `rgba(0, 0, 0, ${dark ? 0.6 : 0.28})`;
  g.shadowBlur = (3 + up * 26) * dpr;
  g.shadowOffsetX = (1 + up * 12) * dpr;
  g.shadowOffsetY = (2 + up * 30) * dpr;
  trace(g, s);
  g.fillStyle = css(s.col);
  g.fill();
  g.restore();
  // Gouache brushed across the sheet before it was cut: flat, with faint streaks and a few thin spots.
  g.save();
  trace(g, s);
  g.clip();
  g.rotate(s.brush);
  const q = rng(s.seed);
  const z = s.size * 1.4;
  for (let i = 0; i < 26; i++) {
    const y = (q() * 2 - 1) * z;
    const h = 2 + q() * 9;
    g.fillStyle = css(shade(s.col, q() < 0.5 ? 0.5 : -0.5), 0.05 + q() * 0.06);
    g.fillRect(-z, y, z * 2, h);
  }
  g.restore();
  // The cut edge shows the white of the paper on one side.
  trace(g, s);
  g.lineWidth = 1;
  g.strokeStyle = `rgba(255, 255, 255, ${dark ? 0.16 : 0.5})`;
  g.stroke();
  g.restore();
}

/** The pin that holds a sheet to the wall at its centre. */
export function drawPin(g: Ctx2D, s: Sheet, dark: boolean) {
  g.fillStyle = "rgba(0, 0, 0, 0.3)";
  g.beginPath();
  g.arc(s.x + 1.5, s.y + 2.5, 2.6, 0, TAU);
  g.fill();
  g.fillStyle = dark ? "#d8dbe2" : "#f4f4f6";
  g.beginPath();
  g.arc(s.x, s.y, 2.4, 0, TAU);
  g.fill();
  g.fillStyle = "rgba(0, 0, 0, 0.25)";
  g.beginPath();
  g.arc(s.x + 0.6, s.y + 0.6, 1, 0, TAU);
  g.fill();
}
