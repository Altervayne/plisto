/*
 * What a click on a star writes. Clicking the user's own current star keeps it: a rating is cleared only
 * through Clear rating or the 0 key, so a stray double click never erases one.
 */

// -- Type Imports --
import type { ResolvedRating } from "./resolveRating";

/** The stars a click on star `n` writes, or null when it changes nothing. A file rating is always
 *  replaced by the user's own, even at the same count. */
export function starClick(current: ResolvedRating, n: number): number | null {
  return !current.fromFile && current.stars === n ? null : n;
}
