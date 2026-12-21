/*
 * Where the desk's strips sit: banks of channel strips either side of the cover with the centre section under it,
 * the master strip at the right end. Banks of four are separate modules with a recessed gutter between. The
 * Player's hero column is narrow, so its strips are the compact kind, as on a sidecar or a broadcast desk.
 */

// -- Local Imports --
import { analogFrame } from "../shared/analog";

// -- Type Imports --
import type { AnalogFrame } from "../shared/analog";
import type { MockStage } from "../shared/mockStage";

/** The masking-tape names, each from the first band its strips carry. */
const RANGES: readonly [number, string][] = [
  [0, "LOWS"],
  [5, "LO MID"],
  [10, "MIDS"],
  [15, "HI MID"],
  [19, "AIR"],
];

export const rangeOf = (bi: number) => RANGES.reduce((a, r) => (bi >= r[0] ? r[1] : a), "LOWS");

/** The width of a gutter between two banks. */
export const GUTTER = 9;

export interface DeskStrip {
  x: number;
  w: number;
  bank: number;
  // The fractional band the strip carries, 0..23.
  bi: number;
}

/** The rows of a strip, top to bottom: number, tape, knobs, LED ladder, fader travel. */
export interface DeskRows {
  num: number;
  tape: number;
  knob: number;
  ladder: number;
  fad0: number;
  fad1: number;
}

export interface DeskLayout {
  F: AnalogFrame;
  cols: DeskStrip[];
  // The centre section's span, or null when the cover is in the corner.
  gap: [number, number] | null;
  gutters: [number, number][];
  master: { x: number; w: number };
  rows: DeskRows;
  // The desk lamp, above the left end of the desk.
  lamp: [number, number];
}

export function layDesk(st: MockStage): DeskLayout {
  const F = analogFrame(st);
  const player = st.layout === "player";
  const target = player ? 40 : 66;
  const masterW = target * (player ? 1.5 : 1.35);
  const runs: [number, number][] = [];
  let gap: [number, number] | null = null;
  const cv = st.geo.cover;
  // A cover narrower than a few strips is a corner tile: the strips run under it, as under the words.
  if (st.geo.place !== "corner" && cv[2] >= target * 2.5) {
    const g0 = Math.max(F.x0, cv[0] - 10);
    const g1 = Math.min(F.x1 - masterW, cv[0] + cv[2] + 10);
    if (g1 > g0) gap = [g0, g1];
  }
  const end = F.x1 - masterW;
  if (gap) {
    if (gap[0] - F.x0 >= target * 0.7) runs.push([F.x0, gap[0]]);
    else gap[0] = F.x0;
    if (end - gap[1] >= target * 0.7) runs.push([gap[1], end]);
    else gap[1] = end;
  } else runs.push([F.x0, end]);

  const cols: DeskStrip[] = [];
  const gutters: [number, number][] = [];
  let first = 0;
  for (const [a, b] of runs) {
    const n = Math.max(1, Math.round((b - a) / target));
    const cuts: number[] = [];
    for (let i = 1; i < n; i++) if ((first + i) % 4 === 0) cuts.push(i);
    const w = (b - a - cuts.length * GUTTER) / n;
    let x = a;
    for (let i = 0; i < n; i++) {
      if (cuts.includes(i)) {
        gutters.push([x, GUTTER]);
        x += GUTTER;
      }
      cols.push({ x, w, bank: 0, bi: 0 });
      x += w;
    }
    first += n;
  }
  cols.forEach((s, i) => {
    s.bank = Math.floor(i / 4);
    s.bi = cols.length > 1 ? (i / (cols.length - 1)) * 23 : 0;
  });

  const H = F.floor;
  return {
    F,
    cols,
    gap,
    gutters,
    master: { x: end, w: masterW },
    rows: { num: H * 0.03, tape: H * 0.075, knob: H * 0.15, ladder: H * 0.39, fad0: H * 0.58, fad1: H * 0.93 },
    lamp: [F.x0 + F.w * 0.22, -H * 0.15],
  };
}

/** The strips of each bank in runs: a bank split by the centre section gives one run each side. */
export function bankRuns(cols: readonly DeskStrip[]): DeskStrip[][] {
  const out: DeskStrip[][] = [];
  let run: DeskStrip[] = [];
  for (const s of cols) {
    const prev = run[run.length - 1];
    if (prev && (prev.bank !== s.bank || Math.abs(s.x - (prev.x + prev.w)) > 1)) {
      out.push(run);
      run = [];
    }
    run.push(s);
  }
  if (run.length) out.push(run);
  return out;
}
