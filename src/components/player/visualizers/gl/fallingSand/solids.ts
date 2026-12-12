/*
 * The Falling Sand grid and its solid things. The stage is a lattice of cells, one grain each; the cover, the tile
 * and every block of words are solid cells, grown by a margin so no grain lies against the letters. Where a solid
 * goes is worked out from the grid and not from each rect, so two solids that touch behave as one object.
 */

// -- Local Imports --
import { solids } from "../shared/dots";

// -- Type Imports --
import type { Room } from "../shared/lines";

/** The cell value of a solid; 0 is air, 1..9 the inks of the sand and `SEAM` the pale grains of a beat. */
export const SOLID = 255;
export const SEAM = 10;

// Clear ground kept beside the words, and a gap between two solids too narrow for sand to stand in.
export const WORD_MARGIN = 24;
const MIN_GAP = 100;

export interface Sand {
  L: Room;
  // Cell pitch, columns, rows and the css px of the grid's top-left corner.
  P: number;
  cols: number;
  rows: number;
  ox: number;
  oy: number;
  g: Uint8Array;
  // Where a grain resting above a solid runs to, -1 or 1, and the cells that run.
  slip: Int8Array;
  smooth: Int32Array;
  // Cells in a chute: sand falls through them and never comes to rest in them.
  chute: Uint8Array;
  // The cells of the columns open at the floor, and the columns clear high enough for a bed to stand in.
  open: number;
  roomy: number[];
  // The LCG, the steps owed, the clock of the strata and the bed's state.
  seed: number;
  acc: number;
  clock: number;
  fill: number;
  slump: number;
  dir: number;
  drainT: number;
  stepN: number;
  pale: number;
  since: number;
}

/** An empty grid for the room, at the pitch of its layout, with its solids set. */
export function createSand(L: Room, ambient: boolean): Sand {
  const P = ambient ? 5 : 4;
  const floorY = L.b.y1 + 9;
  const cols = Math.ceil((L.b.x1 - L.b.x0) / P) + (L.masked ? 4 : 0);
  const rows = Math.floor(floorY / P);
  const n = cols * rows;
  const S: Sand = {
    L,
    P,
    cols,
    rows,
    ox: L.b.x0,
    oy: floorY - rows * P,
    g: new Uint8Array(n),
    slip: new Int8Array(n),
    smooth: new Int32Array(0),
    chute: new Uint8Array(n),
    open: 1,
    roomy: [],
    seed: 9,
    acc: 0,
    clock: 0,
    fill: 0,
    slump: 0,
    dir: 1,
    drainT: 0,
    stepN: 0,
    pale: 0,
    since: 9,
  };
  fitSolids(S, L);
  return S;
}

/** Sets the solid cells of the room and where a grain resting above each of them runs to. Grains under a new solid are lost. */
export function fitSolids(S: Sand, L: Room) {
  const { g, slip, chute, cols, rows, P, ox, oy } = S;
  S.L = L;
  for (let i = 0; i < g.length; i++) if (g[i] === SOLID) g[i] = 0;
  for (const r of solids(L, WORD_MARGIN, 9)) {
    const x0 = Math.max(0, Math.ceil((r[0] - ox) / P - 0.5));
    const x1 = Math.min(cols - 1, Math.floor((r[0] + r[2] - ox) / P - 0.5));
    const y0 = Math.max(0, Math.ceil((r[1] - oy) / P - 0.5));
    const y1 = Math.min(rows - 1, Math.floor((r[1] + r[3] - oy) / P - 0.5));
    for (let y = y0; y <= y1; y++) for (let x = x0; x <= x1; x++) g[y * cols + x] = SOLID;
  }
  // A gap between two solids too narrow for a dune is a chute, so no column stands against the words.
  const gap = Math.round(MIN_GAP / P);
  chute.fill(0);
  for (let y = 0; y < rows; y++) {
    let last = -1;
    for (let x = 0; x < cols; x++) {
      if (g[y * cols + x] !== SOLID) continue;
      if (last >= 0 && x - last > 1 && x - last - 1 <= gap) for (let k = last + 1; k < x; k++) chute[y * cols + k] = 1;
      last = x;
    }
  }
  // A solid is smooth: a grain come to rest above it is carried toward its nearer end, so sand never heaps on it. An
  // end with a wall on it or a chute beside it is shut, and the grains all run to the other one.
  slip.fill(0);
  for (let y = 1; y < rows; y++) {
    const top = (x: number) => g[y * cols + x] === SOLID && g[(y - 1) * cols + x] !== SOLID;
    for (let x = 0; x < cols; x++) {
      if (!top(x)) continue;
      const a = x;
      while (x + 1 < cols && top(x + 1)) x++;
      const shutL = a === 0 || g[(y - 1) * cols + a - 1] === SOLID || chute[y * cols + a - 1] === 1;
      const shutR = x === cols - 1 || g[(y - 1) * cols + x + 1] === SOLID || chute[y * cols + x + 1] === 1;
      const mid = (a + x) / 2;
      for (let c = a; c <= x; c++) {
        const d = shutL && !shutR ? 1 : shutR && !shutL ? -1 : c < mid ? -1 : 1;
        for (let yy = y - 1; yy >= 0 && g[yy * cols + c] !== SOLID; yy--) slip[yy * cols + c] = d;
      }
    }
  }
  const list: number[] = [];
  for (let i = 0; i < slip.length; i++) if (slip[i]) list.push(i);
  S.smooth = Int32Array.from(list);
  let open = 0;
  const roomy: number[] = [];
  for (let x = 0; x < cols; x++) {
    if (g[(rows - 1) * cols + x] === SOLID) continue;
    open++;
    let h = 0;
    for (let y = rows - 1; y >= 0 && g[y * cols + x] !== SOLID; y--) h++;
    if (h > rows * 0.45) roomy.push(x);
  }
  S.open = Math.max(1, open) * rows;
  S.roomy = roomy;
}
