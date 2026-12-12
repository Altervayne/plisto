/*
 * How Topographic moves with the song. Each summit rises with its band and drifts a little on the sheet; loudness
 * sets the height of the whole land; a beat becomes an envelope that slides every contour downhill and lets it settle.
 * None of it is light: brightness is the level's alone.
 */

// -- Local Imports --
import { BANDS } from "./land";
import { ease } from "../shared/lines";
import { beatFollow, followBeat } from "../shared/rings";

// -- Type Imports --
import type { BeatFollow, StageBox } from "../shared/rings";
import type { VisualSignal } from "../../../../../state/player/visualSignal";

export type TopoSignal = Pick<VisualSignal, "bands" | "beat" | "beatWeight" | "loudness">;

export interface Peak {
  // Where the summit sits on the sheet, as shares of the box width and the stage height.
  u: number;
  v: number;
  ph: number;
  // Eased height, then place and breadth in CSS pixels.
  a: number;
  x: number;
  y: number;
  s: number;
}

export interface TopoMotion {
  bt: BeatFollow;
  env: number;
  land: number;
  seeded: boolean;
}

export const createTopoMotion = (): TopoMotion => ({ bt: beatFollow(), env: 0, land: 0.5, seeded: false });

/** The height of the whole land that loudness asks for. */
export const landFor = (loudness: number) => 0.5 + 0.7 * loudness;

const peakFor = (s: TopoSignal, i: number) => Math.pow(s.bands[i], 1.2) * (1.25 - (0.4 * i) / (BANDS - 1));

/**
 * Steps the motion by `dt` and places every summit for time `t`. The first step lands on the signal, so a still shows
 * the song as it stands.
 */
export function stepTopo(m: TopoMotion, peaks: Peak[], s: TopoSignal, dt: number, t: number, box: StageBox, unit: number) {
  m.env = followBeat(m.bt, s, dt);
  if (!m.seeded) {
    m.seeded = true;
    m.land = landFor(s.loudness);
    peaks.forEach((p, i) => (p.a = peakFor(s, i)));
  }
  m.land += (landFor(s.loudness) - m.land) * ease(dt, 0.9);
  peaks.forEach((p, i) => {
    const k = i / (BANDS - 1);
    p.a += (peakFor(s, i) - p.a) * ease(dt, 0.09);
    p.x = box.x0 + (0.05 + 0.9 * p.u) * box.w + Math.cos(t * 0.11 + p.ph) * unit * 0.018;
    p.y = (0.05 + 0.86 * p.v) * box.h + Math.sin(t * 0.09 + p.ph) * unit * 0.018;
    p.s = unit * (0.2 - 0.115 * k);
  });
}
