/*
 * The motion behind Droste Cover, as one step a frame: whether the recursion is wound into the spiral, how far it
 * has flowed inward, the breath a flat beat gives it, and the warmth of the light on the wall.
 *
 * A wind is a passage, not a state: loud music winds it, with a gap between the two thresholds so it does not
 * flicker, it holds a phrase at most, then the picture rests flat before the next loud stretch may wind it again.
 * A surge winds it whatever the rest. Every reaction enters only while `on` (playing with a gain above 0), so under
 * Calm and while paused the picture settles on a whole level and only the warmth follows the loudness.
 */

// -- Local Imports --
import { ease } from "../shared/lines";

// -- Tunables --
// Loudness that winds the spiral, and the loudness it unwinds below.
export const WIND_ON = 0.8;
export const WIND_OFF = 0.65;
// The longest a wind holds, and the flat rest after it, s.
export const WIND_MAX = 9;
export const WIND_REST = 10;

export interface DrosteState {
  // The flat recursion's offset in levels: the flow's fraction while winding, plus the breath.
  flat: number;
  breath: number;
  // Levels travelled inward along the spiral.
  flow: number;
  vel: number;
  // 0 flat, 1 fully wound.
  wind: number;
  wound: boolean;
  held: number;
  cool: number;
  warm: number;
}

export interface DrosteInput {
  dt: number;
  // Playing with a gain above 0.
  on: boolean;
  beat: number;
  beatWeight: number;
  level: number;
  loudness: number;
  surge: number;
  cut: number;
}

export function createDrosteState(): DrosteState {
  return { flat: 0, breath: 0, flow: 0, vel: 0, wind: 0, wound: false, held: 0, cool: 0, warm: 0.3 };
}

/** Advances the state by one frame. */
export function stepDroste(st: DrosteState, x: DrosteInput): void {
  const { dt, on } = x;
  if (!st.wound && on && (x.surge > 0 || (x.loudness > WIND_ON && st.cool <= 0))) {
    st.wound = true;
    st.held = 0;
  }
  if (st.wound) {
    st.held += dt;
    if (!on || x.cut > 0 || x.loudness < WIND_OFF || st.held > WIND_MAX) {
      st.wound = false;
      st.cool = WIND_REST;
    }
  }
  st.cool -= dt;
  const want = st.wound ? 1 : 0;
  st.wind += (want - st.wind) * ease(dt, st.wound ? 0.45 : 0.9);
  if (Math.abs(st.wind - want) < 0.004) st.wind = want;

  // Wound: the spiral flows inward at the level's pace and each beat pushes it on. Flat: it settles on a whole
  // level, and a beat breathes it a little way in and back.
  if (on && x.beat > 0) {
    st.vel += 1.1 * Math.min(1.3, 0.5 + x.beatWeight + 0.3 * x.beat);
    st.breath = Math.max(st.breath, 0.14 * x.beat);
  }
  st.vel *= Math.exp(-dt / 0.35);
  if (st.wind > 0) st.flow += dt * ((on ? 0.12 + 0.35 * x.level : 0) + st.vel);
  if (st.wind < 1) {
    const home = Math.ceil(st.flow - 0.02);
    st.flow += (home - st.flow) * ease(dt, 0.6) * (1 - st.wind);
  }
  // Whole levels look the same, so dropping a thousand of them keeps the float small without a visible jump.
  if (st.flow > 1000) st.flow -= 1000;
  st.breath *= Math.exp(-dt / 0.28);
  st.flat = (st.wind > 0 ? st.flow % 1 : 0) + st.breath;
  st.warm += (x.loudness - st.warm) * ease(dt, 0.8);
}
