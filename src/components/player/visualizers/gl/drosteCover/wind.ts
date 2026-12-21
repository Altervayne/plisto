/*
 * The motion behind Droste Cover, as one step a frame: how far the recursion has flowed inward, whether it is wound
 * into the spiral, and the warmth of the light on the wall.
 *
 * While the music plays the picture never stops going deeper: the inner copy grows to fill the tile and the next
 * copy hangs in it, one whole level at a time and the same picture every level, so nothing resets. Loudness sets the
 * pace and each beat lurches it a little further in. A wind is a passage on top of that: loud music twists the flow
 * into Escher's Print Gallery spiral, holds a phrase at most, then the picture rests flat before the next loud
 * stretch may wind it again; a surge winds it whatever the rest. Every reaction enters only while `on` (playing with
 * a gain above 0), so under Calm and while paused the picture settles on a whole level and only the warmth follows
 * the loudness.
 */

// -- Local Imports --
import { clamp, ease } from "../shared/lines";

// -- Tunables --
// Loudness that winds the spiral, and the loudness it unwinds below.
export const WIND_ON = 0.8;
export const WIND_OFF = 0.65;
// The longest a wind holds, and the flat rest after it, s.
export const WIND_MAX = 9;
export const WIND_REST = 10;
// Levels a second the flow travels at the quietest, and added at full loudness.
export const PACE_BASE = 0.12;
export const PACE_LOUD = 0.22;

export interface DrosteState {
  // The flat recursion's offset in levels: the fraction of the flow.
  flat: number;
  // Levels travelled inward.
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
  return { flat: 0, flow: 0, vel: 0, wind: 0, wound: false, held: 0, cool: 0, warm: 0.3 };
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

  // The flow never stops while the music plays and each beat lurches it on; off, it settles on a whole level.
  if (on && x.beat > 0) st.vel += 0.6 * Math.min(1.3, 0.5 + x.beatWeight + 0.3 * x.beat);
  st.vel *= Math.exp(-dt / 0.35);
  if (on) st.flow += dt * (PACE_BASE + PACE_LOUD * clamp((x.loudness - 0.2) / 0.6, 0, 1) + st.vel);
  else {
    const home = Math.ceil(st.flow - 0.02);
    st.flow += (home - st.flow) * ease(dt, 0.6);
  }
  // Whole levels look the same, so dropping a thousand of them keeps the float small without a visible jump.
  if (st.flow > 1000) st.flow -= 1000;
  st.flat = st.flow % 1;
  st.warm += (x.loudness - st.warm) * ease(dt, 0.8);
}
