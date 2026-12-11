/*
 * A style's name and blurb in the active language, from the cover library's strings. An id the strings do
 * not know gives null, so a catalog style added ahead of its wording shows its id instead of failing.
 */

// -- Type Imports --
import type { Translate } from "../../../i18n";
import type { coverLibraryEn } from "../../../i18n/coverLibraryEn";
import type { StyleText } from "./pickerModel";

type StyleId = keyof typeof coverLibraryEn.styles;

const KNOWN = new Set<string>([
  "session", "quiet", "twelveinch", "gatefold", "mixtape", "headline", "riso", "workshop", "ink",
  "notebook", "horizon", "afterhours", "exposure", "tile", "surface", "sprites", "standins",
]);

export function lookupStyle(t: Translate, id: string): StyleText | null {
  if (!KNOWN.has(id)) return null;
  const key = id as StyleId;
  return { name: t((d) => d.coverLibrary.styles[key].name), blurb: t((d) => d.coverLibrary.styles[key].blurb) };
}
