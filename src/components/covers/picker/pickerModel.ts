/*
 * The cover picker's pure model: which sections the wall shows for a rail and a query, how a search
 * matches, where an arrow key moves the focus, and the favourites and recents lists. No UI, no storage:
 * the stored lists arrive as strings and leave as arrays.
 */

// -- Utils Imports --
import { matchesTokens, searchTokens } from "../../../lib/tokenMatch";
import { searchFold } from "../../../lib/fold";

/** How many recently used covers are kept. */
export const RECENT_LIMIT = 12;

/** What the rail can select: the whole library, the two lists, or one style (a jump within the wall). */
export type RailId = "all" | "fav" | "recent" | (string & {});

/** The localized words of a style, for search and for section headings. */
export interface StyleText {
  name: string;
  blurb: string;
}

/** One style of the library, as the model reads it. */
export interface PickerStyle {
  id: string;
  covers: { id: string; name: string }[];
}

/** One run of tiles on the wall: a style, or one of the two lists. */
export interface PickerSection {
  id: string;
  kind: "style" | "fav" | "recent";
  coverIds: string[];
}

export interface SectionsInput {
  styles: readonly PickerStyle[];
  styleText: (styleId: string) => StyleText;
  rail: RailId;
  query: string;
  favourites: readonly string[];
  recents: readonly string[];
}

/** Whether a cover answers a query: every token sits in its name, its style's name or its style's blurb. */
export function coverMatches(coverName: string, text: StyleText, tokens: readonly string[]): boolean {
  if (tokens.length === 0) return true;
  return matchesTokens([searchFold(coverName), searchFold(text.name), searchFold(text.blurb)], tokens);
}

/**
 * The sections the wall draws. A query searches the whole library whatever the rail says. Otherwise
 * Favourites and Recently used show their own list, and every other rail shows the library, with the
 * recents on top when there are any. A style rail only scrolls to its section; the wall is the same.
 */
export function buildSections(input: SectionsInput): PickerSection[] {
  const { styles, styleText, rail, query, favourites, recents } = input;
  const tokens = searchTokens(query);
  if (tokens.length === 0 && rail === "fav") return [{ id: "fav", kind: "fav", coverIds: [...favourites] }];
  if (tokens.length === 0 && rail === "recent") return [{ id: "recent", kind: "recent", coverIds: [...recents] }];

  const sections: PickerSection[] = [];
  if (tokens.length === 0 && recents.length > 0) {
    sections.push({ id: "recent", kind: "recent", coverIds: [...recents] });
  }
  for (const style of styles) {
    const text = styleText(style.id);
    const coverIds = style.covers.filter((c) => coverMatches(c.name, text, tokens)).map((c) => c.id);
    if (coverIds.length > 0) sections.push({ id: style.id, kind: "style", coverIds });
  }
  return sections;
}

/** The number of tiles across every section. */
export function tileCount(sections: readonly PickerSection[]): number {
  return sections.reduce((n, s) => n + s.coverIds.length, 0);
}

/** The first cover on the wall, or null when it is empty. */
export function firstCover(sections: readonly PickerSection[]): string | null {
  return sections.find((s) => s.coverIds.length > 0)?.coverIds[0] ?? null;
}

export type StepKey = "ArrowLeft" | "ArrowRight" | "ArrowUp" | "ArrowDown";

/** Where a cover sits on the wall. */
function locate(sections: readonly PickerSection[], id: string): { s: number; i: number } | null {
  for (let s = 0; s < sections.length; s++) {
    const i = sections[s].coverIds.indexOf(id);
    if (i >= 0) return { s, i };
  }
  return null;
}

/**
 * The cover an arrow key moves the focus to. Left and right walk the tiles in reading order across
 * sections. Up and down keep the column: past a section's edge they land in the neighbouring section's
 * nearest row, clamped to its last tile. A focus that is not on the wall moves to the first tile, and an
 * edge of the wall stays put.
 */
export function stepFocus(sections: readonly PickerSection[], focus: string | null, key: StepKey, cols: number): string | null {
  const first = firstCover(sections);
  if (focus == null) return first;
  const at = locate(sections, focus);
  if (!at) return first;
  const width = Math.max(1, cols);
  const here = sections[at.s].coverIds;

  if (key === "ArrowLeft" || key === "ArrowRight") {
    const dir = key === "ArrowLeft" ? -1 : 1;
    let s = at.s;
    let i = at.i + dir;
    while (s >= 0 && s < sections.length && (i < 0 || i >= sections[s].coverIds.length)) {
      s += dir;
      if (s < 0 || s >= sections.length) return focus;
      i = dir < 0 ? sections[s].coverIds.length - 1 : 0;
    }
    return sections[s]?.coverIds[i] ?? focus;
  }

  const col = at.i % width;
  if (key === "ArrowUp") {
    if (at.i >= width) return here[at.i - width];
    for (let s = at.s - 1; s >= 0; s--) {
      const ids = sections[s].coverIds;
      if (ids.length === 0) continue;
      const lastRow = Math.floor((ids.length - 1) / width) * width;
      return ids[Math.min(lastRow + col, ids.length - 1)];
    }
    return focus;
  }

  if (at.i + width < here.length) return here[at.i + width];
  // A short last row: step to its end rather than skip past it.
  const lastRow = Math.floor((here.length - 1) / width) * width;
  if (at.i < lastRow) return here[here.length - 1];
  for (let s = at.s + 1; s < sections.length; s++) {
    const ids = sections[s].coverIds;
    if (ids.length > 0) return ids[Math.min(col, ids.length - 1)];
  }
  return focus;
}

/** A stored id list: JSON that is an array of known ids, deduplicated, anything else dropped. */
export function parseIdList(raw: string | null | undefined, isKnown: (id: string) => boolean, limit = Infinity): string[] {
  if (!raw) return [];
  let parsed: unknown;
  try {
    parsed = JSON.parse(raw);
  } catch {
    return [];
  }
  if (!Array.isArray(parsed)) return [];
  const seen = new Set<string>();
  const ids: string[] = [];
  for (const value of parsed) {
    if (typeof value !== "string" || seen.has(value) || !isKnown(value)) continue;
    seen.add(value);
    ids.push(value);
  }
  return ids.slice(0, limit);
}

/** The favourites with `id` starred (appended) or, when it already is, unstarred. */
export function toggleFavourite(list: readonly string[], id: string): string[] {
  return list.includes(id) ? list.filter((x) => x !== id) : [...list, id];
}

/** The recents with `id` moved to the front, capped at the limit. */
export function pushRecentCover(list: readonly string[], id: string): string[] {
  return [id, ...list.filter((x) => x !== id)].slice(0, RECENT_LIMIT);
}

/** The seed a picker target draws with, so the preview matches the cover the item would keep. */
export function coverSeed(kind: string, id: number | string): string {
  if (kind === "single") return `album:${id}`;
  return `${kind}:${id}`;
}
