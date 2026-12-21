/*
 * Where the player piano's parts sit, bottom up: the keyboard above the seek bar's feather, the key slip, the music
 * roll, the brass tracker bar, the paper climbing to the take-up spool at the top. The spool box is centred on the
 * cover; the 24 playing keys are the ones under the paper whose spot no working part covers; the roll's cardboard
 * box stands on the slip where it clears everything. Found once per stage geometry.
 *
 * A small tile with its words right beside it, as in the stage's corner, is laid out as the corner place: the
 * box frames on a centred anchor and the tile joins its words as one stop.
 */

// -- Local Imports --
import { analogFrame, blocked, inside, wideFrame } from "../shared/analog";
import { clamp } from "../shared/lines";

// -- Type Imports --
import type { AnalogFrame } from "../shared/analog";
import type { MockStage } from "../shared/mockStage";
import type { VisRect } from "../../../../../visRuntime/protocol";

/** The note columns punched in the paper; the sustain slot is one more. */
export const COLS = 24;

// Which white keys have a black key after them, from C.
const BLACK = [1, 1, 0, 1, 1, 1, 0];

export interface RollKey {
  x: number;
  w: number;
  black: boolean;
}

export interface RollBox {
  x: number;
  w: number;
  h: number;
}

export interface RollLayout {
  F: AnalogFrame;
  // The device scale.
  s: number;
  // The paper's left edge and width.
  px: number;
  pw: number;
  keyH: number;
  keyY: number;
  slipY: number;
  rollY: number;
  barY: number;
  spoolY: number;
  topY: number;
  // The spool box opening.
  bx: number;
  bw: number;
  // One paper row's height, and a hole's radius.
  row: number;
  hr: number;
  // Each column's x on the paper.
  colX: Float32Array;
  keys: RollKey[];
  // The key each column plays, or -1 when no free key is left for it.
  map: Int32Array;
  box: RollBox | null;
}

/** True when a centered cover has its words right beside it, as a small tile in the stage's corner does. */
function tileBesideWords(g: MockStage["geo"]): boolean {
  const t = g.tile;
  return g.place !== "corner" && g.hush.some((r) => r[0] > t[0] && r[0] - (t[0] + t[2]) < 48 && r[1] < t[1] + t[3] && r[1] + r[3] > t[1]);
}

/** The stage as the roll frames on it: a corner-sized tile beside its words reads as the corner place. */
export function rollStage(st: MockStage): MockStage {
  if (!tileBesideWords(st.geo)) return st;
  const F = analogFrame(st);
  const a = Math.min(F.w * 0.45, F.floor * 0.61);
  const cover: VisRect = [F.cx - a / 2, (F.floor - a) / 2, a, a];
  return { ...st, geo: { ...st.geo, place: "corner", cover } };
}

const hits = (r: VisRect, walls: readonly VisRect[]) =>
  walls.some((q) => r[0] < q[0] + q[2] && r[0] + r[2] > q[0] && r[1] < q[1] + q[3] && r[1] + r[3] > q[1]);

/** The 24 playing keys: the keys under the paper, in order, skipping any whose spot a working part covers. */
function keyMap(st: MockStage, keys: readonly RollKey[], keyY: number, keyH: number, cx: number): Int32Array {
  const block = blocked(st, 4);
  const free: number[] = [];
  keys.forEach((q, i) => {
    const x = q.x + q.w / 2;
    if (!inside(x, keyY + 10, block) && !inside(x, keyY + keyH - 10, block)) free.push(i);
  });
  // Centre the 24 on the paper's middle key among the free ones.
  let mid = 0;
  let bestD = Infinity;
  free.forEach((i, j) => {
    const d = Math.abs(keys[i].x - cx);
    if (d < bestD) {
      bestD = d;
      mid = j;
    }
  });
  const a = clamp(mid - COLS / 2, 0, Math.max(0, free.length - COLS));
  const map = new Int32Array(COLS).fill(-1);
  free.slice(a, a + COLS).forEach((k, i) => (map[i] = k));
  return map;
}

/** The largest box that stands on the slip clear of the working parts, searched from the right; null when none fits. */
function boxSpot(st: MockStage, F: AnalogFrame, s: number, slipY: number, bx: number, bw: number): RollBox | null {
  const walls = blocked(st, 10).concat([[bx - 14, 0, bw + 28, slipY]]);
  for (let h = 300 * s; h >= 150 * s; h -= 20 * s) {
    const w = h * 0.3;
    for (let x = F.x1 - 40 * s - w; x > F.x0 + 30 * s; x -= 8) {
      if (!hits([x - w * 0.9, slipY - h, w * 1.9, h], walls)) return { x, w, h };
    }
  }
  return null;
}

export function layRoll(stage: MockStage): RollLayout {
  const st = rollStage(stage);
  // The paper and its scale frame on the hero column; the case, keys and box run across the whole stage behind the queue.
  const H = analogFrame(st);
  const F = wideFrame(st);
  const A = st.geo.cover;
  const s = clamp(Math.min(H.w, H.floor) / 700, 0.6, 1.3);
  const pw = Math.min(H.w - 60 * s, Math.max(A[2] * 1.7, 400 * s));
  const px = clamp(A[0] + A[2] / 2 - pw / 2, F.x0 + 30 * s, F.x1 - 30 * s - pw);
  const keyH = 62 * s;
  const keyY = F.floor - 30 - keyH;
  const slipY = keyY - 16 * s;
  const rollY = slipY - 30 * s;
  const barY = rollY - 9 * s;
  const spoolY = 6;
  const topY = spoolY + 30 * s;
  const row = 5 * s;
  const bx = px - 34 * s;
  const bw = pw + 68 * s;

  const colX = new Float32Array(COLS);
  for (let k = 0; k < COLS; k++) colX[k] = px + pw * 0.15 + ((k + 0.5) * (pw * 0.7)) / COLS;
  const hr = Math.max(1.6, Math.min(row * 0.72, ((pw * 0.7) / COLS) * 0.24));

  const wk = 22 * s;
  const nW = Math.ceil(F.w / wk) + 2;
  const k0 = F.x0 - (F.w - Math.floor(F.w / wk) * wk) / 2;
  const keys: RollKey[] = [];
  for (let i = 0; i < nW; i++) {
    keys.push({ x: k0 + i * wk, w: wk, black: false });
    if (BLACK[i % 7]) keys.push({ x: k0 + (i + 1) * wk - wk * 0.3, w: wk * 0.6, black: true });
  }

  return {
    F,
    s,
    px,
    pw,
    keyH,
    keyY,
    slipY,
    rollY,
    barY,
    spoolY,
    topY,
    bx,
    bw,
    row,
    hr,
    colX,
    keys,
    map: keyMap(st, keys, keyY, keyH, px + pw / 2),
    box: boxSpot(st, F, s, slipY, bx, bw),
  };
}
