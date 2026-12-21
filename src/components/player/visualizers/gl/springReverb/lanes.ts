/*
 * Spring's layout: the pan, the lanes the springs take and the label's spot. The springs are strung only through
 * the clear bands of the pan, never behind the cover or the words. On a narrow stage the tank stands on end and the
 * springs hang in the columns beside the cover, when that carries more steel (length times diameter) than the bands
 * across.
 */

// -- Local Imports --
import { analogFrame, spots } from "../shared/analog";
import { clamp } from "../shared/lines";
import { quietRects } from "../shared/rings";

// -- Type Imports --
import type { MockStage } from "../shared/mockStage";
import type { VisRect } from "../../../../../visRuntime/protocol";

export interface SpringLane {
  // The lane's centre across the springs' run: y across the stage, or x when the tank stands on end.
  y: number;
  // The tube's diameter.
  D: number;
}

export interface SpringLayout {
  // The pan's rect: x, y, w, h.
  pan: VisRect;
  lanes: SpringLane[];
  // True when the tank stands on end and the springs run down the stage.
  up: boolean;
  // Where every spring starts along its run, and its length.
  a0: number;
  len: number;
  // The label's rect, or null when no spot is large enough.
  label: VisRect | null;
}

// How far the springs start in from either end of the pan, leaving room for the transducers.
const END_ROOM = 84;
// The pan's pressed lip, which the label stays inside.
const LIP = 16;
// The label's width over its height.
export const LABEL_ASPECT = 2.3;

/** The height a label is printed at in its spot. */
export const labelHeight = (sp: VisRect) => Math.min(sp[3] - 12, 96, (sp[2] - 12) / LABEL_ASPECT);

/** The clear bands of [y0, y1] where a line from xa to xb meets none of the rects, each grown by `margin`. */
export function clearBands(y0: number, y1: number, xa: number, xb: number, rects: readonly VisRect[], margin: number): [number, number][] {
  const out: [number, number][] = [];
  let open: number | null = null;
  for (let y = y0; y <= y1; y += 2) {
    const hit = rects.some((r) => y > r[1] - margin && y < r[1] + r[3] + margin && xb > r[0] && xa < r[0] + r[2]);
    if (!hit && open == null) open = y;
    if ((hit || y + 2 > y1) && open != null) {
      out.push([open, y]);
      open = null;
    }
  }
  return out;
}

/** One to three springs per band, the widest three bands first, at most four in all. */
function laneSet(spans: [number, number][], corner: boolean, dMax: number): SpringLane[] {
  const out: SpringLane[] = [];
  const widest = spans.slice().sort((a, b) => b[1] - b[0] - (a[1] - a[0]));
  for (const [a, b] of widest.slice(0, 3)) {
    const H = b - a;
    const n = corner ? (H > 300 ? 3 : H > 150 ? 2 : 1) : H > 200 ? 2 : 1;
    for (let k = 0; k < n; k++) out.push({ y: a + (H * (k + 0.5)) / n, D: clamp((H / n) * 0.3, 12, dMax) });
  }
  return out.sort((a, b) => a.y - b.y).slice(0, 4);
}

const steel = (lanes: readonly SpringLane[]) => lanes.reduce((s, ln) => s + ln.D, 0);

export function laySpring(st: MockStage): SpringLayout {
  const F = analogFrame(st);
  const corner = st.geo.place === "corner";
  const px = F.x0 + 10;
  const pw = F.w - 20;
  const py = 14;
  const ph = F.floor - 30;
  const sx0 = px + END_ROOM;
  const L = pw - END_ROOM * 2;
  const rects = corner ? quietRects(st.geo) : [st.geo.cover, ...quietRects(st.geo)];
  const free = clearBands(py + 30, py + ph - 30, sx0 - 50, sx0 + L + 50, rects, 10).filter((b) => b[1] - b[0] >= 34);
  let lanes = laneSet(free, corner, 30);
  let up = false;
  const vy0 = py + END_ROOM;
  const vy1 = py + ph - END_ROOM;
  if (!corner && vy1 - vy0 > 200) {
    const turned = rects.map((q): VisRect => [q[1], q[0], q[3], q[2]]);
    const cols = clearBands(px + 30, px + pw - 30, vy0 - 50, vy1 + 50, turned, 10).filter((b) => b[1] - b[0] >= 60);
    const upright = laneSet(cols, corner, 20);
    if (steel(upright) * (vy1 - vy0) > steel(lanes) * L * 1.1) {
      lanes = upright;
      up = true;
    }
  }
  // The label takes the spot left between the springs, inside the pan's lip, where it can be printed largest.
  const extra = lanes.map((ln): VisRect => (up ? [ln.y - ln.D - 16, 0, ln.D * 2 + 32, st.h] : [F.x0, ln.y - ln.D - 16, F.w, ln.D * 2 + 32]));
  extra.push(
    [0, 0, st.w, py + LIP],
    [0, py + ph - LIP, st.w, st.h],
    [0, 0, px + LIP, st.h],
    [px + pw - LIP, 0, st.w, st.h],
  );
  let label: VisRect | null = null;
  for (const r of spots(st, 4, { extra, pad: 12 })) {
    if (r[2] >= 100 && r[3] >= 40 && (!label || labelHeight(r) > labelHeight(label))) label = r;
  }
  return {
    pan: [px, py, pw, ph],
    lanes,
    up,
    a0: up ? vy0 : sx0,
    len: up ? vy1 - vy0 : L,
    label,
  };
}
