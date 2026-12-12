/*
 * The Cymatics plate and its sand, in CSS pixels. The plate is the room the scene has, driven at the cover; the sand
 * is the cover ground to dust, each grain keeping the colour of the cover pixel it started under. A grain hops as far
 * as the plate moves beneath it and walks toward the nearest still line, so it comes to rest on the nodal lines. Sand
 * that lands on the cover, the corner tile or the words is swept back onto the plate.
 *
 * Every lay reseeds the plate's own LCG, and the sand steps on fixed counts, so the same frames give the same sand.
 */

// -- Local Imports --
import { MODES } from "./figure";
import { clamp } from "../shared/lines";

// -- Type Imports --
import type { Figure } from "./figure";
import type { Room } from "../shared/lines";
import type { MockRgb } from "../shared/mockStage";

const HP = Math.PI / 2;

// The side of the cover sample a grain takes its colour from.
export const DUST = 64;

// Steps the sand takes on a new plate, so it has already found its lines when the scene opens.
const PRELAY = 90;

export interface Plate {
  // left, top, right, bottom of the plate.
  room: [number, number, number, number];
  // The mount the figure is centred on, and the figure's half extents.
  pcx: number;
  pcy: number;
  SX: number;
  SY: number;
  // Rects the sand is swept off, as left, top, right, bottom.
  keep: [number, number, number, number][];
  N: number;
  X: Float32Array;
  Y: Float32Array;
  VX: Float32Array;
  VY: Float32Array;
  C: Uint8Array;
  // The figure's cosines and sines along each axis, one entry per CSS px: [cos a, sin a, cos b, sin b] for the
  // figure, then the same for the one it is leaving.
  TX: Float32Array;
  TY: Float32Array;
  tw: number;
  th: number;
  seed: number;
}

const rnd = (p: Plate) => {
  p.seed = (p.seed * 1664525 + 1013904223) >>> 0;
  return p.seed / 4294967296;
};

function place(p: Plate, n: number) {
  const { room, keep } = p;
  for (let tries = 0; tries < 20; tries++) {
    const x = room[0] + rnd(p) * (room[2] - room[0]);
    const y = room[1] + rnd(p) * (room[3] - room[1]);
    if (!keep.some((k) => x > k[0] && x < k[2] && y > k[1] && y < k[3])) {
      p.X[n] = x;
      p.Y[n] = y;
      return;
    }
  }
}

/**
 * Lays a new plate on the room and pre-lays its sand under the figure as it stands. `dust` is the cover as DUST x DUST
 * RGBA bytes, top row first, or null to colour the grains from the palette.
 */
export function layPlate(L: Room, dust: Uint8ClampedArray | null, palette: readonly MockRgb[], fg: Figure): Plate {
  const c = L.cover;
  const B = L.b;
  const room: Plate["room"] = [L.masked ? B.x0 + 10 : 0, L.masked ? 8 : 0, L.masked ? B.x1 - 14 : L.W, B.y1];
  const pcx = L.center ? c.cx : (room[0] + room[2]) / 2;
  const pcy = L.center ? c.cy : (room[1] + room[3]) / 2;
  // The figure is stretched to the room: one figure from edge to edge, centred on the mount.
  const SX = Math.max(pcx - room[0], room[2] - pcx);
  let SY = Math.max(pcy - room[1], room[3] - pcy);
  if (SX > SY * 1.7) SY = SX / 1.7;
  const keep: Plate["keep"] = [];
  if (L.center) keep.push([c.x - 5, c.y - 5, c.x + c.w + 5, c.y + c.h + 5]);
  for (const q of L.hush) keep.push([q[0] - 18, q[1] - 11, q[0] + q[2] + 18, q[1] + q[3] + 11]);
  if (!L.center) keep.push([L.tile[0] - 10, L.tile[1] - 10, L.tile[0] + L.tile[2] + 10, L.tile[1] + L.tile[3] + 10]);
  const area = (room[2] - room[0]) * (room[3] - room[1]);
  const N = Math.round(clamp(area / 30, 9000, 30000));
  const tw = Math.ceil(room[2] - room[0]) + 3;
  const th = Math.ceil(room[3] - room[1]) + 3;
  const p: Plate = {
    room,
    pcx,
    pcy,
    SX,
    SY,
    keep,
    N,
    X: new Float32Array(N),
    Y: new Float32Array(N),
    VX: new Float32Array(N),
    VY: new Float32Array(N),
    C: new Uint8Array(N * 3),
    TX: new Float32Array(tw * 8),
    TY: new Float32Array(th * 8),
    tw,
    th,
    seed: 11,
  };
  const G = DUST;
  for (let n = 0; n < N; n++) {
    place(p, n);
    // The cover is spread over the plate, so a grain's colour says which part of the picture it came from.
    const u = clamp((p.X[n] - room[0]) / (room[2] - room[0]), 0, 0.999);
    const v = clamp((p.Y[n] - room[1]) / (room[3] - room[1]), 0, 0.999);
    const o = (Math.floor(v * G) * G + Math.floor(u * G)) * 4;
    const col = dust ? [dust[o], dust[o + 1], dust[o + 2]] : palette[n % 3];
    p.C[n * 3] = col[0];
    p.C[n * 3 + 1] = col[1];
    p.C[n * 3 + 2] = col[2];
  }
  for (let k = 0; k < PRELAY; k++) stepPlate(p, fg, 1 / 30, 2.2, 0, 5);
  return p;
}

function wave(T: Float32Array, len: number, origin: number, centre: number, inv: number, a: number, b: number, off: number) {
  for (let i = 0; i < len; i++) {
    const q = (origin + i - centre) * inv;
    const o = i * 8 + off;
    T[o] = Math.cos(a * q);
    T[o + 1] = Math.sin(a * q);
    T[o + 2] = Math.cos(b * q);
    T[o + 3] = Math.sin(b * q);
  }
}

/**
 * Steps every grain by `dt`: `G` is the plate's shake, `kick` knocks every grain off its line (0 for none), and
 * `pull` is how hard the grains walk toward the still lines.
 */
export function stepPlate(p: Plate, fg: Figure, dt: number, G: number, kick: number, pull: number) {
  const { room, keep, X, Y, VX, VY, TX, TY, N } = p;
  const [n1, m1, s1] = MODES[fg.mode];
  const [n0, m0, s0] = MODES[fg.from];
  const k = fg.blend;
  const both = k < 0.999;
  const a1 = (n1 + fg.bendN) * HP;
  const b1 = (m1 + fg.bendM) * HP;
  const a0 = (n0 + fg.bendN) * HP;
  const b0 = (m0 + fg.bendM) * HP;
  const sq = Math.sqrt(dt * 60);
  const damp = Math.exp(-dt / 0.09);
  const ix = 1 / p.SX;
  const iy = 1 / p.SY;
  const gain = Math.min(0.5, pull * dt);
  const lazy = gain * 0.22;
  // The figure is a sum of products of one wave along x and one along y, so the waves are worked out once per CSS px
  // of each axis and a grain reads them between two entries.
  const x0 = room[0] - 1;
  const y0 = room[1] - 1;
  wave(TX, p.tw, x0, p.pcx, ix, a1, b1, 0);
  wave(TY, p.th, y0, p.pcy, iy, a1, b1, 0);
  if (both) {
    wave(TX, p.tw, x0, p.pcx, ix, a0, b0, 4);
    wave(TY, p.th, y0, p.pcy, iy, a0, b0, 4);
  }
  for (let n = 0; n < N; n++) {
    let x = X[n];
    let y = Y[n];
    const tx = x - x0;
    const ty = y - y0;
    const i = tx | 0;
    const j = ty | 0;
    const fx = tx - i;
    const fy = ty - j;
    const o = i * 8;
    const q = j * 8;
    let cax = TX[o] + (TX[o + 8] - TX[o]) * fx;
    let sax = TX[o + 1] + (TX[o + 9] - TX[o + 1]) * fx;
    let cbx = TX[o + 2] + (TX[o + 10] - TX[o + 2]) * fx;
    let sbx = TX[o + 3] + (TX[o + 11] - TX[o + 3]) * fx;
    let cay = TY[q] + (TY[q + 8] - TY[q]) * fy;
    let say = TY[q + 1] + (TY[q + 9] - TY[q + 1]) * fy;
    let cby = TY[q + 2] + (TY[q + 10] - TY[q + 2]) * fy;
    let sby = TY[q + 3] + (TY[q + 11] - TY[q + 3]) * fy;
    let fv = cax * cby + s1 * cbx * cay;
    let gx = (-a1 * sax * cby - s1 * b1 * sbx * cay) * ix;
    let gy = (-b1 * cax * sby - s1 * a1 * cbx * say) * iy;
    if (both) {
      cax = TX[o + 4] + (TX[o + 12] - TX[o + 4]) * fx;
      sax = TX[o + 5] + (TX[o + 13] - TX[o + 5]) * fx;
      cbx = TX[o + 6] + (TX[o + 14] - TX[o + 6]) * fx;
      sbx = TX[o + 7] + (TX[o + 15] - TX[o + 7]) * fx;
      cay = TY[q + 4] + (TY[q + 12] - TY[q + 4]) * fy;
      say = TY[q + 5] + (TY[q + 13] - TY[q + 5]) * fy;
      cby = TY[q + 6] + (TY[q + 14] - TY[q + 6]) * fy;
      sby = TY[q + 7] + (TY[q + 15] - TY[q + 7]) * fy;
      fv = k * fv + (1 - k) * (cax * cby + s0 * cbx * cay);
      gx = k * gx + (1 - k) * (-a0 * sax * cby - s0 * b0 * sbx * cay) * ix;
      gy = k * gy + (1 - k) * (-b0 * cax * sby - s0 * a0 * cbx * say) * iy;
    }
    // The walk toward the nearest still line, a part of the way each step and never far in one. One grain in four is
    // slow to follow, which leaves loose sand beside the lines.
    const g2 = gx * gx + gy * gy + 1e-6;
    const pullK = Math.max(-5, Math.min(5, ((n % 4 ? gain : lazy) * fv) / Math.sqrt(g2))) / Math.sqrt(g2);
    x -= pullK * gx;
    y -= pullK * gy;
    const sg = (0.05 + G * Math.abs(fv)) * sq;
    if (kick > 0) {
      const ang = rnd(p) * 6.2832;
      const sp = (30 + 130 * rnd(p)) * kick;
      VX[n] += Math.cos(ang) * sp;
      VY[n] += Math.sin(ang) * sp;
    }
    x += (rnd(p) - 0.5) * 2 * sg + VX[n] * dt;
    y += (rnd(p) - 0.5) * 2 * sg + VY[n] * dt;
    VX[n] *= damp;
    VY[n] *= damp;
    if (x < room[0]) x = 2 * room[0] - x;
    else if (x > room[2]) x = 2 * room[2] - x;
    if (y < room[1]) y = 2 * room[1] - y;
    else if (y > room[3]) y = 2 * room[3] - y;
    X[n] = x;
    Y[n] = y;
    for (let r = 0; r < keep.length; r++) {
      const e = keep[r];
      if (x > e[0] && x < e[2] && y > e[1] && y < e[3]) {
        place(p, n);
        break;
      }
    }
  }
}
