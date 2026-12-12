/*
 * Draws the Mandala round the cover: the palace wall and its gates, the open palace's inner lotus in the corner
 * place, then the rings outward, each in its colour along the inks. Light on the dark ground, ink on the light one.
 */

// -- Local Imports --
import { RINGS, gates, motif } from "./figure";
import { ringShown } from "./motion";
import { TAU, levelLight, ramp, rgba } from "../shared/lines";

// -- Type Imports --
import type { MandalaMotion } from "./motion";
import type { LineCtx } from "../shared/lines";
import type { MockRgb, MockStage } from "../shared/mockStage";

/** Fills and strokes the current path in `col` at strength `a`; `glow` adds a soft wide stroke under the line. */
function inkPath(c: LineCtx, col: MockRgb, a: number, fill: number, glow: boolean, thin: number) {
  if (fill > 0) {
    c.fillStyle = rgba(col, a * fill);
    c.fill();
  }
  if (glow) {
    c.lineWidth = 4;
    c.strokeStyle = rgba(col, a * 0.16);
    c.stroke();
  }
  c.lineWidth = thin;
  c.strokeStyle = rgba(col, a * 0.95);
  c.stroke();
}

/** Whether a block of words covers the cover's centre, so the palace gives way to it. */
export function palaceHeld(st: MockStage): boolean {
  const g = st.geo.cover;
  const cx = g[0] + g[2] / 2;
  const cy = g[1] + g[3] / 2;
  return st.geo.hush.some((q) => cx > q[0] && cx < q[0] + q[2] && cy > q[1] && cy < q[1] + q[3]);
}

export function drawMandala(c: LineCtx, st: MockStage, m: MandalaMotion, ink: readonly MockRgb[], level: number) {
  const dark = st.light === 0;
  const env = m.env;
  const g = st.geo.cover;
  const S = g[2];
  const cx = g[0] + S / 2;
  const cy = g[1] + g[3] / 2;
  const u = S * 0.082;
  // A petal that reaches out on the beat draws a longer line: the ink thins by as much, so the reach adds no light.
  const bright = levelLight(level, 0.3) / (1 + 0.115 * env);
  // Ink on a light ground needs a heavier line than light on a dark one.
  const thin = 1.15 + 0.4 * st.light;
  c.lineJoin = "round";
  c.lineCap = "round";
  if (dark) c.globalCompositeOperation = "lighter";

  const held = palaceHeld(st);
  if (!held) {
    gates(c, cx, cy, S, st.geo.radius, 9);
    inkPath(c, ink[0], bright, 0, dark, thin);
  }
  if (st.geo.place === "corner" && !held) {
    // With the cover in the corner the palace is open: an inner lotus and its seed fill it.
    const b0 = m.lv[0];
    // The lotus reaches for the palace wall on a loud beat and stops just short of it.
    const reach = S * 0.37 * Math.tanh(((0.2 + 0.14 * b0) * (1 + 0.2 * env)) / 0.37);
    motif(c, "petal", cx, cy, S * 0.1, reach * 0.8, 8, m.rot[0]);
    inkPath(c, ink[2], bright * 0.7, 0.06, false, thin);
    motif(c, "petal", cx, cy, S * 0.1, reach, 8, m.rot[0] + Math.PI / 8, 0.8);
    inkPath(c, ink[0], bright, 0.1, dark, thin);
    motif(c, "petal", cx, cy, S * 0.1, reach * 0.5, 8, m.rot[0] + Math.PI / 8, 0.4);
    inkPath(c, ink[0], bright * 0.8, 0, false, thin);
    motif(c, "bead", cx, cy, S * 0.38, S * 0.06, 16, -m.rot[1]);
    inkPath(c, ink[2], bright * 0.8, 0.12, dark, thin);
    c.beginPath();
    c.arc(cx, cy, S * 0.1, 0, TAU);
    c.moveTo(cx + S * 0.045, cy);
    c.arc(cx, cy, S * 0.045 * (1 + 0.5 * m.lv[0]), 0, TAU);
    inkPath(c, ink[0], bright, 0.14, dark, thin);
  }

  const order = [ink[0], ink[2], ink[1]];
  let r = S * 0.775;
  RINGS.forEach(([kind, n, t], i) => {
    const a = ringShown(m, i) * bright;
    if (a > 0.01) {
      const col = ramp(order, i / (RINGS.length - 1));
      const hh = u * t * (0.55 + 0.8 * m.lv[i]) * (1 + 0.24 * env);
      const phi = m.rot[i] + (i % 2 ? -1 : 1) * m.drift;
      c.beginPath();
      c.arc(cx, cy, r, 0, TAU);
      c.lineWidth = 0.8;
      c.strokeStyle = rgba(col, a * 0.4);
      c.stroke();
      motif(c, kind, cx, cy, r, hh, n, phi);
      inkPath(c, col, a, kind === "ray" || kind === "scallop" ? 0 : 0.1, dark, thin);
      if (kind === "petal" && n <= 24) {
        // A smaller petal inside each one, and the scallops between their feet.
        motif(c, "petal", cx, cy, r, hh * 0.62, n, phi, 0.5);
        inkPath(c, col, a * 0.75, 0, false, thin);
        motif(c, "scallop", cx, cy, r, hh * 0.3, n, phi + Math.PI / n);
        inkPath(c, col, a * 0.6, 0, false, thin);
      }
    }
    r += u * t * 1.06;
  });
  c.globalCompositeOperation = "source-over";
}
