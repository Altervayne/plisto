/*
 * The wall of Cutouts: the pinned paper on one persistent layer, a coverage grid that steers each new sheet to bare
 * wall, and the cutting of a sheet. A sheet lands and stays; past a crowd, every few sheets let the paper under them
 * fade a step toward the wall, so a long song ends as fresh sheets over a bleached bed.
 */

// -- Local Imports --
import { box, clamp, css, gap, rng, seedOf, shade, surface } from "../shared/paint";
import { outlineOf } from "./shapes";
import { drawPin, drawSheet } from "./sheet";

// -- Type Imports --
import type { Frame } from "../kit";
import type { MockStage } from "../shared/mockStage";
import type { Ctx2D, PaintRect, Rgb, Scratch } from "../shared/paint";
import type { CutKind } from "./shapes";
import type { Sheet } from "./sheet";

// The side of a coverage cell, in CSS px.
const WALL_CELL = 80;
// Sheets up before the paper under new ones starts to fade, and the share of new sheets that fade it.
export const WALL_CROWD = 120;
const WALL_EVERY = 6;
const WALL_FADE = 0.025;
// The sheets whose free edge lifts on a swell.
const WALL_LAST = 6;
const WALL_SEED = 17;

export interface Wall {
  layer: OffscreenCanvas | null;
  // The newest pinned sheets, oldest first.
  last: Sheet[];
  landed: number;
  dark: boolean;
  dpr: number;
  // Starts a new part-made picture: a fresh layer, reseeded, a first handful of sheets ringed round the cover.
  restart: (st: MockStage, f: Pick<Frame, "trackSeq">, rects: readonly PaintRect[]) => void;
  // Cuts a sheet of weight `w` (0..1): `lean` picks the kind of shape, `reach` how far from the cover it is pinned.
  cut: (rects: readonly PaintRect[], w: number, lean: number, reach: number) => Sheet | null;
  // Pins a sheet to the wall for good.
  land: (s: Sheet) => void;
}

export function createWall(scratch: Scratch): Wall {
  let wx: Ctx2D | null = null;
  let r = rng(WALL_SEED);
  let tubes: Rgb[] = [];
  let ground: Rgb = [0, 0, 0];
  let cov = new Uint16Array(1);
  let cw = 1;
  let ch = 1;
  let W = 1;
  let H = 1;
  let cx = 0;
  let cy = 0;
  let corner = false;
  let count = 0;

  const cell = (x: number, y: number) => clamp((y / WALL_CELL) | 0, 0, ch - 1) * cw + clamp((x / WALL_CELL) | 0, 0, cw - 1);

  /** A spot for a sheet of this size: clear of the words and the controls, near the cover when quiet. */
  function spot(rects: readonly PaintRect[], size: number, reach: number): [number, number] | null {
    const near = corner ? 0 : 0.16;
    let best: [number, number] | null = null;
    let bs = -1e9;
    for (let i = 0; i < 14; i++) {
      const x = W * (0.03 + 0.94 * r());
      const y = H * (0.04 + 0.92 * r());
      if (
        gap(rects, x, y, ["text", "control"]) < size * 1.2 + 2 ||
        gap(rects, x, y, ["queue"]) < size * 0.5 ||
        (corner && gap(rects, x, y, ["tile"]) < size * 0.9)
      ) {
        continue;
      }
      const d = Math.hypot((x - cx) / W, (y - cy) / H);
      const crowd = P.last.reduce((m, o) => Math.min(m, Math.hypot(o.x - x, o.y - y)), 1e9);
      // Bare wall is worth more than a place that already holds a few sheets.
      const score = -Math.abs(d - (near + reach * 0.5)) * 3 + Math.min(crowd, 260) / 260 + r() * 0.4 - Math.min(cov[cell(x, y)], 5) * 0.22;
      if (score > bs) {
        bs = score;
        best = [x, y];
      }
    }
    return best;
  }

  const P: Wall = {
    layer: null,
    last: [],
    landed: 0,
    dark: false,
    dpr: 1,
    restart(st, f, rects) {
      W = st.w;
      H = st.h;
      const [cv, c] = surface(scratch, W, H, st.dpr, P.layer);
      P.layer = cv;
      wx = c;
      P.dpr = st.dpr;
      ground = st.ground;
      cw = Math.ceil(W / WALL_CELL);
      ch = Math.ceil(H / WALL_CELL);
      cov = new Uint16Array(cw * ch);
      P.dark = !st.light;
      tubes = box(st.palette);
      r = rng(seedOf(f.trackSeq, WALL_SEED));
      const cr = st.geo.cover;
      cx = cr[0] + cr[2] / 2;
      cy = cr[1] + cr[3] / 2;
      corner = st.geo.place === "corner";
      P.last = [];
      P.landed = 0;
      count = 0;
      // A resting wall: a first handful already pinned.
      for (let i = 0; i < 11; i++) {
        const s = P.cut(rects, 0.5 + 0.5 * r(), r(), 0.15 + 0.5 * r());
        if (s) P.land(s);
      }
    },
    cut(rects, w, lean, reach) {
      const kinds: CutKind[] = lean < 0.33 ? ["leaf", "slab", "pebble"] : lean < 0.66 ? ["frond", "frond", "leaf"] : ["star", "sliver", "frond"];
      const kind = kinds[(r() * 3) | 0];
      let size = Math.min(W, H) * (kind === "sliver" ? 0.09 : kind === "star" ? 0.05 + 0.07 * w : 0.07 + 0.11 * w) * (0.8 + 0.4 * r());
      // Where the words leave little room a smaller sheet is cut to fit.
      let at = spot(rects, size, reach);
      if (!at) {
        size *= 0.55;
        at = spot(rects, size, reach);
      }
      if (!at) return null;
      let col = tubes[(count * 3 + ((r() * 2) | 0)) % tubes.length];
      // Now and then a sheet of plain paper, or a deep one, so the colours have something to sit against.
      if (count % 7 === 5) col = P.dark ? [236, 230, 214] : [28, 30, 44];
      else if (count % 7 === 2) col = shade(col, P.dark ? 0.3 : -0.35);
      count++;
      return {
        kind,
        x: at[0],
        y: at[1],
        size,
        rot: (r() - 0.5) * 2.6,
        spin: (r() - 0.5) * 0.5,
        brush: r() * 3,
        col,
        seed: 1 + ((r() * 9999) | 0),
        pts: outlineOf(kind, 1 + ((r() * 9999) | 0)),
        fall: 1,
      };
    },
    land(s) {
      const c = wx;
      if (!c) return;
      if (++P.landed > WALL_CROWD && P.landed % WALL_EVERY === 0) {
        c.save();
        c.globalCompositeOperation = "source-atop";
        c.fillStyle = css(ground, WALL_FADE);
        c.fillRect(0, 0, W, H);
        c.restore();
      }
      drawSheet(c, s, 0, P.dark, P.dpr);
      drawPin(c, s, P.dark);
      cov[cell(s.x, s.y)]++;
      P.last.push(s);
      if (P.last.length > WALL_LAST) P.last.shift();
    },
  };

  return P;
}
