/*
 * How the recursion is composed on the stage: where its levels drain beside a small tile, and where the light of
 * the room falls off for the words. Pure geometry in css px, y down.
 */

// -- Type Imports --
import type { MockGeo } from "../shared/mockStage";
import type { VisRect } from "../../../../../visRuntime/protocol";

// A tile under this share of the stage's height is a small one in a corner, whatever place the layout names.
const SMALL = 0.3;

/**
 * The second vanishing point beside a small tile. From a small tile alone the levels only grow, so the stage would
 * hold a slice of one giant frame; with a far point they swell across the stage and shrink away into it. It sits in
 * the free part of the stage, right of the middle. Null when the tile is large and its own levels fill the stage.
 */
export function farPoint(geo: Pick<MockGeo, "tile" | "avoid">, w: number, h: number): [number, number] | null {
  if (geo.tile[2] >= h * SMALL) return null;
  let right = w;
  for (const r of geo.avoid) if (r[0] > w * 0.3) right = Math.min(right, r[0]);
  return [right * 0.64, h * 0.53];
}

export interface Dusk {
  // The y where the light starts to fall toward the stage's foot, and where it is lowest; equal when it does not.
  from: number;
  to: number;
  // The bounds of the words that sit higher up, beside the tile; zero width when there are none.
  beside: VisRect;
}

/** Splits the words and controls into those the falling light covers and those beside the tile. */
export function duskFor(rects: readonly VisRect[], h: number): Dusk {
  const live = rects.filter((r) => r[2] > 0);
  const low = live.filter((r) => r[1] + r[3] / 2 > h * 0.6);
  const high = live.filter((r) => r[1] + r[3] / 2 <= h * 0.6);
  const to = low.length ? Math.min(...low.map((r) => r[1])) : h;
  const from = low.length ? to - h * 0.38 : h;
  if (!high.length) return { from, to, beside: [0, 0, 0, 0] };
  const x0 = Math.min(...high.map((r) => r[0]));
  const y0 = Math.min(...high.map((r) => r[1]));
  const x1 = Math.max(...high.map((r) => r[0] + r[2]));
  const y1 = Math.max(...high.map((r) => r[1] + r[3]));
  return { from, to, beside: [x0, y0, x1 - x0, y1 - y0] };
}
