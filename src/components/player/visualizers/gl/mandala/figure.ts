/*
 * The figures of the Mandala, traced as the context's current path in CSS pixels: the eight rings round the palace
 * and their motifs, and the palace wall with its four gates.
 */

// -- Local Imports --
import { TAU } from "../shared/lines";

// -- Type Imports --
import type { LineCtx } from "../shared/lines";

export type MotifKind = "petal" | "bead" | "diamond" | "scallop" | "ray";

// Motif, folds and thickness in ring units, inside out; ring i reads bands 3i..3i+2.
export const RINGS: readonly (readonly [MotifKind, number, number])[] = [
  ["petal", 16, 1.25],
  ["bead", 32, 0.45],
  ["diamond", 24, 0.95],
  ["scallop", 32, 0.55],
  ["petal", 24, 1.3],
  ["ray", 72, 0.55],
  ["petal", 40, 1],
  ["bead", 64, 0.42],
];

/**
 * Traces `n` motifs round (cx, cy), standing on radius `r0` and `hh` tall, the first at angle `phi`. `wf` narrows a
 * petal or a diamond against its share of the turn.
 */
export function motif(c: LineCtx, kind: MotifKind, cx: number, cy: number, r0: number, hh: number, n: number, phi: number, wf = 1) {
  const d = (Math.PI / n) * wf;
  const r1 = r0 + hh;
  const rm = r0 + hh / 2;
  const P = (a: number, r: number): [number, number] => [cx + Math.cos(a) * r, cy + Math.sin(a) * r];
  c.beginPath();
  for (let k = 0; k < n; k++) {
    const a = phi + (k * TAU) / n;
    if (kind === "petal") {
      c.moveTo(...P(a - d, r0));
      c.bezierCurveTo(...P(a - d * 1.08, r0 + hh * 0.42), ...P(a - d * 0.5, r0 + hh * 0.7), ...P(a, r1));
      c.bezierCurveTo(...P(a + d * 0.5, r0 + hh * 0.7), ...P(a + d * 1.08, r0 + hh * 0.42), ...P(a + d, r0));
    } else if (kind === "scallop") {
      c.moveTo(...P(a - d, r0));
      c.quadraticCurveTo(...P(a, r0 + hh * 1.9), ...P(a + d, r0));
    } else if (kind === "diamond") {
      c.moveTo(...P(a, r0));
      c.lineTo(...P(a + d * 0.78, rm));
      c.lineTo(...P(a, r1));
      c.lineTo(...P(a - d * 0.78, rm));
      c.closePath();
    } else if (kind === "bead") {
      const [x, y] = P(a, rm);
      const br = Math.min(hh * 0.42, d * rm * 0.62);
      c.moveTo(x + br, y);
      c.arc(x, y, br, 0, TAU);
    } else {
      // Rays alternate long and short.
      c.moveTo(...P(a, r0));
      c.lineTo(...P(a, r0 + hh * (k % 2 ? 0.5 : 1)));
    }
  }
}

/** Traces the palace: a double wall `off` outside a cover of side `S`, with a stepped gate on each side. */
export function gates(c: LineCtx, cx: number, cy: number, S: number, rad: number, off: number) {
  const h = S / 2 + off;
  const gw = S * 0.13;
  const gd = S * 0.045;
  const lw = S * 0.2;
  c.beginPath();
  c.roundRect(cx - h, cy - h, h * 2, h * 2, rad + off);
  c.roundRect(cx - h + 7, cy - h + 7, h * 2 - 14, h * 2 - 14, rad + off - 5);
  for (let q = 0; q < 4; q++) {
    const ux = Math.cos((q * TAU) / 4);
    const uy = Math.sin((q * TAU) / 4);
    const vx = -uy;
    const vy = ux;
    const at = (u: number, v: number): [number, number] => [cx + ux * (h + u) + vx * v, cy + uy * (h + u) + vy * v];
    c.moveTo(...at(0, -gw));
    c.lineTo(...at(gd, -gw));
    c.lineTo(...at(gd, -lw));
    c.lineTo(...at(gd * 1.9, -lw));
    c.lineTo(...at(gd * 1.9, lw));
    c.lineTo(...at(gd, lw));
    c.lineTo(...at(gd, gw));
    c.lineTo(...at(0, gw));
  }
}
