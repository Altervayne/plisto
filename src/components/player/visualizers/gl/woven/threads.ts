/*
 * The threads of the great kilim in backing pixels: a row of weft-faced cloth, or the same row of bare warp with the
 * draft inked on it. A weft bead is one end wide and two rows tall, each end half a bead out of step with the last,
 * and is shaded by its own round, its twist and the light from the upper left. A slit shows as a dark line. Pure, on
 * typed arrays, so a stage of cloth costs one pass over its pixels.
 */

// -- Local Imports --
import { LOTS, YARN } from "./dyes";

// -- Type Imports --
import type { Draft } from "./draft";

export interface ThreadTable {
  end: number;
  row: number;
  // Shade of a bead at (y * end + x), two rows tall.
  bead: Float32Array;
  // Shade of a warp thread, 0 in the gap beside it; `PLY` rows of pixels tall.
  warp: Float32Array;
}

export const PLY = 6;

export function threadTable(end: number, row: number): ThreadTable {
  const h = row * 2;
  const bead = new Float32Array(end * h);
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < end; x++) {
      const nx = ((x + 0.5) / end) * 2 - 1;
      const ny = ((y + 0.5) / h) * 2 - 1;
      const round = Math.sqrt(1 - nx * nx * 0.8) * (1 - 0.46 * Math.abs(ny) ** 2.4);
      const light = 0.2 * (-nx * 0.45 - ny * 0.8);
      // The ply crosses the bead on a slant.
      const ply = 0.045 * Math.sin(((x + y * 1.7) / Math.max(2, end * 0.42)) * Math.PI);
      bead[y * end + x] = Math.max(0.3, round * 1.06 + light + ply);
    }
  }
  const tall = PLY * Math.max(1, Math.round(end / 5));
  const warp = new Float32Array(end * tall);
  const wide = Math.max(1, end * 0.27);
  for (let y = 0; y < tall; y++) {
    for (let x = 0; x < end; x++) {
      const d = (x + 0.5 - end / 2) / wide;
      if (Math.abs(d) >= 1) continue;
      const ply = ((x / wide + (y / tall) * 2) % 1) * 0.3;
      warp[y * end + x] = Math.max(0.35, Math.sqrt(1 - d * d * 0.7) - d * 0.16 - ply + 0.16);
    }
  }
  return { end, row, bead, warp };
}

const hash = (a: number, b: number) => {
  let h = Math.imul(a, 374761393) + Math.imul(b, 668265263);
  h = Math.imul(h ^ (h >>> 13), 1274126177);
  return ((h ^ (h >>> 16)) >>> 0) / 4294967296;
};

export interface RowInk {
  // The dye lots as rgb triples, the bare wool of the warp and the dark between its threads.
  lots: Float32Array;
  wool: readonly number[];
  gap: readonly number[];
  // How far the warp takes the ink.
  ink: number;
}

/**
 * Draws weft row `r` into `out`, `w` px wide and one row tall, from the draft end at `x0`. `lotOf` gives the dye lot
 * of a band in a pass; `bare` draws the warp instead. `bright` lifts the lot of the whole row.
 */
export function paintRow(
  out: Uint8ClampedArray,
  w: number,
  x0: number,
  r: number,
  rows: number,
  d: Draft,
  t: ThreadTable,
  ink: RowInk,
  lotOf: (pass: number, band: number) => number,
  bright: (r: number) => number,
  bare: boolean,
) {
  const { end, row } = t;
  const N = d.ends;
  const P = d.passes;
  const tall = t.warp.length / end;
  for (let q = 0; q < N; q++) {
    // A bead covers rows b and b + 1.
    const b = bare ? r : r - ((r + q) & 1);
    const pass = Math.floor(b / rows);
    const o = (((pass % P) + P) % P) * N + q;
    const y = d.yarn[o];
    const lot = bare ? 1 : Math.min(LOTS - 1, lotOf(pass, d.band[o]) + bright(b));
    const c = (y * LOTS + lot) * 3;
    let cr = ink.lots[c];
    let cg = ink.lots[c + 1];
    let cb = ink.lots[c + 2];
    // Abrash: the dye wanders from hank to hank, and a little from bead to bead.
    const hank = 0.93 + 0.13 * hash(pass >> 1, y + 11) + 0.07 * (hash(q, b) - 0.5);
    const left = x0 + q * end;
    const slit = d.slit[o] === 1 && y > YARN.tone;
    if (bare) {
      const k = y <= YARN.tone ? ink.ink * 0.3 : ink.ink;
      const back = q & 1 ? 0.84 : 1;
      cr = (ink.wool[0] + (cr - ink.wool[0]) * k) * back;
      cg = (ink.wool[1] + (cg - ink.wool[1]) * k) * back;
      cb = (ink.wool[2] + (cb - ink.wool[2]) * k) * back;
    }
    for (let j = 0; j < row; j++) {
      const ty = bare ? ((((-r * row + j) % tall) + tall) % tall) * end : ((b === r ? row : 0) + j) * end;
      const line = j * w;
      for (let i = 0; i < end; i++) {
        const x = left + i;
        if (x < 0 || x >= w) continue;
        const p = (line + x) * 4;
        let s = bare ? t.warp[ty + i] : t.bead[ty + i] * hank;
        if (bare && s === 0) {
          out[p] = ink.gap[0];
          out[p + 1] = ink.gap[1];
          out[p + 2] = ink.gap[2];
          out[p + 3] = 255;
          continue;
        }
        if (slit && !bare && i === 0) s *= 0.42;
        out[p] = cr * s;
        out[p + 1] = cg * s;
        out[p + 2] = cb * s;
        out[p + 3] = 255;
      }
    }
  }
}
