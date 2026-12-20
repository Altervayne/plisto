/*
 * Which covers the gallery wall shows, pure over an injected random source. The user's own covers are
 * used alone once there are enough of them; below that, Plisto-made covers fill in. The wall deals the
 * shuffled pool across its columns so a column never repeats a cover while the pool is large enough.
 */

/** One cover the gallery can show: the album it belongs to, its webview src, and whether the art is the user's own. */
export interface PoolCover {
  albumId: number;
  src: string;
  real: boolean;
}

/** The wall's column count and the covers one column shows before its loop repeats. */
export const GALLERY_COLUMNS = 7;
export const GALLERY_ROWS = 8;

/** Below this many real covers, Plisto-made covers join the pool. */
export const REAL_COVERS_FLOOR = 12;

/** Whether a cover's source is art the user's files or imports carry, as opposed to a Plisto-made cover. */
export function isRealSource(source: string): boolean {
  return source === "embedded" || source === "adjacent" || source === "imported";
}

/** The pool the wall draws from: real covers alone when there are enough, else real plus Plisto-made. */
export function coverPool(found: PoolCover[]): PoolCover[] {
  const real = found.filter((cover) => cover.real);
  return real.length >= REAL_COVERS_FLOOR ? real : found;
}

/** A shuffled copy (Fisher-Yates) over the injected `random`, which returns [0, 1). */
export function shuffled<T>(items: readonly T[], random: () => number): T[] {
  const out = items.slice();
  for (let i = out.length - 1; i > 0; i--) {
    const j = Math.floor(random() * (i + 1));
    [out[i], out[j]] = [out[j], out[i]];
  }
  return out;
}

/**
 * The wall's columns: each takes the next `rows` covers of the shuffled pool, wrapping when the pool runs
 * out, so a column holds distinct covers whenever the pool has at least `rows`. An empty pool gives no wall.
 */
export function wallColumns(
  pool: readonly PoolCover[],
  random: () => number,
  columns = GALLERY_COLUMNS,
  rows = GALLERY_ROWS,
): PoolCover[][] {
  if (pool.length === 0) return [];
  const order = shuffled(pool, random);
  return Array.from({ length: columns }, (_, c) =>
    Array.from({ length: rows }, (_, r) => order[(c * rows + r) % order.length]),
  );
}
