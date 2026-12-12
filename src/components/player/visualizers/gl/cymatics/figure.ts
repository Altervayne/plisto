/*
 * Which figure the Cymatics plate shows and how hard it is driven. The figure belongs to the band that leads the song,
 * held until another band has led for a while, since the sand needs time to walk; bass and mids bend it a little, and
 * loudness sets the shake. A beat knocks the sand loose, and the loose share dims the grains by as much as the knock
 * spreads them, so a beat moves sand and adds no light.
 */

// -- Local Imports --
import { clamp, ease } from "../shared/lines";

// -- Type Imports --
import type { VisualSignal } from "../../../../../state/player/visualSignal";

export type FigureSignal = Pick<VisualSignal, "bands" | "beat" | "drive" | "loudness" | "mid" | "swell">;

// Half-waves across the plate, and whether the two halves of the figure add or cancel.
export const MODES: readonly (readonly [number, number, number])[] = [
  [2, 4, 1], [2, 6, -1], [4, 6, 1], [2, 8, 1], [4, 8, -1], [6, 8, 1],
  [4, 10, 1], [6, 10, -1], [8, 10, 1], [6, 12, 1], [8, 12, -1], [10, 12, 1],
];

// How long the sand takes to walk back when loud, against the pull at full loudness.
const LOOSE_BACK = 0.28;

export interface Figure {
  // The figure shown, the one it is leaving, and how far the sand has crossed between them.
  mode: number;
  from: number;
  blend: number;
  // The band group asking to lead, and for how long; the time since the last change.
  cand: number;
  candFor: number;
  since: number;
  lead: Float32Array;
  bendN: number;
  bendM: number;
  shake: number;
  // The last knock's strength and age, and the share of the sand it has left loose.
  knockK: number;
  knockAge: number;
  loose: number;
}

export const createFigure = (): Figure => ({
  mode: 2,
  from: 2,
  blend: 1,
  cand: 2,
  candFor: 0,
  since: 9,
  lead: new Float32Array(24),
  bendN: 0,
  bendM: 0,
  shake: 3,
  knockK: 0,
  knockAge: 9,
  loose: 0,
});

export interface Drive {
  // The knock a beat gives every grain, 0 without one.
  knock: number;
  // How hard the grains walk toward the still lines.
  pull: number;
}

/** Steps the figure, the bend and the shake by `dt`, and returns what drives the sand this frame. */
export function stepFigure(fg: Figure, s: FigureSignal, dt: number, playing: boolean): Drive {
  const live = playing && s.drive > 0;
  let top = 0;
  let best = -1;
  for (let b = 0; b < 24; b++) {
    fg.lead[b] += (s.bands[b] * (0.55 + (1.0 * b) / 23) - fg.lead[b]) * ease(dt, 0.35);
    if (fg.lead[b] > best) {
      best = fg.lead[b];
      top = b;
    }
  }
  const want = Math.floor(top / 2);
  fg.since += dt;
  if (want !== fg.cand) {
    fg.cand = want;
    fg.candFor = 0;
  } else fg.candFor += dt;
  if (playing && fg.cand !== fg.mode && fg.candFor > 0.4 && fg.since > 1.8 && fg.blend >= 1) {
    fg.from = fg.mode;
    fg.mode = fg.cand;
    fg.blend = 0;
    fg.since = 0;
  }
  if (fg.blend < 1) fg.blend = Math.min(1, fg.blend + dt / 0.7);
  fg.bendN += ((s.swell - 0.4) * 0.5 - fg.bendN) * ease(dt, 0.5);
  fg.bendM += ((s.mid - 0.4) * 0.4 - fg.bendM) * ease(dt, 0.5);
  fg.shake += ((playing ? 0.8 + 2.4 * s.loudness : 0.1) - fg.shake) * ease(dt, 0.5);
  const knock = live && s.beat > 0 ? clamp(0.45 + 0.5 * s.beat, 0.4, 1.1) : 0;
  const pull = playing ? 2 + 7 * s.loudness : 0;

  // The loose share follows how far the last knock has spread the sand: held for 0.15 s, gone when the sand has
  // walked back.
  if (knock > 0) {
    fg.knockK = knock;
    fg.knockAge = 0;
  } else if (playing) fg.knockAge += dt;
  const back = (LOOSE_BACK * 8.1) / Math.max(2, pull);
  if (playing) {
    const held = fg.knockK * (1 - 0.52 * Math.exp(-fg.knockAge / 0.02)) * clamp((0.15 + back - fg.knockAge) / back, 0, 1);
    fg.loose = Math.max(held, fg.loose - (dt * fg.knockK) / back);
  }
  return { knock, pull };
}
