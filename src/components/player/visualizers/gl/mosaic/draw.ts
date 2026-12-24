/*
 * Mosaic's tile, frame by frame: the grout's colour and the tesserae over it. A tessera is lit as glass under one light from the upper
 * left, so one tipped toward it reads a shade lighter, and its band can catch it. A turning tessera shows its own
 * edge, never the grout under it.
 */

// -- Local Imports --
import { SPEED, faceAt } from "./turn";
import { clamp, mix } from "../shared/lines";

// -- Type Imports --
import type { Nicks, Tessera } from "./lay";
import type { Stones } from "./tileGl";
import type { Turn } from "./turn";
import type { Home } from "../shared/coverPlay";

const WHITE = [255, 255, 255];
const BLACK = [0, 0, 0];
/** How far past the tile's edge the highest band sits, in tesserae. */
const REACH = 6;
const CORNERS = [[-1, -1], [1, -1], [1, 1], [-1, 1]];
const GROUT_DARK = [30, 29, 32];
const GROUT_LIGHT = [206, 201, 192];

interface Shape {
  ang: number;
  hw: number;
  hh: number;
  nick: Nicks;
}

/** What every tessera reads while drawing a frame. */
export interface MosaicLook {
  hm: Home;
  N: number;
  turn: Turn;
  bands: Float32Array;
  dark: boolean;
}

/** One tessera as a nicked quad; `turn` squeezes it across its own width as it flips. */
function quad(out: Float32Array, x: number, y: number, t: Shape, turn: number) {
  const cs = Math.cos(t.ang);
  const sn = Math.sin(t.ang);
  const hw = t.hw * turn;
  for (let q = 0; q < 4; q++) {
    const lx = (CORNERS[q][0] + t.nick[q][0]) * hw;
    const ly = (CORNERS[q][1] + t.nick[q][1]) * t.hh;
    out[q * 2] = x + lx * cs - ly * sn;
    out[q * 2 + 1] = y + lx * sn + ly * cs;
  }
  return out;
}

const lit = (col: readonly number[], tilt: number, k: number) => mix(mix(col, tilt > 0 ? WHITE : BLACK, Math.abs(tilt) * 0.5), WHITE, 0.45 * k);

/** The band light on a tessera at x: bass at the tile's centre, the highs a little past its edge. */
function shine(L: MosaicLook, x: number, glint: number): number {
  const bi = clamp(Math.round((Math.abs(x - L.hm.cx) / (L.hm.w * 0.5 + (REACH * L.hm.w) / L.N)) * 23), 0, 23);
  return L.bands[bi] * glint;
}

/** Fills `out` with every tessera on its face, and returns the grout bed's colour. */
export function drawTile(out: Stones, L: MosaicLook, list: readonly Tessera[]): readonly number[] {
  const hm = L.hm;
  const speed = hm.w * SPEED;
  const s: Shape = { ang: 0, hw: 0, hh: 0, nick: [] };
  const corners = new Float32Array(8);
  out.count = 0;
  for (const t of list) {
    const x = hm.x + t.u * hm.w;
    const y = hm.y + t.v * hm.h;
    const [face, turn] = faceAt(L.turn, Math.hypot(x - hm.cx, y - hm.cy), speed);
    s.ang = t.ang;
    s.hw = t.hw * hm.w;
    s.hh = t.hh * hm.h;
    s.nick = t.nick;
    if (turn < 0.97) out.quad(quad(corners, x, y, s, 0.4 + 0.6 * (1 - turn)), mix(mix(t.front, t.back, 0.5), BLACK, 0.16));
    out.quad(quad(corners, x, y, s, turn), lit(face ? t.back : t.front, t.tilt, shine(L, x, t.glint)));
  }
  return L.dark ? GROUT_DARK : GROUT_LIGHT;
}
