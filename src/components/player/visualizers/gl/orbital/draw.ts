/*
 * Draws the orbits round the cover: each ring a hairline ellipse with its bars on it as short strokes along the
 * radius, each bar trailing a thin wake. In the corner place a small body holds the focus. Light on the dark
 * ground, ink on the light one. A beat kicks bars outward and lengthens their wake; the wake thins by as much, so
 * the kick adds no light.
 */

// -- Local Imports --
import { ORBIT_ECC, ORBIT_MINOR, orbitKick, orbitPoint, setsFor, wakeStep, wakeThin } from "./orbit";
import { orbitRate } from "./motion";
import { TAU, band, clamp, levelLight, rgba } from "../shared/lines";

// -- Type Imports --
import type { OrbitalMotion } from "./motion";
import type { LineCtx } from "../shared/lines";
import type { MockRgb, MockStage } from "../shared/mockStage";
import type { VisualSignal } from "../../../../../state/player/visualSignal";

export type OrbitalDrawSignal = Pick<VisualSignal, "bands" | "level" | "swell">;

// Points along a bar's wake.
const WAKE_POINTS = 12;

export function drawOrbital(c: LineCtx, st: MockStage, m: OrbitalMotion, ink: readonly MockRgb[], s: OrbitalDrawSignal, t: number) {
  const dark = st.light === 0;
  const corner = st.geo.place === "corner";
  const g = st.geo.cover;
  const S = g[2];
  const cx = g[0] + S / 2;
  const cy = g[1] + g[3] / 2;
  const set = setsFor(st);
  const wp = (m.apo ?? 0) + Math.PI;
  const cw = Math.cos(wp);
  const sw = Math.sin(wp);
  const tq = m.tilt ?? 1;
  const bright = levelLight(s.level, 0.32);
  const out = [0, 0, 0, 0];
  const tail = [0, 0, 0, 0];

  c.lineCap = "round";
  if (dark) c.globalCompositeOperation = "lighter";

  if (corner) {
    // No cover at the focus: a small body holds the middle.
    const r = S * (0.085 + 0.05 * s.swell);
    const gr = c.createRadialGradient(cx, cy, 0, cx, cy, r * 2.6);
    gr.addColorStop(0, rgba(ink[0], 0.85 * bright));
    gr.addColorStop(0.36, rgba(ink[0], 0.5 * bright));
    gr.addColorStop(0.42, rgba(ink[0], 0.14 * bright));
    gr.addColorStop(1, rgba(ink[0], 0));
    c.fillStyle = gr;
    c.beginPath();
    c.arc(cx, cy, r * 2.6, 0, TAU);
    c.fill();
  }

  const thin = wakeThin(m.spin, m.env);

  set.forEach(([ax, count, lo, hi, lw], i) => {
    // Tilted, the orbits open a little, so the inner one still passes clear of the cover's corners.
    const a = ax * S * (1 + 0.12 * (1 - tq));
    const col = ink[i % 3];
    const rate = orbitRate(ax, set[0][0]);
    const o = { cx, cy, a, tq, cw, sw };
    c.beginPath();
    c.ellipse(cx - a * ORBIT_ECC * cw, cy - a * ORBIT_ECC * sw, a, a * ORBIT_MINOR * tq, wp, 0, TAU);
    c.lineWidth = 0.8;
    c.strokeStyle = rgba(col, 0.2 * bright);
    c.stroke();

    const back = wakeStep(rate, m.spin, m.env);
    for (let j = 0; j < count; j++) {
      const M = m.ph[i] + (j / count) * TAU;
      const around = (((M % TAU) + TAU) % TAU) / TAU;
      const b = band(s.bands, lo + (hi - lo) * Math.abs(((j / count) * 2) % 2 - 1));
      const len = S * (0.02 + (corner ? 0.15 : 0.1) * Math.pow(b, 1.15));
      // The kick leaves the near end and runs round both ways to the far end, so no bar jumps as it passes a seam.
      const kk = orbitKick(m.beats, t, i * 0.045 + (1 - Math.abs(around * 2 - 1)) * 0.13);
      c.beginPath();
      for (let q = 0; q <= WAKE_POINTS; q++) {
        orbitPoint(o, M - q * back, kk, tail);
        if (q) c.lineTo(tail[0], tail[1]);
        else c.moveTo(tail[0], tail[1]);
      }
      orbitPoint(o, M, kk, out);
      const [x, y, ux, uy] = out;
      const hl = len / 2;
      // A bar kicked past the top of the stage thins out before the edge instead of being cut by it.
      const lit = bright * clamp((y - 4) / 40, 0, 1);
      c.lineWidth = 1.1;
      c.strokeStyle = rgba(col, (0.34 + 0.4 * b) * lit * thin);
      c.stroke();
      c.beginPath();
      c.moveTo(x - ux * hl, y - uy * hl);
      c.lineTo(x + ux * hl, y + uy * hl);
      if (dark) {
        c.lineWidth = lw + 6;
        c.strokeStyle = rgba(col, 0.13 * lit);
        c.stroke();
      }
      c.lineWidth = lw;
      c.strokeStyle = rgba(col, lit);
      c.stroke();
    }
  });
  c.globalCompositeOperation = "source-over";
}
