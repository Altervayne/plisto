/*
 * Oculus's static layout, cast once per layout and theme: one round opening and the coffered courses that step out
 * from it. Centred, the opening is cut wide enough to hold the words that sit against the cover; a long title stops
 * the opening at 0.9 of the cover, and the words past it lie on a wash over the first courses. The tremor is the
 * pure part of the motion: how far each course has swollen toward the eye.
 */

// -- Local Imports --
import { TAU, concrete, guards, mixRgb, offscreen, rgb, rng, tones, wash } from "../shared/concrete";

// -- Type Imports --
import type { Guards, Scratch, Tones } from "../shared/concrete";
import type { MockStage } from "../shared/mockStage";
import type { VisRect } from "../../../../../visRuntime/protocol";

export interface Site {
  G: Guards;
  light: boolean;
  T: Tones;
  dcv: OffscreenCanvas;
  ocv: OffscreenCanvas;
  ax: number;
  ay: number;
  // Course boundaries: R[0] is the opening, course k runs from R[k] to R[k + 1].
  R: number[];
  N: number;
  far: number;
  floor: number;
  // Each course's light, eased.
  lv: Float32Array;
  // Each boundary's scale while the tremor passes.
  sc: Float32Array;
}

/** A tremor leaving the opening: seconds since it landed, and its weight. */
export interface Wave {
  age: number;
  w: number;
}

// Seconds the tremor takes to reach the next course out.
export const COURSE_LAG = 0.045;

const corners = (q: VisRect): [number, number][] => [
  [q[0], q[1]],
  [q[0] + q[2], q[1]],
  [q[0], q[1] + q[3]],
  [q[0] + q[2], q[1] + q[3]],
];

/**
 * The opening's radius. Centred, wide enough to hold every corner of the words that sit near the cover; never past
 * 0.9 of the cover, so a long title does not open the dome away.
 */
export function openingRadius(G: Guards, ax: number, ay: number): number {
  let r0 = G.art[2] * (G.center ? 0.74 : 0.86);
  if (G.center) {
    for (const q of G.text) {
      for (const [x, y] of corners(q)) {
        const d = Math.hypot(x - ax, y - ay);
        if (d < G.art[2] * 1.1) r0 = Math.max(r0, d + 14);
      }
    }
  }
  return Math.min(r0, G.art[2] * 0.9);
}

/** The words that reach onto the dome: centred, any block with a corner outside the opening; in the corner, all. */
export function domeWords(G: Guards, ax: number, ay: number, r0: number): VisRect[] {
  return G.text.filter((q) => !G.center || corners(q).some(([x, y]) => Math.hypot(x - ax, y - ay) > r0 - 8));
}

/** The course boundaries from the opening out to past the stage's farthest corner. */
export function courseRadii(r0: number, far: number, center: boolean): number[] {
  const R = [r0];
  for (let k = 0, w = center ? 44 : 50; R[k] < far; k++, w *= 1.2) R.push(R[k] + w);
  return R;
}

/** How hard the tremors bear down on boundary `k`: 0 before one arrives, rising sharply and dying away outward. */
export function tremor(waves: readonly Wave[], k: number): number {
  let e = 0;
  for (const q of waves) {
    const x = q.age - k * COURSE_LAG;
    if (x > 0) e += q.w * Math.exp(-x / 0.17) * (1 - Math.exp(-x / 0.012));
  }
  return e;
}

/** The scale of boundary `k` under a tremor strength `e`: the wide courses swell most. */
export function swell(k: number, e: number): number {
  return 1 + (0.005 + 0.0013 * k) * Math.min(1.4, e);
}

export function buildSite(st: MockStage, scratch: Scratch): Site {
  const { w: W, h: H, dpr } = st;
  const G = guards(st);
  const light = st.light === 1;
  const T = tones(light);
  const r = rng(23);
  const ax = G.art[0] + G.art[2] / 2;
  const ay = G.art[1] + G.art[3] / 2;
  const floor = Math.min(H, G.floor);
  const r0 = openingRadius(G, ax, ay);
  const far = Math.max(Math.hypot(ax, ay), Math.hypot(W - ax, ay), Math.hypot(ax, H - ay), Math.hypot(W - ax, H - ay));
  const R = courseRadii(r0, far, G.center);
  const N = R.length - 1;

  const [dcv, c] = offscreen(scratch, W, H, dpr);
  const sector = (r1: number, r2: number, a1: number, a2: number) => {
    c.beginPath();
    c.arc(ax, ay, r2, a1, a2);
    c.arc(ax, ay, r1, a2, a1, true);
    c.closePath();
  };
  for (let k = N - 1; k >= 0; k--) {
    const r1 = R[k];
    const r2 = R[k + 1];
    const rm = (r1 + r2) / 2;
    const wk = r2 - r1;
    const u = k / Math.max(1, N - 1);
    const tone = light ? mixRgb(T.lit, T.shade, 0.12 + u * 0.5) : mixRgb(T.face, T.deep, 0.15 + u * 0.55);
    c.fillStyle = rgb(tone);
    c.beginPath();
    c.arc(ax, ay, r2 + 1, 0, 7);
    c.fill();
    // Boards run up the dome, so from below they are wedges.
    const m = Math.max(12, Math.round((TAU * rm) / 15));
    for (let i = 0; i < m; i++) {
      const a1 = (i / m) * TAU;
      const a2 = ((i + 1) / m) * TAU;
      const v = (r() - 0.5) * 0.13;
      c.fillStyle = v > 0 ? `rgba(255,255,255,${v * (light ? 1.5 : 0.7)})` : `rgba(0,0,0,${-v * 1.5})`;
      sector(r1, r2, a1, a2);
      c.fill();
      c.strokeStyle = "rgba(0,0,0,0.16)";
      c.lineWidth = 0.8;
      c.beginPath();
      c.moveTo(ax + Math.cos(a1) * r1, ay + Math.sin(a1) * r1);
      c.lineTo(ax + Math.cos(a1) * r2, ay + Math.sin(a1) * r2);
      c.stroke();
    }
    // Coffers: deep pockets whose far wall, the one that faces the opening, takes the light.
    const n = Math.max(6, Math.round((TAU * rm) / (wk * 1.7)));
    const off = k * 0.37;
    const pad = wk * 0.2;
    for (let i = 0; i < n; i++) {
      const a1 = off + ((i + 0.19) / n) * TAU;
      const a2 = off + ((i + 0.81) / n) * TAU;
      c.fillStyle = rgb(mixRgb(tone, T.deep, light ? 0.5 : 0.72));
      sector(r1 + pad, r2 - pad, a1, a2);
      c.fill();
      c.fillStyle = light ? "rgba(30,34,50,0.35)" : "rgba(0,0,0,0.5)";
      sector(r1 + pad, r1 + pad + wk * 0.22, a1, a2);
      c.fill();
      c.fillStyle = rgb(mixRgb(tone, [255, 255, 255], light ? 0.5 : 0.22));
      sector(r2 - pad - Math.max(2, wk * 0.07), r2 - pad, a1, a2);
      c.fill();
    }
  }
  // Pores, and the marks water leaves on its way down the dome.
  for (let i = 0; i < 7000; i++) {
    c.fillStyle = r() > 0.3 ? `rgba(0,0,0,${0.06 + r() * 0.16})` : `rgba(255,255,255,${(light ? 0.22 : 0.05) * r()})`;
    c.fillRect(r() * W, r() * H, 0.6 + r() * 1.4, 0.6 + r() * 1.2);
  }
  for (let i = 0; i < 90; i++) {
    const a = r() * TAU;
    const d0 = r0 + r() * (far - r0);
    const d1 = d0 + 30 + r() * 140;
    const g = c.createLinearGradient(ax + Math.cos(a) * d0, ay + Math.sin(a) * d0, ax + Math.cos(a) * d1, ay + Math.sin(a) * d1);
    g.addColorStop(0, `rgba(0,0,0,${0.06 + r() * 0.12})`);
    g.addColorStop(1, "rgba(0,0,0,0)");
    c.strokeStyle = g;
    c.lineWidth = 3 + r() * 14;
    c.beginPath();
    c.moveTo(ax + Math.cos(a) * d0, ay + Math.sin(a) * d0);
    c.lineTo(ax + Math.cos(a) * d1, ay + Math.sin(a) * d1);
    c.stroke();
  }
  // The opening: sky, and the thickness of the shell round it.
  const sk = c.createRadialGradient(ax - r0 * 0.3, ay - r0 * 0.3, 0, ax, ay, r0);
  if (light) {
    sk.addColorStop(0, "#f4f8fb");
    sk.addColorStop(1, "#bfd0e0");
  } else {
    sk.addColorStop(0, "#141a2c");
    sk.addColorStop(1, "#070a12");
  }
  c.fillStyle = sk;
  c.beginPath();
  c.arc(ax, ay, r0, 0, 7);
  c.fill();
  if (!light) {
    for (let i = 0; i < 70; i++) {
      const a = r() * 7;
      const d = Math.sqrt(r()) * r0;
      c.fillStyle = `rgba(220,228,245,${0.15 + r() * 0.5})`;
      c.fillRect(ax + Math.cos(a) * d, ay + Math.sin(a) * d, 1.1, 1.1);
    }
  }
  c.lineWidth = 9;
  c.strokeStyle = rgb(light ? mixRgb(T.lit, [255, 255, 255], 0.45) : mixRgb(T.face, T.lit, 0.5));
  c.beginPath();
  c.arc(ax, ay, r0 + 3, 0, 7);
  c.stroke();
  c.lineWidth = 1.4;
  c.strokeStyle = light ? "rgba(40,44,56,0.6)" : "rgba(0,0,0,0.8)";
  c.beginPath();
  c.arc(ax, ay, r0 - 1.5, 0, 7);
  c.stroke();

  // The gallery rail the controls stand on, and a flat patch of the dome's own tone behind the words.
  const [ocv, o] = offscreen(scratch, W, H, dpr);
  wash(o, domeWords(G, ax, ay, r0), light ? [200, 196, 188] : [28, 29, 34], 0.86);
  o.fillStyle = light ? "rgba(30,34,50,0.3)" : "rgba(0,0,0,0.55)";
  o.fillRect(0, floor - 8, W, 8);
  concrete(o, 0, floor, W, H - floor, { base: light ? T.lit : T.shade, seed: 4, dir: "h", board: 22, light, stains: 0 });
  o.fillStyle = light ? "rgba(255,255,255,0.7)" : "rgba(255,255,255,0.14)";
  o.fillRect(0, floor, W, 1.4);
  return { G, light, T, dcv, ocv, ax, ay, R, N, far, floor, lv: new Float32Array(N), sc: new Float32Array(N + 1).fill(1) };
}
