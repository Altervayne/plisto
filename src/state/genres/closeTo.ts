/*
 * The names close to a genre, and the short target list of the merge picker built from them. A shared
 * spelling, one letter apart, or one name inside the other counts as close. Nothing is merged from this
 * alone.
 */

// -- Engine Imports --
import { searchRank } from "./genreIndex";
import { byUse, isJunk, nameKeys } from "./genreNames";

// -- Type Imports --
import type { NameKeys } from "./genreNames";
import type { GenreRow } from "../../types";

export interface PickerSection {
  /** "found" answers a query; the others are the resting list. */
  kind: "found" | "close" | "most";
  genres: GenreRow[];
}

const PICKER_MAX = 8;
const CLOSE_MAX = 4;
// Shorter names differ too easily to be compared letter by letter.
const LONG = 9;

/** Same letters, or the same words in another order. */
function sameSpelling(a: NameKeys, b: NameKeys): boolean {
  return a.alike !== "" && (a.alike === b.alike || a.order === b.order);
}

function oneLetterApart(a: string, b: string): boolean {
  if (Math.abs(a.length - b.length) > 1 || Math.min(a.length, b.length) < LONG) return false;
  const [long, short] = a.length >= b.length ? [a, b] : [b, a];
  let i = 0;
  while (i < short.length && long[i] === short[i]) i++;
  return long.slice(i + 1) === short.slice(long.length === short.length ? i + 1 : i);
}

const withoutDigits = (key: string) => key.replace(/\p{N}/gu, "");

function nearSpelling(a: NameKeys, b: NameKeys): boolean {
  if (a.alike === "" || b.alike === "") return false;
  const near =
    (a.bare !== "" && a.bare === b.bare) ||
    (a.single === b.single && a.alike.length + b.alike.length >= LONG) ||
    oneLetterApart(a.alike, b.alike);
  // "1980s Rock" and "1990s Rock" are near, and are two genres.
  return near && withoutDigits(a.alike) !== withoutDigits(b.alike);
}

function holdsAll(inner: NameKeys, outer: NameKeys): boolean {
  return inner.words.length > 0 && inner.words.every((w) => outer.words.includes(w));
}

function closeness(own: NameKeys, other: NameKeys): number {
  if (sameSpelling(own, other)) return 4;
  if (nearSpelling(own, other)) return 3;
  if (holdsAll(other, own)) return 2;
  return holdsAll(own, other) ? 1 : 0;
}

/** The genres close to the given one, the closest first, then the most used. */
export function closeTo(id: number, genres: GenreRow[]): GenreRow[] {
  const given = genres.find((g) => g.id === id);
  if (given === undefined) return [];
  const own = nameKeys(given.name);
  return genres
    .filter((g) => g.id !== id && !isJunk(g.name))
    .map((genre) => ({ genre, score: closeness(own, nameKeys(genre.name)) }))
    .filter((s) => s.score > 0)
    .sort((a, b) => b.score - a.score || byUse(a.genre, b.genre))
    .map((s) => s.genre);
}

/**
 * The merge targets to offer for a genre, eight at most in all: the close names, then the most used. A
 * query replaces them with what it finds. Empty sections are left out.
 */
export function pickerSections(id: number, genres: GenreRow[], query = ""): PickerSection[] {
  const others = genres.filter((g) => g.id !== id).sort(byUse);
  if (query.trim() !== "") {
    const hits = others
      .map((genre) => ({ genre, rank: searchRank(genre.name, query) }))
      .filter((h) => h.rank > 0)
      .sort((a, b) => b.rank - a.rank)
      .slice(0, PICKER_MAX);
    return hits.length > 0 ? [{ kind: "found", genres: hits.map((h) => h.genre) }] : [];
  }
  const close = closeTo(id, genres).slice(0, CLOSE_MAX);
  const most = others.filter((g) => !close.includes(g) && !isJunk(g.name)).slice(0, PICKER_MAX - close.length);
  const sections: PickerSection[] = [
    { kind: "close", genres: close },
    { kind: "most", genres: most },
  ];
  return sections.filter((s) => s.genres.length > 0);
}
