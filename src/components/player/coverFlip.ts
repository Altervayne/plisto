/** A box as `getBoundingClientRect` reports it. */
export interface FlipBox {
  left: number;
  top: number;
  width: number;
  height: number;
}

/** The inverse transform that puts an element back where it was, for `transform-origin: 0 0`. */
export interface FlipDelta {
  dx: number;
  dy: number;
  s: number;
}

/**
 * The first-to-last inverse of a FLIP: the translation (and, with `scale`, the uniform scale by width)
 * that draws the element at its old box from its new one. Null when either box is empty or nothing moved.
 * Text passes `scale: false`, so its glyphs only travel and never stretch.
 */
export function flipFrom(first: FlipBox, last: FlipBox, { scale }: { scale: boolean }): FlipDelta | null {
  if (first.width <= 0 || first.height <= 0 || last.width <= 0 || last.height <= 0) return null;
  const dx = first.left - last.left;
  const dy = first.top - last.top;
  const s = scale ? first.width / last.width : 1;
  if (dx === 0 && dy === 0 && s === 1) return null;
  return { dx, dy, s };
}
