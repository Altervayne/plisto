/*
 * The "Credits" rows on the back of a sleeve. Artist and genre come from the album; composers and labels
 * are read from the files when the sleeve opens, so those two rows wait on that read. Pure. A row with
 * no value is left out, and a long composer list stops at three names.
 */

// -- Type Imports --
import type { Translate } from "../../../../i18n";
import type { AlbumCredits } from "../../../../types";

/** Composers named before the rest are counted. */
export const COMPOSERS_SHOWN = 3;

export interface CreditRow {
  key: "artist" | "composer" | "genre" | "label";
  label: string;
  /** Null while the files are still being read. */
  value: string | null;
}

export interface SleeveCreditsInput {
  artist: string | null;
  genre: string | null;
  /** Null while pending or after a failed read. */
  credits: AlbumCredits | null;
  pending: boolean;
  t: Translate;
}

/** "A, B, C and 2 more" past three names. */
export function composerList(names: readonly string[], t: Translate): string {
  if (names.length <= COMPOSERS_SHOWN) return names.join(", ");
  return t((d) => d.comfort.sleeve.andMore, {
    list: names.slice(0, COMPOSERS_SHOWN).join(", "),
    n: names.length - COMPOSERS_SHOWN,
  });
}

/** The credit rows in page order: artist, composer, genre, label. */
export function sleeveCredits({ artist, genre, credits, pending, t }: SleeveCreditsInput): CreditRow[] {
  const rows: CreditRow[] = [];
  const read = (names: readonly string[] | undefined, text: (n: readonly string[]) => string) =>
    pending ? null : names && names.length > 0 ? text(names) : undefined;

  if (artist) rows.push({ key: "artist", label: t((d) => d.comfort.sleeve.artist), value: artist });
  const composers = read(credits?.composers, (n) => composerList(n, t));
  if (composers !== undefined) {
    rows.push({ key: "composer", label: t((d) => d.comfort.sleeve.composer), value: composers });
  }
  if (genre) rows.push({ key: "genre", label: t((d) => d.comfort.sleeve.genre), value: genre });
  const labels = read(credits?.labels, (n) => n.join(", "));
  if (labels !== undefined) rows.push({ key: "label", label: t((d) => d.comfort.sleeve.label), value: labels });
  return rows;
}
