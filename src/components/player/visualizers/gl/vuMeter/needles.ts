/*
 * The VU meter's needles and peak lamp. Each needle stands off the face, so each bezel lamp throws its shadow away
 * from it; the left lamp is nearer the scale's start, so its shadow is the one drawn, and it still reads where the
 * blade is hidden. The window's lower lip hides the pivot, so the blades stop above the seek bar.
 */

// -- Local Imports --
import { heat, lampGlow } from "../shared/analog";
import { TAU, clamp, rgba } from "../shared/lines";

// -- Type Imports --
import type { VuMotion } from "./ballistics";
import type { VuFace } from "./face";

/** Both needles, their shadows first. */
export function drawNeedles(v: VuFace, m: VuMotion) {
  const { c, st, F, g, ink, ang, lamps } = v;
  const { px, py, scaleR } = g;
  const day = st.light === 1;
  const R = scaleR / 0.93;
  const blade = (k: number, ox: number, oy: number, w: number) => {
    const a = ang(m.n[k]);
    const len = scaleR * 1.03;
    const ca = Math.cos(a);
    const sa = Math.sin(a);
    const nx = -sa;
    const ny = ca;
    const r0 = R * 0.04;
    const rm = R * 0.7;
    c.beginPath();
    c.moveTo(px + ca * r0 + nx * w * 1.6 + ox, py + sa * r0 + ny * w * 1.6 + oy);
    c.lineTo(px + ca * rm + nx * w + ox, py + sa * rm + ny * w + oy);
    c.lineTo(px + ca * len + nx * w * 0.35 + ox, py + sa * len + ny * w * 0.35 + oy);
    c.lineTo(px + ca * len - nx * w * 0.35 + ox, py + sa * len - ny * w * 0.35 + oy);
    c.lineTo(px + ca * rm - nx * w + ox, py + sa * rm - ny * w + oy);
    c.lineTo(px + ca * r0 - nx * w * 1.6 + ox, py + sa * r0 - ny * w * 1.6 + oy);
    c.closePath();
    c.fill();
  };
  c.save();
  c.beginPath();
  c.rect(F.x0, 0, F.w, F.floor - 10);
  c.clip();
  // Three widths at a low alpha stand in for a soft edge.
  c.fillStyle = day ? rgba([70, 50, 25], 0.06 + 0.05 * v.glow) : rgba([0, 0, 0], 0.2 + 0.18 * v.glow);
  for (let k = 0; k < 2; k++) {
    const tipx = px + Math.cos(ang(m.n[k])) * R * 0.8;
    const away = clamp((tipx - lamps[0][0]) / (F.w * 0.5), -1, 1);
    for (const w of [4.2, 2.8, 1.6]) blade(k, away * 9, 8, w);
  }
  const cols = [day ? [20, 18, 16] : [236, 232, 220], ink[1]];
  for (let k = 0; k < 2; k++) {
    c.fillStyle = rgba(cols[k]);
    blade(k, 0, 0, k ? 1.8 : 1.6);
  }
  c.restore();
}

/** A small amber bulb past the end of the scale, lit on hits. */
export function drawPeakLamp(v: VuFace, peak: number) {
  const { c, st, F, g, print, pa, ang } = v;
  const { px, py, scaleR } = g;
  const day = st.light === 1;
  const pk = ang(1.07);
  const lx = clamp(px + Math.cos(pk) * (scaleR + 6), F.x0 + 30, F.x1 - 30);
  const ly = Math.max(28, py + Math.sin(pk) * (scaleR + 6) - 30);
  c.fillStyle = rgba(day ? [80, 70, 60] : [40, 36, 30]);
  c.beginPath();
  c.arc(lx, ly, 9, 0, TAU);
  c.fill();
  c.fillStyle = rgba(heat(0.3 + 0.6 * peak), 0.35 + 0.65 * peak);
  c.beginPath();
  c.arc(lx, ly, 6, 0, TAU);
  c.fill();
  lampGlow(c, st, lx, ly, 30, [255, 170, 60], peak * 0.6);
  c.fillStyle = rgba(print, pa * 0.8);
  c.font = '600 10px "Segoe UI", sans-serif';
  c.textAlign = "center";
  c.fillText("PEAK", lx, ly + 24);
  c.textAlign = "start";
}
