/*
 * The broken wall as triangles: each slab one run of vertices in its own frame, about its centre, in the order it is
 * painted (the penumbra, the broken sides, the shade at their foot, the bars, the face, the rim line). The run is
 * built once per wall; a frame only places it.
 */

// -- Type Imports --
import type { Pt } from "./blow";

/** Floats a vertex holds: its point, a second point, then the kind and three values the kind reads. */
export const VERTEX = 8;

export const KIND = { penumbra: 0, side: 1, foot: 2, bar: 3, face: 4, rim: 5 } as const;

/** The scales of the penumbra's four steps. */
const STEPS = [1.1, 1.03, 0.96, 0.89];
// The furthest a mitred corner reaches, against the offset.
const MITRE = 4;

export const signedArea = (p: Pt[]) => p.reduce((s, q, i) => s + q[0] * p[(i + 1) % p.length][1] - p[(i + 1) % p.length][0] * q[1], 0);

const cross = (a: Pt, b: Pt, c: Pt) => (b[0] - a[0]) * (c[1] - a[1]) - (b[1] - a[1]) * (c[0] - a[0]);

/** The triangles of a simple polygon by ear clipping, as indices into it. */
export function triangulate(p: Pt[]): number[] {
  const wind = signedArea(p) > 0 ? 1 : -1;
  const left = p.map((_, i) => i);
  const out: number[] = [];
  let i = 0;
  let tried = 0;
  while (left.length > 3) {
    const n = left.length;
    const [a, b, c] = [left[(i + n - 1) % n], left[i % n], left[(i + 1) % n]];
    const turn = cross(p[a], p[b], p[c]) * wind;
    const ear =
      turn >= 0 &&
      !left.some((k) => k !== a && k !== b && k !== c && cross(p[a], p[b], p[k]) * wind > 0 && cross(p[b], p[c], p[k]) * wind > 0 && cross(p[c], p[a], p[k]) * wind > 0);
    // A polygon that crosses itself may offer no ear: clip one anyway rather than stall.
    if (ear || tried > n) {
      out.push(a, b, c);
      left.splice(i % n, 1);
      tried = 0;
    } else {
      i++;
      tried++;
    }
    i %= left.length;
  }
  out.push(left[0], left[1], left[2]);
  return out;
}

/** The polygon moved by `d` px into itself (out of itself when negative), its corners mitred. */
export function offsetPoly(p: Pt[], d: number): Pt[] {
  const wind = signedArea(p) > 0 ? 1 : -1;
  const n = p.length;
  const normal = (u: Pt, v: Pt): Pt => {
    const l = Math.hypot(v[0] - u[0], v[1] - u[1]) || 1;
    return [(-(v[1] - u[1]) / l) * wind, ((v[0] - u[0]) / l) * wind];
  };
  return p.map((q, i): Pt => {
    const a = normal(p[(i + n - 1) % n], q);
    const b = normal(q, p[(i + 1) % n]);
    const k = 1 / Math.max(1e-3, 1 + a[0] * b[0] + a[1] * b[1]);
    let x = (a[0] + b[0]) * k;
    let y = (a[1] + b[1]) * k;
    const l = Math.hypot(x, y);
    if (l > MITRE) {
      x *= MITRE / l;
      y *= MITRE / l;
    }
    return [q[0] + x * d, q[1] + y * d];
  });
}

/** A broken bar, both ends from the slab's centre. */
export interface Bar {
  a: Pt;
  b: Pt;
}

/** Appends one slab's vertices to `out`. `foot` is the width of the shade at the foot of the sides. */
export function slabMesh(out: number[], poly: Pt[], c: Pt, bars: Bar[], foot: number, scale: number) {
  const p = poly.map((q): Pt => [q[0] - c[0], q[1] - c[1]]);
  const wind = signedArea(p) > 0 ? 1 : -1;
  const tris = triangulate(p);
  const v = (q: Pt, b: Pt, kind: number, x = 0, y = 0, z = 0) => out.push(q[0], q[1], b[0], b[1], kind, x, y, z);
  // A closed band between two outlines.
  const band = (a: Pt[], b: Pt[], kind: number) => {
    for (let i = 0; i < a.length; i++) {
      const j = (i + 1) % a.length;
      for (const q of [a[i], a[j], b[j], a[i], b[j], b[i]]) v(q, q, kind);
    }
  };
  for (const k of STEPS) for (const i of tris) v(p[i], p[i], KIND.penumbra, k);
  for (let i = 0; i < p.length; i++) {
    const j = (i + 1) % p.length;
    // A corner is which end, plus two for the foot.
    for (const corner of [0, 1, 3, 0, 3, 2]) v(p[i], p[j], KIND.side, corner, wind);
  }
  band(p, offsetPoly(p, foot), KIND.foot);
  for (const bar of bars) {
    // Its shadow, its rust, then the lit side of it: width, and which of the three.
    for (const [w, pass] of [[6, 0], [6, 1], [3.6, 2]]) {
      for (const [end, side] of [[0, -1], [1, -1], [1, 1], [0, -1], [1, 1], [0, 1]]) v(bar.a, bar.b, KIND.bar, side * w * scale * 0.5, end, pass);
    }
  }
  for (const i of tris) v(p[i], p[i], KIND.face);
  band(offsetPoly(p, -0.5), offsetPoly(p, 0.5), KIND.rim);
}
