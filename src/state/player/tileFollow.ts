/*
 * The follow window of a visualizer surface: after a layout change that moves the cover tile, the surface
 * measures every frame until the tile rect holds still, instead of waiting for its periodic re-measure. The
 * window stays open for at least the cover's move and while the tile is animating, so a move that starts a
 * few frames late is still followed; a cap hands a tile that never settles back to the periodic pace.
 */

// -- Type Imports --
import type { VisRect } from "../../visRuntime/protocol";

// The shortest a window runs, in ms: the cover's move, with room for a late start.
export const FOLLOW_MIN_MS = 400;
// The longest a window runs, in ms.
export const FOLLOW_CAP_MS = 1500;
// Frames the tile must read unchanged, not animating, before the window closes.
export const FOLLOW_HOLD_FRAMES = 2;

export interface TileFollow {
  // Opens (or restarts) the window at `now`.
  start: (now: number) => void;
  // Whether the surface measures on the frame at `now`.
  due: (now: number) => boolean;
  // Records the tile a due frame measured at `now`, and whether it is animating.
  settle: (now: number, tile: VisRect | null, moving: boolean) => void;
}

const sameTile = (a: VisRect | null, b: VisRect | null): boolean =>
  a === b || (a !== null && b !== null && a.every((v, i) => v === b[i]));

export function createTileFollow(): TileFollow {
  let until = 0;
  let floor = 0;
  let last: VisRect | null | undefined;
  let held = 0;
  return {
    start(now) {
      until = now + FOLLOW_CAP_MS;
      floor = now + FOLLOW_MIN_MS;
      last = undefined;
      held = 0;
    },
    due(now) {
      return now < until;
    },
    settle(now, tile, moving) {
      held = !moving && last !== undefined && sameTile(last, tile) ? held + 1 : 0;
      last = tile ? [...tile] : null;
      if (held >= FOLLOW_HOLD_FRAMES && now >= floor) until = 0;
    },
  };
}
