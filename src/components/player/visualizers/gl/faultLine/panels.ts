/*
 * Fault Line's wall plan, pure: the courses of precast panels, which of them are pinned, and the faults that step
 * down the wall from joint to joint. A panel under the words, the cover or the controls is pinned and never moves; a
 * fault that would push into a pinned panel stops at that course.
 */

// -- Local Imports --
import { clamp, grow, meets } from "../shared/concrete";

// -- Type Imports --
import type { Guards } from "../shared/concrete";
import type { VisRect } from "../../../../../visRuntime/protocol";

// The wall runs this far past each side of the stage, so a panel pushed out by a fault never shows its end.
export const PAD = 110;

export interface Crack {
  pts: [number, number][];
  age: number;
}

export interface Panel {
  q: VisRect;
  row: number;
  pinned: boolean;
  // A panel or two is gone: a hole with the mesh showing.
  gone: boolean;
  // The band that sets how far it stands proud.
  band: number;
  // How far it stands proud now, in px.
  z: number;
  // The cracks it carries, in its own coordinates.
  cracks: Crack[];
  // [fault, side]: each fault that pushes it, and which way.
  terms: [number, -1 | 1][];
  // An upper course that drops on a surge.
  drop: boolean;
  // How it is cast: board direction, tone offset, tie spacing.
  dir: "h" | "v";
  tone: number;
  ties: number;
}

export interface WallPlan {
  panels: Panel[];
  // The number of faults.
  faults: number;
  // The joint each fault opens in each course: x, y, height, fault.
  edges: [number, number, number, number][];
  // Plain plaques cast in behind each block of words.
  plaques: VisRect[];
  // The top of the base course, which never moves.
  floor: number;
}

/**
 * One plaque behind each block of words. Blocks whose plaques would overlap share one, so no plaque edge runs
 * across the words of its neighbour.
 */
export function plaquesOf(text: VisRect[]): VisRect[] {
  const out = text.map((q): VisRect => [q[0] - 16, q[1] - 9, q[2] + 32, q[3] + 18]);
  // A merged plaque is larger and may meet one already passed, so merging starts over until none meet.
  for (let merged = true; merged; ) {
    merged = false;
    for (let i = 0; i < out.length && !merged; i++) {
      for (let j = i + 1; j < out.length && !merged; j++) {
        if (!meets(out[i], out[j])) continue;
        const [a, b] = [out[i], out[j]];
        const x0 = Math.min(a[0], b[0]);
        const y0 = Math.min(a[1], b[1]);
        out[i] = [x0, y0, Math.max(a[0] + a[2], b[0] + b[2]) - x0, Math.max(a[1] + a[3], b[1] + b[3]) - y0];
        out.splice(j, 1);
        merged = true;
      }
    }
  }
  return out;
}

export function planWall(G: Guards, W: number, H: number, amb: boolean, r: () => number): WallPlan {
  const ch = amb ? 66 : 56;
  const floor = Math.min(H, G.floor) - 10;
  const plaques = plaquesOf(G.text);
  const pins = plaques.concat([grow(G.art, 8)], G.ctrl).map((q) => grow(q, 4));
  const panels: Panel[] = [];
  const rows: Panel[][] = [];
  let baseTop = floor;
  for (let y = -8, row = 0; y < floor - ch * 0.4; y += ch, row++) {
    const h = Math.min(ch, floor - y);
    const line: Panel[] = [];
    baseTop = y + h;
    for (let x = -PAD + (row % 2) * -40 - r() * 30; x < W + PAD; ) {
      const w = Math.min(90 + r() * 90, W + PAD - x);
      const q: VisRect = [x + 1.5, y + 1.5, w - 3, h - 3];
      const pinned = pins.some((p) => meets(q, p));
      const gone = !pinned && r() < 0.022 && q[0] > 20 && q[0] + q[2] < W - 20 && !(G.queue && meets(q, G.queue));
      const p: Panel = { q, row, pinned, gone, band: clamp(Math.floor(((x + w / 2) / W) * 24), 0, 23), z: 0, cracks: [], terms: [], drop: false, dir: "h", tone: 0, ties: 0 };
      if (!gone) {
        p.dir = r() < 0.7 ? "v" : "h";
        p.tone = (r() - 0.5) * 20;
        p.ties = r() < 0.6 ? Math.max(30, (h - 3) * 0.9) : 0;
      }
      panels.push(p);
      line.push(p);
      x += w;
    }
    rows.push(line);
  }
  // In every course a fault pushes the side away from the pinned panels, or away from the middle of the stage
  // where nothing is pinned.
  const nf = amb ? 4 : 3;
  const edges: WallPlan["edges"] = [];
  for (let k = 0; k < nf; k++) {
    let x = W * ((k + 0.5) / nf) + (r() - 0.5) * 50;
    const base0 = x;
    for (const line of rows) {
      x = clamp(x + (r() - 0.5) * 60, base0 - 80, base0 + 80);
      let b = 1;
      for (let i = 1; i < line.length; i++) if (Math.abs(line[i].q[0] - x) < Math.abs(line[b].q[0] - x)) b = i;
      const pin = line.map((p, i) => (p.pinned ? i : -1)).filter((i) => i >= 0);
      if (pin.length && b > pin[0] && b <= pin[pin.length - 1]) continue;
      const first = pin.length ? line[pin[0]] : null;
      const last = pin.length ? line[pin[pin.length - 1]] : null;
      const anchor = first && last ? (first.q[0] + last.q[0] + last.q[2]) / 2 : W / 2;
      const left = line[b].q[0] < anchor;
      if (pin.length && (left ? b > pin[0] : b <= pin[pin.length - 1])) continue;
      for (let i = 0; i < line.length; i++) if (left ? i < b : i >= b) line[i].terms.push([k, left ? -1 : 1]);
      edges.push([line[b].q[0], line[b].q[1], line[b].q[3], k]);
    }
  }
  rows.forEach((line, ri) => {
    if (ri < rows.length / 2 && !line.some((p) => p.pinned)) for (const p of line) p.drop = true;
  });
  return { panels, faults: nf, edges, plaques, floor: baseTop };
}
