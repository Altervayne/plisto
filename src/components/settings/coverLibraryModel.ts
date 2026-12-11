/*
 * The pure side of the automatic cover rows: which styles a click leaves chosen, and the sentence list
 * of the items that have no art.
 */

// -- Type Imports --
import type { Locale } from "../../i18n/types";
import type { CoverlessSummary } from "../../types";

/** The styles after a click on `id`, in `order`. The last chosen style stays: a choice never empties. */
export function toggleStyle(chosen: readonly string[], id: string, order: readonly string[]): string[] {
  if (!chosen.includes(id)) return order.filter((style) => style === id || chosen.includes(style));
  if (chosen.length === 1) return [...chosen];
  return chosen.filter((style) => style !== id);
}

/** How many covers the chosen styles hold in all. */
export function coverTotal(styles: readonly string[], sizes: ReadonlyMap<string, number>): number {
  return styles.reduce((sum, id) => sum + (sizes.get(id) ?? 0), 0);
}

/** The kinds that have items, in album, single, track order, with their counts. */
export function coverlessKinds(summary: CoverlessSummary): { kind: "albums" | "singles" | "tracks"; n: number }[] {
  const kinds = [
    { kind: "albums", n: summary.albums },
    { kind: "singles", n: summary.singles },
    { kind: "tracks", n: summary.tracks },
  ] as const;
  return kinds.filter((entry) => entry.n > 0).map((entry) => ({ ...entry }));
}

/** The plural count for the no-art sentence: the lone count when one kind is listed, else many. */
export function noArtCount(parts: readonly { n: number }[]): number {
  return parts.length === 1 ? parts[0].n : 2;
}

// Intl.ListFormat is past the ES2020 lib the project types against; every shipped webview has it.
const ListFormat = (Intl as unknown as { ListFormat: new (tag: string, opts: object) => { format(parts: readonly string[]): string } }).ListFormat;

/** Joins already-formatted parts as a sentence list in the locale: "a, b and c". */
export function joinParts(parts: readonly string[], locale: Locale): string {
  // British English lists without the serial comma.
  const tag = locale === "en" ? "en-GB" : locale;
  return new ListFormat(tag, { style: "long", type: "conjunction" }).format(parts);
}
