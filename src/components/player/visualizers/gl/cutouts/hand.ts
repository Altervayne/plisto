/*
 * The hand that cuts: on a beat it cuts one sheet and lets it fall onto the wall, the weight of the beat setting its
 * size. Under Calm it cuts at an even pace and the kind of shape walks on its own clock, so the bands are never read.
 */

// -- Local Imports --
import { clamp, ease, noise } from "../shared/paint";

// -- Type Imports --
import type { VisualSignal } from "../../../../../state/player/visualSignal";
import type { PaintRect } from "../shared/paint";
import type { Sheet } from "./sheet";
import type { Wall } from "./wall";

// Seconds a sheet takes to fall onto the wall, on a beat and under Calm.
const HAND_FALL = 0.16;
const HAND_FALL_SLOW = 0.7;
// Seconds between sheets under Calm, and the weight of each.
const HAND_PACE = 1.6;
const HAND_CALM_WEIGHT = 0.55;
// Sheets in the air at once above which a beat cuts no more.
const HAND_AIR_MAX = 3;

/** Which shape to cut, from 0 (heavy) to 1 (fine): the share of the mids and highs in the sound, or a slow walk under Calm. */
export function leanOf(s: Pick<VisualSignal, "drive" | "bass" | "mid" | "high">, walk: number): number {
  if (s.drive > 0) return clamp((s.mid * 0.55 + s.high * 1.2) / (s.bass + s.mid + s.high + 0.01));
  return noise(walk * 0.21, 5);
}

export interface Hand {
  // The sheets in the air.
  air: Sheet[];
  // How far the loose edges of the newest sheets are lifted, 0..1.
  lift: number;
  // Forgets the sheets in the air and the Calm clock; the lift carries on.
  reset: () => void;
  // Advances the hand by `dt`: cuts on a beat, lands what has fallen, eases the lift.
  step: (wall: Wall, rects: readonly PaintRect[], s: VisualSignal, dt: number) => void;
}

export function createHand(): Hand {
  let idle = 0;
  let walk = 0;
  const H: Hand = {
    air: [],
    lift: 0,
    reset() {
      H.air = [];
      idle = 0;
      walk = 0;
    },
    step(wall, rects, s, dt) {
      const calm = s.drive <= 0;
      let w = 0;
      let lean = 0;
      if (!calm) {
        lean = leanOf(s, walk);
        if (s.beat > 0 && H.air.length < HAND_AIR_MAX) w = clamp(0.3 + 0.7 * s.beatWeight);
      } else {
        idle += dt;
        walk += dt;
        lean = leanOf(s, walk);
        if (idle > HAND_PACE) {
          idle = 0;
          w = HAND_CALM_WEIGHT;
        }
      }
      if (w) {
        const n = wall.cut(rects, w, lean, s.loudness);
        if (n) {
          n.slow = calm;
          H.air.push(n);
        }
      }
      for (const a of H.air) a.fall -= dt / (a.slow ? HAND_FALL_SLOW : HAND_FALL);
      H.air = H.air.filter((a) => {
        if (a.fall > 0) return true;
        wall.land(a);
        return false;
      });
      H.lift += (clamp(s.swell) * (calm ? 0.3 : 1) - H.lift) * ease(dt, 0.5);
    },
  };
  return H;
}
