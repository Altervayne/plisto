/*
 * The Life field: Conway's rules on a lattice of cells around the cover, and what the song drops into it. The
 * words, the cover and the rim are dead ground where a cell cannot live. A field is laid already lived in, from a
 * seeded soup run on until most of it has settled. Every chance is drawn from the field's own LCG, so the same
 * layout and signal give the same field.
 */

// -- Local Imports --
import { solids } from "../shared/dots";
import { clamp } from "../shared/lines";

// -- Type Imports --
import type { Room } from "../shared/lines";

export const GLIDER: readonly (readonly [number, number])[] = [[1, 0], [2, 1], [0, 2], [1, 2], [2, 2]];
export const BLOOM: readonly (readonly [number, number])[] = [[1, 0], [2, 0], [0, 1], [1, 1], [1, 2]];

export interface Life {
  L: Room;
  // Cell pitch, columns, rows and the css px of the grid's top-left corner.
  P: number;
  cols: number;
  rows: number;
  ox: number;
  oy: number;
  alive: Uint8Array;
  next: Uint8Array;
  // Generations a cell has stood, the eased size of its dot, and the fading mark a death leaves.
  age: Uint16Array;
  vis: Float32Array;
  ash: Float32Array;
  // 1 where a cell cannot live, and each cell's distance from the cover's centre.
  dead: Uint8Array;
  wave: Float32Array;
  // Cells alive after the last generation, and cells that are not dead ground.
  living: number;
  free: number;
  // The LCG, the generations owed, the glider pair next to leave, the clock and the last beat.
  seed: number;
  acc: number;
  pair: number;
  clock: number;
  beatAt: number;
  beatAmp: number;
  midGap: number;
  highGap: number;
}

export const rnd = (S: Life) => {
  S.seed = (S.seed * 1664525 + 1013904223) >>> 0;
  return S.seed / 4294967296;
};

/** A field for the room at the pitch of its layout, laid already lived in. */
export function layField(L: Room, ambient: boolean): Life {
  const P = ambient ? 12 : 10;
  const x0 = L.b.x0 + (L.masked ? 6 : 0);
  const x1 = L.b.x1 + (L.masked ? 30 : 0);
  const y1 = L.b.y1 + 4;
  const cols = Math.floor((x1 - x0) / P);
  const rows = Math.floor((y1 - 6) / P);
  const n = cols * rows;
  const S: Life = {
    L,
    P,
    cols,
    rows,
    ox: x0 + (x1 - x0 - cols * P) / 2,
    oy: y1 - rows * P,
    alive: new Uint8Array(n),
    next: new Uint8Array(n),
    age: new Uint16Array(n),
    vis: new Float32Array(n),
    ash: new Float32Array(n),
    dead: new Uint8Array(n),
    wave: new Float32Array(n),
    living: 0,
    free: 1,
    seed: 5,
    acc: 0,
    pair: 0,
    clock: 0,
    beatAt: -9,
    beatAmp: 0,
    midGap: 0,
    highGap: 0,
  };
  ground(S, L);
  for (let i = 0; i < n; i++) {
    const x = i % cols;
    const y = (i / cols) | 0;
    const patch = Math.sin(x * 0.31 + 1) * Math.sin(y * 0.37 + 2) + 0.4 * Math.sin(x * 0.11 - y * 0.07);
    S.alive[i] = !S.dead[i] && patch > 0.05 && rnd(S) < 0.36 ? 1 : 0;
  }
  for (let k = 0; k < 60; k++) generation(S, 1);
  for (let i = 0; i < n; i++) {
    S.vis[i] = S.alive[i];
    S.ash[i] *= 0.5;
  }
  return S;
}

/** Marks the dead ground: the solid things and the rim. A cell caught under it dies. */
export function ground(S: Life, L: Room) {
  const { dead, alive, vis, ash, wave, cols, rows, P, ox, oy } = S;
  S.L = L;
  dead.fill(0);
  S.free = 0;
  for (const r of solids(L, 16, 12)) {
    for (let y = 0; y < rows; y++) {
      for (let x = 0; x < cols; x++) {
        const cx = ox + (x + 0.5) * P;
        const cy = oy + (y + 0.5) * P;
        if (cx > r[0] - 2 && cx < r[0] + r[2] + 2 && cy > r[1] - 2 && cy < r[1] + r[3] + 2) dead[y * cols + x] = 1;
      }
    }
  }
  for (let y = 0; y < rows; y++) {
    for (let x = 0; x < cols; x++) {
      const i = y * cols + x;
      if (x === 0 || y === 0 || x === cols - 1 || y === rows - 1) dead[i] = 1;
      wave[i] = Math.hypot(ox + (x + 0.5) * P - L.cover.cx, oy + (y + 0.5) * P - L.cover.cy);
      if (dead[i]) {
        alive[i] = 0;
        vis[i] = 0;
        ash[i] = 0;
      } else S.free++;
    }
  }
}

/**
 * One generation. A birth takes with chance `birth`, drawn only when below 1; a death leaves its mark. A cell's age
 * counts the generations it has stood.
 */
export function generation(S: Life, birth: number) {
  const { alive, next, age, ash, dead, cols, rows } = S;
  for (let y = 1; y < rows - 1; y++) {
    for (let x = 1; x < cols - 1; x++) {
      const i = y * cols + x;
      if (dead[i]) {
        next[i] = 0;
        continue;
      }
      const n = alive[i - cols - 1] + alive[i - cols] + alive[i - cols + 1] + alive[i - 1] + alive[i + 1] + alive[i + cols - 1] + alive[i + cols] + alive[i + cols + 1];
      next[i] = alive[i] ? (n === 2 || n === 3 ? 1 : 0) : n === 3 && (birth >= 1 || rnd(S) < birth) ? 1 : 0;
    }
  }
  let living = 0;
  for (let i = 0; i < alive.length; i++) {
    if (next[i]) {
      age[i] = alive[i] ? Math.min(60000, age[i] + 1) : 0;
      living++;
    } else if (alive[i]) ash[i] = 1;
    alive[i] = next[i];
  }
  S.living = living;
}

/** Stamps a shape with its top left at a cell, mirrored by sx and sy, on ground cleared around it. */
export function stamp(S: Life, shape: readonly (readonly [number, number])[], cx: number, cy: number, sx: number, sy: number) {
  const { alive, ash, age, dead, cols, rows } = S;
  for (let y = -1; y <= 3; y++) {
    for (let x = -1; x <= 3; x++) {
      const px = cx + sx * x;
      const py = cy + sy * y;
      if (px > 0 && py > 0 && px < cols - 1 && py < rows - 1 && alive[py * cols + px]) {
        alive[py * cols + px] = 0;
        ash[py * cols + px] = 1;
      }
    }
  }
  for (const [x, y] of shape) {
    const px = cx + sx * x;
    const py = cy + sy * y;
    const i = py * cols + px;
    if (px > 0 && py > 0 && px < cols - 1 && py < rows - 1 && !dead[i]) {
      alive[i] = 1;
      age[i] = 0;
    }
  }
}

/** A free cell picked at random, at least a few cells from anything solid; null when none is found. */
export function freeSpot(S: Life, u: number | null): [number, number] | null {
  const { dead, cols, rows } = S;
  for (let k = 0; k < 24; k++) {
    const x = u == null ? 3 + Math.floor(rnd(S) * (cols - 8)) : clamp(Math.round(u * (cols - 8) + (rnd(S) - 0.5) * 6), 3, cols - 6);
    const y = 3 + Math.floor(rnd(S) * (rows - 8));
    if (!dead[y * cols + x] && !dead[(y + 2) * cols + x + 2] && !dead[y * cols + x + 2] && !dead[(y + 2) * cols + x]) return [x, y];
  }
  return null;
}

/** Sends the next pair of gliders out: from the cover's corners, or from mid-stage when the cover sits in its corner. */
export function launch(S: Life) {
  const { L, ox, oy, P } = S;
  const c = L.cover;
  const cell = (px: number, py: number): [number, number] => [Math.round((px - ox) / P - 0.5), Math.round((py - oy) / P - 0.5)];
  const m = L.center ? 30 : -4 * P;
  const corners = [
    [c.x - m, c.y - m, -1, -1],
    [c.x + c.w + m, c.y + c.h + m, 1, 1],
    [c.x + c.w + m, c.y - m, 1, -1],
    [c.x - m, c.y + c.h + m, -1, 1],
  ];
  for (const [px, py, sx, sy] of corners.slice(S.pair * 2, S.pair * 2 + 2)) {
    const [x, y] = cell(L.center ? px : (px + c.cx) / 2, L.center ? py : (py + c.cy) / 2);
    stamp(S, GLIDER, x, y, sx, sy);
  }
  S.pair = 1 - S.pair;
}
