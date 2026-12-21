/*
 * How Mosaic lays a cover. Each tessera is a hand-cut square turned toward the local contour of the art (the
 * smoothed structure tensor of its luma), cut in four where the art has a strong edge, its corners nicked. Lettering
 * is set as an inscription: small square tesserae in straight courses, each the letter's colour or the ground's.
 * Every tessera has a back: the nearest of the cover's three colours at the front's tone.
 */

// -- Local Imports --
import { letterAt } from "../shared/coverPlay";
import { clamp } from "../shared/lines";

// -- Type Imports --
import type { CoverGrid, Lettering } from "../shared/coverPlay";
import type { MockRgb } from "../shared/mockStage";

/** Tesserae across the tile: fewer on a small tile, so each still reads as a cut stone. */
export const acrossFor = (w: number) => (w < 200 ? 18 : 38);

export type Nicks = [number, number][];

/** A tessera of the tile, in tile units (0..1 across and down). */
export interface Tessera {
  u: number;
  v: number;
  ang: number;
  hw: number;
  hh: number;
  nick: Nicks;
  front: MockRgb;
  back: MockRgb;
  glint: number;
  tilt: number;
}

const luma = (c: readonly number[]) => 0.2126 * c[0] + 0.7152 * c[1] + 0.0722 * c[2];

/** The nearest of the three cover colours, scaled to the given colour's tone so a turn adds no light. */
export function backOf(front: readonly number[], palette: readonly MockRgb[]): MockRgb {
  const lum = luma(front);
  let pick = palette[0];
  let best = Infinity;
  for (const p of palette) {
    const d = (p[0] - front[0]) ** 2 + (p[1] - front[1]) ** 2 + (p[2] - front[2]) ** 2;
    if (d < best) {
      best = d;
      pick = p;
    }
  }
  const pl = Math.max(1, luma(pick));
  return [clamp((pick[0] * (lum + 8)) / pl, 0, 255), clamp((pick[1] * (lum + 8)) / pl, 0, 255), clamp((pick[2] * (lum + 8)) / pl, 0, 255)];
}

const nicks = (R: () => number, k: number): Nicks => [0, 1, 2, 3].map((): [number, number] => [(R() - 0.5) * k, (R() - 0.5) * k]);

/** The cover grids the laying reads: luma at 64, colour at 128 and 256, and the lettering field. */
export interface LayInput {
  g64: CoverGrid;
  g128: CoverGrid;
  g256: CoverGrid;
  text: Lettering;
}

/** Lays the tesserae of a cover N across. Deterministic: the same cover and N give the same tile. */
export function layTile(inp: LayInput, palette: readonly MockRgb[], N: number, R: () => number): Tessera[] {
  const G = 64;
  const lum = inp.g64.lum;
  const L = (i: number, j: number) => lum[clamp(j, 0, G - 1) * G + clamp(i, 0, G - 1)];
  const jxx = new Float32Array(G * G);
  const jxy = new Float32Array(G * G);
  const jyy = new Float32Array(G * G);
  for (let j = 0; j < G; j++) {
    for (let i = 0; i < G; i++) {
      const gx = L(i + 1, j) - L(i - 1, j);
      const gy = L(i, j + 1) - L(i, j - 1);
      const k = j * G + i;
      jxx[k] = gx * gx;
      jxy[k] = gx * gy;
      jyy[k] = gy * gy;
    }
  }
  const at = (u: number, v: number) => {
    const ci = Math.round(u * G);
    const cj = Math.round(v * G);
    let a = 0;
    let b = 0;
    let d = 0;
    for (let j = cj - 3; j <= cj + 3; j++) {
      for (let i = ci - 3; i <= ci + 3; i++) {
        const k = clamp(j, 0, G - 1) * G + clamp(i, 0, G - 1);
        a += jxx[k];
        b += jxy[k];
        d += jyy[k];
      }
    }
    const c = clamp(cj, 0, G - 1) * G + clamp(ci, 0, G - 1);
    // Along the contour, and how sure the direction is: a flat area falls back to the laying grid.
    return { ang: 0.5 * Math.atan2(2 * b, a - d) + Math.PI / 2, sure: clamp((a + d) * 6, 0, 1), e: Math.sqrt(jxx[c] + jyy[c]) };
  };
  const col = inp.g128.rgb;
  const pick = (u: number, v: number): MockRgb => {
    const k = clamp(Math.floor(v * 128), 0, 127) * 128 + clamp(Math.floor(u * 128), 0, 127);
    return [col[k * 3], col[k * 3 + 1], col[k * 3 + 2]];
  };
  const list: Tessera[] = [];
  const add = (u: number, v: number, size: number, o: { ang: number; sure: number }) => {
    // Turned toward the contour, never more than an eighth of a turn off the grid.
    let ang = o.ang;
    while (ang > Math.PI / 4) ang -= Math.PI / 2;
    while (ang < -Math.PI / 4) ang += Math.PI / 2;
    ang = ang * o.sure * 0.6 + (R() - 0.5) * 0.14;
    const asp = 1 + (R() - 0.5) * 0.3;
    const s = size * (0.84 + R() * 0.1);
    const nick = nicks(R, 0.16);
    const front = pick(u, v);
    list.push({ u, v, ang, hw: (s * asp) / 2, hh: s / asp / 2, nick, front, back: backOf(front, palette), glint: R() ** 3, tilt: (R() - 0.5) * 0.16 });
  };
  // An inscription tessera is the letter's colour or the ground's, by how much of its footprint the stroke covers.
  const LG = 256;
  const ink = inp.text.ink;
  const big = inp.g256.rgb;
  const inscribe = (u: number, v: number, size: number) => {
    let inkN = 0;
    const on3 = [0, 0, 0];
    const off3 = [0, 0, 0];
    for (let b = 0; b < 3; b++) {
      for (let a = 0; a < 3; a++) {
        const uu = u + ((a - 1) * size) / 3;
        const vv = v + ((b - 1) * size) / 3;
        const k = clamp(Math.floor(vv * LG), 0, LG - 1) * LG + clamp(Math.floor(uu * LG), 0, LG - 1);
        const on = ink[k] > 0.5;
        const acc = on ? on3 : off3;
        for (let q = 0; q < 3; q++) acc[q] += big[k * 3 + q];
        if (on) inkN++;
      }
    }
    const on = inkN >= 3;
    const n = Math.max(1, on ? inkN : 9 - inkN);
    const acc = on ? on3 : off3;
    const front: MockRgb = [acc[0] / n, acc[1] / n, acc[2] / n];
    const nick = nicks(R, 0.1);
    const s2 = size * 0.86;
    list.push({ u, v, ang: (R() - 0.5) * 0.06, hw: s2 / 2, hh: s2 / 2, nick, front, back: backOf(front, palette), glint: R() ** 3, tilt: (R() - 0.5) * 0.1 });
  };
  const step = 1 / N;
  for (let j = 0; j < N; j++) {
    for (let i = 0; i < N; i++) {
      const u = (i + 0.5 + (R() - 0.5) * 0.12) * step;
      const v = (j + 0.5 + (R() - 0.5) * 0.12) * step;
      const o = at(u, v);
      const cu = (i + 0.5) * step;
      const cv = (j + 0.5) * step;
      if (letterAt(inp.text.zone, cu, cv) > 0.3 && N > 24) {
        const D = 4;
        for (let b = 0; b < D; b++) {
          for (let a = 0; a < D; a++) inscribe(cu + ((a + 0.5 - D / 2) * step) / D, cv + ((b + 0.5 - D / 2) * step) / D, step / D);
        }
      } else if (o.e > 0.12) {
        for (let q = 0; q < 4; q++) {
          const uu = u + ((q & 1) - 0.5) * (step / 2);
          const vv = v + ((q >> 1) - 0.5) * (step / 2);
          add(uu, vv, step / 2, at(uu, vv));
        }
      } else add(u, v, step, o);
    }
  }
  return list;
}
