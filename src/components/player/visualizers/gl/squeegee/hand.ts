/*
 * The hand on the blade of Squeegee: when a pull starts, how heavy it is and which colours it carries. Live, a beat
 * starts a pull and a high hit a short scrape, with the colours picked from the bass, mids and highs. Under Calm the
 * hand keeps an even pace and the colours walk round the box on the scene's own clock, so no band is read.
 */

// -- Local Imports --
import { clamp, noise } from "../shared/paint";

// -- Type Imports --
import type { VisualSignal } from "../../../../../state/player/visualSignal";
import type { PullKind } from "./blade";

export interface PullOrder {
  w: number;
  loud: number;
  lean: number;
  kind: PullKind;
}

// The most pulls on the canvas at once.
const MAX_PULLS = 3;
// The fewest seconds between two scrapes.
const SCRAPE_GAP = 0.3;
// Seconds between two pulls under Calm.
const CALM_PACE = 1.4;

export type HandSignal = Pick<VisualSignal, "drive" | "beat" | "beatWeight" | "highHit" | "loudness" | "bass" | "mid" | "high">;

export function createHand() {
  let idle = 0;
  let walk = 0;
  let scrape = 0;
  return {
    reset() {
      idle = 0;
      walk = 0;
      scrape = 0;
    },
    /** The pulls to start this frame, given the ones still on the canvas. Call only while playing. */
    step(s: HandSignal, dt: number, busy: number): PullOrder[] {
      const out: PullOrder[] = [];
      const room = () => busy + out.length < MAX_PULLS;
      scrape -= dt;
      if (s.drive > 0) {
        const lean = clamp((s.mid * 0.5 + s.high) / (s.bass + s.mid + s.high + 0.01));
        if (s.beat > 0 && room()) out.push({ w: clamp(s.beatWeight + s.beat * 0.2), loud: s.loudness, lean, kind: "beat" });
        if (s.highHit > 0.55 && scrape <= 0 && room()) {
          scrape = SCRAPE_GAP;
          out.push({ w: 0.2, loud: s.loudness, lean, kind: "scrape" });
        }
      } else {
        idle += dt;
        walk += dt;
        if (idle > CALM_PACE) {
          idle = 0;
          out.push({ w: 0.45, loud: s.loudness, lean: noise(walk * 0.13, 7), kind: "slow" });
        }
      }
      return out;
    },
  };
}
