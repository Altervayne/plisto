/*
 * The outlines of the cut shapes: points around the origin at unit size. Scissors leave slightly straight runs, so a
 * curve is a few dozen points rather than a smooth path.
 */

// -- Local Imports --
import { lerp, rng, TAU } from "../shared/paint";

export type CutKind = "frond" | "star" | "sliver" | "slab" | "leaf" | "pebble";

export type CutPoint = [number, number];

/** The outline of one shape; the same kind and seed always cut the same shape. */
export function outlineOf(kind: CutKind, seed: number): CutPoint[] {
  const q = rng(seed);
  const pts: CutPoint[] = [];
  if (kind === "frond") {
    // A stem with lobes cut down both sides, widest in the middle.
    const lobes = 5 + ((q() * 3) | 0);
    const side: CutPoint[] = [];
    for (let i = 0; i <= lobes * 8; i++) {
      const u = i / (lobes * 8);
      const env = Math.sin(Math.PI * Math.pow(u, 0.8)) * 0.42 + 0.05;
      side.push([u * 2 - 1, env * (0.3 + 0.7 * Math.pow(Math.abs(Math.sin(u * lobes * Math.PI)), 0.6))]);
    }
    for (const [x, y] of side) pts.push([x + y * 0.35, -y]);
    for (let i = side.length - 1; i >= 0; i--) pts.push([side[i][0] + side[i][1] * 0.35, side[i][1] * 0.9]);
  } else if (kind === "star") {
    const n = 5 + ((q() * 4) | 0);
    for (let i = 0; i < n * 2; i++) {
      const a = (i / (n * 2)) * TAU;
      const d = i % 2 ? 0.36 + q() * 0.12 : 0.85 + q() * 0.25;
      pts.push([Math.cos(a) * d, Math.sin(a) * d]);
    }
  } else if (kind === "sliver") {
    for (let i = 0; i <= 12; i++) {
      const u = i / 12;
      pts.push([u * 2 - 1, -Math.sin(u * Math.PI) * 0.16 + Math.sin(u * 5 + seed) * 0.08]);
    }
    for (let i = 12; i >= 0; i--) {
      const u = i / 12;
      pts.push([u * 2 - 1, Math.sin(u * Math.PI) * 0.1 + Math.sin(u * 5 + seed) * 0.08]);
    }
  } else if (kind === "slab") {
    // An offcut: a rough quadrilateral with one curved bite out of it.
    const k: CutPoint[] = [
      [-1, -0.6 - q() * 0.2],
      [0.9 + q() * 0.2, -0.7],
      [1, 0.55 + q() * 0.2],
      [-0.85, 0.7],
    ];
    for (let e = 0; e < 4; e++) {
      for (let i = 0; i < 6; i++) {
        const u = i / 6;
        const a = k[e];
        const b = k[(e + 1) % 4];
        const bite = e === 2 ? Math.sin(u * Math.PI) * 0.4 : 0;
        pts.push([lerp(a[0], b[0], u), lerp(a[1], b[1], u) - bite]);
      }
    }
  } else {
    // Leaf or pebble: a blob with a few deep waves.
    const n = 2 + ((q() * 3) | 0);
    const ph = q() * 6;
    const deep = kind === "leaf" ? 0.3 : 0.1;
    for (let i = 0; i < 40; i++) {
      const a = (i / 40) * TAU;
      const d = 0.72 + deep * Math.sin(a * n + ph) + 0.1 * Math.sin(a * (n + 3) + ph * 2);
      pts.push([Math.cos(a) * d * 1.15, Math.sin(a) * d * 0.8]);
    }
  }
  return pts;
}
