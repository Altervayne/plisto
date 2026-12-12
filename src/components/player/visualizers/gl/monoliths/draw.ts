/*
 * Draws the Monoliths: the ranks left behind, each a beat older, smaller, higher up the floor and deeper in haze,
 * then the floor and the front rank with its reflections, shadows and lit shoulders. Light on the dark ground, ink on
 * the light one.
 */

// -- Local Imports --
import { RANKS, pillLift } from "./motion";
import { eachPill, fitHeight } from "./layout";
import { TAU, clamp, levelLight, mix, ramp, rgba } from "../shared/lines";

// -- Type Imports --
import type { MonoLayout } from "./layout";
import type { MonolithsMotion } from "./motion";
import type { LineCtx } from "../shared/lines";
import type { MockRgb, MockStage } from "../shared/mockStage";

/** The body of a pill standing on y, `h` tall. */
function monoPill(c: LineCtx, x: number, y: number, w: number, h: number) {
  c.beginPath();
  c.roundRect(x - w / 2, y - h, w, h, Math.min(w / 2, h / 2));
}

export function drawMonoliths(c: LineCtx, st: MockStage, L: MonoLayout, m: MonolithsMotion, ink: readonly MockRgb[], level: number, t: number) {
  const dark = st.light === 0;
  const g = st.ground;
  const { x0, x1, mid, pitch, pw, y0, conv, rise, maxH, n, centered, narrow } = L;
  const tile = st.geo.tile;
  const bright = levelLight(level, 0.34);
  const colOf = (k: number) => ramp(ink, k / Math.max(1, n - 1));
  const mid2 = mix(ink[0], ink[1], 0.5);

  // The ranks left behind, furthest first.
  for (let q = RANKS - 1; q >= 0; q--) {
    const d = q + 1 - m.step;
    const s = 1 / (1 + 0.5 * d);
    const yb = y0 - rise * (1 - s);
    const tri = 1 - Math.abs((d % 2) - 1);
    // The rank just left behind comes out of the front rank's shadow as the oldest goes into the haze, so a beat adds
    // no light.
    const fog = Math.pow(narrow ? 0.8 : 0.72, d) * clamp(RANKS - d, 0, 1) * clamp(d, 0, 1);
    const sc = 1 - conv + conv * s;
    c.fillStyle = rgba(mid2, 0.2 * fog * bright);
    c.fillRect(mid + (x0 - mid) * sc, yb + 1, (x1 - x0) * sc, 1);
    eachPill(L, (k, x, side) => {
      const xb = mid + (x - mid) * sc + side * tri * pitch * 0.5 * s;
      const w = pw * s;
      if (centered && Math.abs(xb - mid) < tile[2] / 2 - w) return;
      const h = Math.max(w, maxH * m.ranks[q][k] * s);
      const col = mix(colOf(k), g, 0.1 * d);
      const gr = c.createLinearGradient(0, yb - h, 0, yb);
      gr.addColorStop(0, rgba(col, 0.9 * fog * bright));
      gr.addColorStop(1, rgba(col, 0.22 * fog * bright));
      monoPill(c, xb, yb, w, h);
      c.fillStyle = gr;
      c.fill();
      c.lineWidth = 1;
      c.strokeStyle = rgba(col, 0.5 * fog * bright);
      c.stroke();
    });
  }

  // The floor under the front rank: a hairline that fades at both ends.
  const fl = c.createLinearGradient(x0, 0, x1, 0);
  fl.addColorStop(0, rgba(mid2, 0));
  fl.addColorStop(0.12, rgba(mid2, 0.5 * bright));
  fl.addColorStop(0.88, rgba(mid2, 0.5 * bright));
  fl.addColorStop(1, rgba(mid2, 0));
  c.fillStyle = fl;
  c.fillRect(x0, y0 + 1.5, x1 - x0, 1);

  eachPill(L, (k, x) => {
    const col = colOf(k);
    const up = pillLift(m.beats, t, k) * 40;
    const h = Math.max(pw, fitHeight(L, x, maxH * m.h[k]));
    const top = y0 - up - h;
    // What the pill leaves on the floor: a short reflection, and a shadow that thins as it lifts.
    const rh = Math.max(2, Math.min(40, h * 0.3, L.sill - y0 - 3));
    const rg = c.createLinearGradient(0, y0 + 3, 0, y0 + 3 + rh);
    rg.addColorStop(0, rgba(col, 0.42 * bright));
    rg.addColorStop(1, rgba(col, 0));
    c.fillStyle = rg;
    c.beginPath();
    c.roundRect(x - pw / 2, y0 + 3, pw, rh, [0, 0, pw / 2, pw / 2]);
    c.fill();
    c.fillStyle = rgba(dark ? [0, 0, 0] : mix(g, [40, 40, 60], 0.6), (dark ? 0.5 : 0.22) / (1 + up * 0.12));
    c.beginPath();
    c.ellipse(x, y0 + 2, pw * (0.62 + up * 0.008), 2.6, 0, 0, TAU);
    c.fill();

    // The body is backed with the ground, so the ranks behind do not show through the front one.
    monoPill(c, x, y0 - up, pw, h);
    c.fillStyle = rgba(g, 0.8);
    c.fill();
    const body = c.createLinearGradient(0, top, 0, top + h);
    body.addColorStop(0, rgba(col, 0.96 * bright));
    body.addColorStop(0.5, rgba(col, (0.62 + 0.2 * st.light) * bright));
    body.addColorStop(1, rgba(col, (0.3 + 0.2 * st.light) * bright));
    c.save();
    if (dark) {
      c.shadowColor = rgba(col, 0.55 * bright);
      c.shadowBlur = 16;
    }
    c.fillStyle = body;
    c.fill();
    c.restore();
    c.lineWidth = 1;
    c.strokeStyle = rgba(col, 0.75 * bright);
    c.stroke();
    // The lit shoulder: a thin highlight down the left of the cap.
    c.beginPath();
    c.arc(x, top + pw / 2, pw / 2 - 3, Math.PI * 1.05, Math.PI * 1.55);
    c.lineWidth = 1.4;
    c.strokeStyle = rgba(dark ? [255, 255, 255] : mix(col, [255, 255, 255], 0.75), 0.6 * bright);
    c.stroke();
  });
}
