/*
 * Draws Mosaic: the rows laid round the tile, then the tile itself as a grout bed with the tesserae over it. A
 * tessera is lit as glass under one light from the upper left, so one tipped toward it reads a shade lighter, and its
 * band can catch it. A turning tessera shows its own edge, never the grout under it.
 */

// -- Local Imports --
import { ROWS, backOf } from "./lay";
import { SPEED, faceAt } from "./turn";
import { clamp, mix, rgba } from "../shared/lines";

// -- Type Imports --
import type { Nicks, RowTessera, Tessera } from "./lay";
import type { Turn } from "./turn";
import type { Home } from "../shared/coverPlay";
import type { LineCtx } from "../shared/lines";
import type { MockRgb } from "../shared/mockStage";
import type { StageBox } from "../shared/rings";

const WHITE = [255, 255, 255];
const BLACK = [0, 0, 0];
const CORNERS = [[-1, -1], [1, -1], [1, 1], [-1, 1]];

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
  palette: readonly MockRgb[];
  ground: MockRgb;
  dark: boolean;
  // 0.3 to 1 with the level: how strongly the rows round the tile show.
  bright: number;
}

/** One tessera as a nicked quad; `turn` squeezes it across its own width as it flips. */
function quad(c: LineCtx, x: number, y: number, t: Shape, turn: number) {
  const cs = Math.cos(t.ang);
  const sn = Math.sin(t.ang);
  const hw = t.hw * turn;
  c.beginPath();
  for (let q = 0; q < 4; q++) {
    const lx = (CORNERS[q][0] + t.nick[q][0]) * hw;
    const ly = (CORNERS[q][1] + t.nick[q][1]) * t.hh;
    const px = x + lx * cs - ly * sn;
    const py = y + lx * sn + ly * cs;
    if (q) c.lineTo(px, py);
    else c.moveTo(px, py);
  }
  c.closePath();
}

const lit = (col: readonly number[], tilt: number, k: number) => mix(mix(col, tilt > 0 ? WHITE : BLACK, Math.abs(tilt) * 0.5), WHITE, 0.45 * k);

/** The band light on a tessera at x: bass at the tile's centre, the highs out at the last row. */
function shine(L: MosaicLook, x: number, glint: number): number {
  const bi = clamp(Math.round((Math.abs(x - L.hm.cx) / (L.hm.w * 0.5 + (ROWS * L.hm.w) / L.N)) * 23), 0, 23);
  return L.bands[bi] * glint;
}

/** Draws the rows `want` asks for (0..ROWS, fractional), duller outward, inside the stage box. */
export function drawRows(c: LineCtx, L: MosaicLook, rows: RowTessera[][], want: number, box: StageBox) {
  const speed = L.hm.w * SPEED;
  rows.forEach((row, k) => {
    const share = clamp(want - k, 0, 1);
    if (share <= 0) return;
    const dull = (k + 1) / (ROWS + 1);
    for (const t of row) {
      if (t.order > share) continue;
      if (t.y + t.hh > box.floor || t.x < box.x0 || t.x > box.x1 || t.y < 0) continue;
      const [face, turn] = faceAt(L.turn, Math.hypot(t.x - L.hm.cx, t.y - L.hm.cy), speed);
      let col: MockRgb = face ? backOf(t.front, L.palette) : t.front;
      // Outward the rows fade toward the ground by night and toward a pale tint of their own colour by day, so they
      // never go grey.
      if (L.dark) col = mix(col, L.ground, dull * 0.55);
      else {
        const l = (col[0] + col[1] + col[2]) / 3;
        const rich = col.map((v) => clamp(l + (v - l) * 1.7, 0, 255));
        col = mix(rich, mix(L.ground, rich, 0.45), dull * 0.8);
      }
      c.fillStyle = rgba(lit(col, t.tilt, shine(L, t.x, t.glint) * 0.6), L.bright * (1 - dull * 0.55));
      quad(c, t.x, t.y, t, turn);
      c.fill();
    }
  });
}

/** Draws the tile: the grout bed clipped to the tile's rounded rect, then every tessera on its face. */
export function drawTile(c: LineCtx, L: MosaicLook, list: readonly Tessera[]) {
  const hm = L.hm;
  const speed = hm.w * SPEED;
  c.save();
  c.beginPath();
  c.roundRect(hm.x, hm.y, hm.w, hm.h, hm.rad);
  c.clip();
  c.fillStyle = L.dark ? "rgb(30,29,32)" : "rgb(206,201,192)";
  c.fillRect(hm.x, hm.y, hm.w, hm.h);
  const s: Shape = { ang: 0, hw: 0, hh: 0, nick: [] };
  for (const t of list) {
    const x = hm.x + t.u * hm.w;
    const y = hm.y + t.v * hm.h;
    const [face, turn] = faceAt(L.turn, Math.hypot(x - hm.cx, y - hm.cy), speed);
    s.ang = t.ang;
    s.hw = t.hw * hm.w;
    s.hh = t.hh * hm.h;
    s.nick = t.nick;
    if (turn < 0.97) {
      c.fillStyle = rgba(mix(mix(t.front, t.back, 0.5), BLACK, 0.16), 1);
      quad(c, x, y, s, 0.4 + 0.6 * (1 - turn));
      c.fill();
    }
    c.fillStyle = rgba(lit(face ? t.back : t.front, t.tilt, shine(L, x, t.glint)), 1);
    quad(c, x, y, s, turn);
    c.fill();
  }
  c.restore();
}
