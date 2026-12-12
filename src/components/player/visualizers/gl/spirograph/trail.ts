/*
 * The line the pens leave: a ring of points per pen, each stamped with the time it was drawn, so the oldest end of
 * the line can fade out as the newest is laid.
 */

/** Points kept per pen, and seconds a point takes to fade out. */
export const POINTS = 4200;
export const LIFE = 26;

export interface Trail {
  // Per pen, x and y pairs.
  xy: Float32Array[];
  born: Float32Array;
  head: number;
  count: number;
}

export function createTrail(): Trail {
  return { xy: [0, 1, 2].map(() => new Float32Array(POINTS * 2)), born: new Float32Array(POINTS), head: 0, count: 0 };
}

/** Appends one point per pen, drawn at time `at`. */
export function push(tr: Trail, pens: readonly (readonly [number, number])[], at: number) {
  for (let j = 0; j < 3; j++) {
    tr.xy[j][tr.head * 2] = pens[j][0];
    tr.xy[j][tr.head * 2 + 1] = pens[j][1];
  }
  tr.born[tr.head] = at;
  tr.head = (tr.head + 1) % POINTS;
  tr.count = Math.min(POINTS, tr.count + 1);
}

export function clear(tr: Trail) {
  tr.head = 0;
  tr.count = 0;
}
