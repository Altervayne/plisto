/*
 * Which years have told their story. The story runs on its own the first time a year is entered; after
 * that the year opens on its page, and only Replay tells it again. Pure parse and update of the stored
 * list.
 */

/** Reads the stored JSON list of years. Anything malformed reads as none seen, never an error. */
export function parseSeen(raw: string | undefined): number[] {
  if (!raw) return [];
  try {
    const value: unknown = JSON.parse(raw);
    if (!Array.isArray(value)) return [];
    return value.filter((year): year is number => Number.isInteger(year));
  } catch {
    return [];
  }
}

/** Whether entering `year` tells its story first. */
export function tellsStory(seen: readonly number[], year: number): boolean {
  return !seen.includes(year);
}

/** The list with `year` added, or null when it is already there. */
export function withSeen(seen: readonly number[], year: number): number[] | null {
  if (seen.includes(year)) return null;
  return [...seen, year].sort((a, b) => a - b);
}
