/*
 * How Mosaic's tesserae turn over. Each beat flips which face the tile should show and sends a narrow ring out from
 * the tile's centre; where the ring passes, a tessera squeezes across its width and comes back on the other face, so
 * a still shows one thin turning band with whole faces either side. Face 0 is the cover's colour, face 1 the poster.
 */

/** A ring sent out by a beat: its age in seconds and the face it leaves behind. */
export interface Wave {
  age: number;
  to: number;
}

export interface Turn {
  waves: Wave[];
  face: number;
  // The rings kept; an older one has long since crossed what the turn is for.
  keep: number;
}

/** Ring speed in tile widths a second, and how long one tessera takes to turn. */
export const SPEED = 1.2;
export const TURN_SECS = 0.12;

/** A turn that keeps the last `keep` rings: three cross the tile, a whole floor needs more. */
export const createTurn = (keep = 3): Turn => ({ waves: [], face: 0, keep });

/** Ages the rings by `dt`; a beat flips the face and sends a new ring. */
export function stepTurn(s: Turn, beat: number, dt: number) {
  if (beat > 0) {
    s.face ^= 1;
    s.waves.push({ age: 0, to: s.face });
    if (s.waves.length > s.keep) s.waves.shift();
  }
  for (const w of s.waves) w.age += dt;
}

/**
 * The face a tessera at distance `d` from the centre shows, and its width while turning (1 flat, near 0 edge on).
 * `speed` is the ring speed in px a second.
 */
export function faceAt(s: Turn, d: number, speed: number): [number, number] {
  let face = s.waves.length ? s.waves[0].to ^ 1 : s.face;
  let turn = 1;
  for (const w of s.waves) {
    const u = (w.age - d / speed) / TURN_SECS;
    if (u >= 1) {
      face = w.to;
      turn = 1;
    } else if (u > 0) {
      turn = Math.max(0.08, Math.abs(Math.cos(Math.PI * u)));
      face = u < 0.5 ? w.to ^ 1 : w.to;
    }
  }
  return [face, turn];
}
