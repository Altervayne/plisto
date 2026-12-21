/*
 * The mason of Mosaic's floor: takes stones as four-cornered cells and keeps the ones the floor still has room for.
 * What is laid first wins. A cell that meets laid stones is cut in four and tried again, so the ground is fitted
 * round an ornament with small filler stones and no motif has to know what it stands beside.
 *
 * Coordinates are css px. A slow warp of a pixel or so bends every course a little, the same bend for neighbours, so
 * the hand shows without opening gaps.
 */

// -- Type Imports --
import type { MockRgb } from "../../shared/mockStage";

export type Pt = readonly [number, number];

/** Floats a stone takes: corners (8), front rgb, order, back rgb, glint, tilt x and y, seed, band. */
export const STONE_FLOATS = 20;

/** A colour a stone can have: the face laid up, and the one a turn brings up. */
export interface Stone {
  front: MockRgb;
  back: MockRgb;
}

/** The share of the floor that must be laid before a zone's stones start and end, and the band that lights them: -1 for
 * plain stones, which neither light up nor turn. */
export interface Zone {
  from: number;
  to: number;
  band: number;
  // How strongly the band catches the stones, 0..1.
  glint: number;
}

export interface Mason {
  w: number;
  h: number;
  // The zone the next stones belong to.
  zone: Zone;
  // Stones laid so far, and their floats.
  count: number;
  data: Float32Array;
  // Marks a rect as taken, so no stone is laid on it.
  reserve: (x: number, y: number, w: number, h: number) => void;
  // Lays a cell from its corners in order round it. `late` stones (the ground) come after the zone's ornament.
  lay: (a: Pt, b: Pt, c: Pt, d: Pt, stone: Stone, late?: boolean, vary?: number) => void;
}

const vnoise = (x: number, y: number) => {
  const h = (i: number, j: number) => {
    const s = Math.sin(i * 127.1 + j * 311.7) * 43758.5453;
    return s - Math.floor(s);
  };
  const i = Math.floor(x);
  const j = Math.floor(y);
  const u = (x - i) * (x - i) * (3 - 2 * (x - i));
  const v = (y - j) * (y - j) * (3 - 2 * (y - j));
  const a = h(i, j) * (1 - u) + h(i + 1, j) * u;
  return a * (1 - v) + (h(i, j + 1) * (1 - u) + h(i + 1, j + 1) * u) * v;
};

/** The hand's drift at a point, in px, the same for every stone that meets there. */
export function drift(x: number, y: number, k: number): [number, number] {
  return [
    k * (Math.sin(y * 0.031 + 1.7) * 0.6 + Math.sin(x * 0.083 + y * 0.057) * 0.5),
    k * (Math.sin(x * 0.027 + 0.4) * 0.6 + Math.sin(y * 0.079 - x * 0.061) * 0.5),
  ];
}

/** Smallest side worth cutting a filler to, in px. */
const LEAST = 2.6;

export function createMason(w: number, h: number, sway: number, R: () => number): Mason {
  const W = Math.ceil(w);
  const H = Math.ceil(h);
  const taken = new Uint8Array(W * H);

  const m: Mason = {
    w,
    h,
    zone: { from: 0, to: 0, band: 0, glint: 0 },
    count: 0,
    data: new Float32Array(STONE_FLOATS * 4096),
    reserve(x, y, rw, rh) {
      for (let j = Math.max(0, Math.round(y)); j < Math.min(H, Math.round(y + rh)); j++) {
        taken.fill(1, j * W + Math.max(0, Math.round(x)), j * W + Math.min(W, Math.max(0, Math.round(x + rw))));
      }
    },
    lay(a, b, c, d, stone, late = false, vary = 1) {
      const q = [a, b, c, d].map((p) => {
        const [dx, dy] = drift(p[0], p[1], sway);
        return [p[0] + dx, p[1] + dy] as [number, number];
      });
      place(q, stone, late, vary, 0);
    },
  };

  const push = (q: [number, number][], stone: Stone, late: boolean, vary: number) => {
    if ((m.count + 1) * STONE_FLOATS > m.data.length) {
      const more = new Float32Array(m.data.length * 2);
      more.set(m.data);
      m.data = more;
    }
    const cx = (q[0][0] + q[1][0] + q[2][0] + q[3][0]) / 4;
    const cy = (q[0][1] + q[1][1] + q[2][1] + q[3][1]) / 4;
    const z = m.zone;
    // Patches rather than single stones: a mason fills one place, then moves on.
    const when = 0.8 * vnoise(cx / 46, cy / 46) + 0.2 * R();
    const order = z.from + (z.to - z.from) * (late ? 0.42 + 0.58 * when : 0.62 * when);
    // Every stone is its own piece, and every bag of stones a slightly different quarry.
    const k = 1 + vary * ((R() - 0.5) * 0.26 + (vnoise(cx / 70 + 9, cy / 70) - 0.5) * 0.2);
    const warm = vary * (R() - 0.5) * 9;
    const at = m.count * STONE_FLOATS;
    const f = m.data;
    for (let i = 0; i < 4; i++) {
      f[at + i * 2] = q[i][0];
      f[at + i * 2 + 1] = q[i][1];
    }
    f[at + 8] = (stone.front[0] * k + warm) / 255;
    f[at + 9] = (stone.front[1] * k) / 255;
    f[at + 10] = (stone.front[2] * k - warm) / 255;
    f[at + 11] = order;
    f[at + 12] = (stone.back[0] * k + warm) / 255;
    f[at + 13] = (stone.back[1] * k) / 255;
    f[at + 14] = (stone.back[2] * k - warm) / 255;
    f[at + 15] = z.glint * R() ** 3;
    f[at + 16] = (R() - 0.5) * vary;
    f[at + 17] = (R() - 0.5) * vary;
    f[at + 18] = R();
    f[at + 19] = z.band;
    m.count++;
  };

  const place = (q: [number, number][], stone: Stone, late: boolean, vary: number, depth: number) => {
    let x0 = Infinity;
    let y0 = Infinity;
    let x1 = -Infinity;
    let y1 = -Infinity;
    let area = 0;
    for (let i = 0; i < 4; i++) {
      const p = q[i];
      const n = q[(i + 1) & 3];
      x0 = Math.min(x0, p[0]);
      x1 = Math.max(x1, p[0]);
      y0 = Math.min(y0, p[1]);
      y1 = Math.max(y1, p[1]);
      area += p[0] * n[1] - n[0] * p[1];
    }
    if (x1 < 0 || y1 < 0 || x0 > W || y0 > H || Math.abs(area) < 3) return;
    const s = area > 0 ? 1 : -1;
    const ix0 = Math.max(0, Math.floor(x0));
    const ix1 = Math.min(W - 1, Math.ceil(x1));
    const iy0 = Math.max(0, Math.floor(y0));
    const iy1 = Math.min(H - 1, Math.ceil(y1));
    const inside = (x: number, y: number) => {
      for (let i = 0; i < 4; i++) {
        const p = q[i];
        const n = q[(i + 1) & 3];
        if (s * ((n[0] - p[0]) * (y - p[1]) - (n[1] - p[1]) * (x - p[0])) < 0) return false;
      }
      return true;
    };
    let all = 0;
    let hit = 0;
    for (let y = iy0; y <= iy1; y++) {
      for (let x = ix0; x <= ix1; x++) {
        if (!inside(x + 0.5, y + 0.5)) continue;
        all++;
        hit += taken[y * W + x];
      }
    }
    if (all === 0) return;
    const share = hit / all;
    if (share <= 0.2) {
      for (let y = iy0; y <= iy1; y++) {
        for (let x = ix0; x <= ix1; x++) if (inside(x + 0.5, y + 0.5)) taken[y * W + x] = 1;
      }
      push(q, stone, late, vary);
      return;
    }
    if (share > 0.93 || depth > 1) return;
    const mid = (a: Pt, b: Pt): [number, number] => [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2];
    const len = (a: Pt, b: Pt) => Math.hypot(a[0] - b[0], a[1] - b[1]);
    const along = Math.max(len(q[0], q[1]), len(q[2], q[3])) / 2 >= LEAST;
    const across = Math.max(len(q[1], q[2]), len(q[3], q[0])) / 2 >= LEAST;
    if (!along && !across) return;
    const ab = mid(q[0], q[1]);
    const cd = mid(q[2], q[3]);
    const bc = mid(q[1], q[2]);
    const da = mid(q[3], q[0]);
    const o = mid(ab, cd);
    const cuts: [number, number][][] =
      along && across
        ? [[q[0], ab, o, da], [ab, q[1], bc, o], [o, bc, q[2], cd], [da, o, cd, q[3]]]
        : along
          ? [[q[0], ab, cd, q[3]], [ab, q[1], q[2], cd]]
          : [[q[0], q[1], bc, da], [da, bc, q[2], q[3]]];
    for (const c of cuts) place(c, stone, late, vary, depth + 1);
  };

  return m;
}
