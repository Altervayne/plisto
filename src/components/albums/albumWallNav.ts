/*
 * Arrow-key navigation over the album wall: a row-major grid of cards where the column count is
 * measured from the layout. Moves never wrap past the first or last card.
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

/** How many cards sit on the first row: the children sharing the first child's top edge. */
export function measureColumns(grid: HTMLElement): number {
  const first = grid.firstElementChild as HTMLElement | null;
  if (!first) return 1;
  let cols = 0;
  for (const child of Array.from(grid.children) as HTMLElement[]) {
    if (child.offsetTop !== first.offsetTop) break;
    cols += 1;
  }
  return Math.max(1, cols);
}
