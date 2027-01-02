/*
 * Arrow-key navigation over the album wall: a row-major grid of cards. Moves never wrap past the
 * first or last card.
 */

/**
 * The index to focus after `key` from card `current`, or null when the key is not a wall key. A move
 * with nowhere to go returns `current`, so the caller can still consume the key.
 */
export function nextAlbumIndex(current: number, count: number, cols: number, key: string): number | null {
  if (count <= 0) return null;
  const width = Math.max(1, cols);
  const last = count - 1;
  const here = Math.min(Math.max(current, 0), last);
  switch (key) {
    case "ArrowLeft":
      return Math.max(0, here - 1);
    case "ArrowRight":
      return Math.min(last, here + 1);
    case "ArrowUp":
      return here - width >= 0 ? here - width : here;
    case "ArrowDown":
      return here + width <= last ? here + width : here;
    case "Home":
      return 0;
    case "End":
      return last;
    default:
      return null;
  }
}
