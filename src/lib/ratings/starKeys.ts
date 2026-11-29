/*
 * Keyboard moves inside a star group, which is one tab stop. Left and Right step between the stars in
 * reading order, so they swap under right-to-left text; Home and End jump to the ends. A move only focuses
 * a star: rating stays with Enter and Space.
 */

/** The star (1-5) a key moves focus to from `current`, or null when the key is not a move. */
export function starKeyTarget(key: string, current: number, rtl = false): number | null {
  const step = key === "ArrowRight" ? 1 : key === "ArrowLeft" ? -1 : 0;
  if (step !== 0) return Math.min(5, Math.max(1, current + (rtl ? -step : step)));
  if (key === "Home") return 1;
  if (key === "End") return 5;
  return null;
}

/** The star that holds the group's tab stop: the current rating, or the first star when unrated. */
export function tabStar(stars: number): number {
  return stars >= 1 && stars <= 5 ? stars : 1;
}
