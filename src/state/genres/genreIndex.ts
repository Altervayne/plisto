/*
 * The order of the genre index and the marks it is stepped by: track counts from 1000+ down to 0, or
 * letters. Search keeps the order and matches a name as typed or by its alike key.
 */

// -- Engine Imports --
import { alikeKey, byName, byUse } from "./genreNames";

// -- Utils Imports --
import { searchFold } from "../../lib/fold";

// -- Type Imports --
import type { GenreRow } from "../../types";

export type GenreSort = "tracks" | "name";

export interface IndexStep {
  mark: string;
  genres: GenreRow[];
}

const STEPS: [number, string][] = [
  [1000, "1000+"],
  [100, "100+"],
  [10, "10+"],
  [3, "3+"],
  [1, "1-2"],
  [0, "0"],
];

const MARKS: Record<GenreSort, string[]> = {
  tracks: STEPS.map(([, mark]) => mark),
  name: ["#", ..."ABCDEFGHIJKLMNOPQRSTUVWXYZ"],
};

/** Every mark of a sort in rail order, whether or not a genre sits under it. */
export function marksOf(sort: GenreSort): string[] {
  return MARKS[sort];
}

/** The step or letter a genre sits under; "#" for a name that starts outside A to Z. */
export function markOf(genre: GenreRow, sort: GenreSort): string {
  if (sort === "tracks") return STEPS.find(([min]) => genre.track_count >= min)?.[1] ?? "0";
  const first = searchFold(genre.name).match(/[\p{L}\p{N}]/u)?.[0] ?? "";
  return /[a-z]/.test(first) ? first.toUpperCase() : "#";
}

/** The index in order. By name, everything under "#" comes first, so each mark is one run. */
export function sortGenres(genres: GenreRow[], sort: GenreSort): GenreRow[] {
  if (sort === "tracks") return [...genres].sort(byUse);
  const rank = new Map(genres.map((g) => [g.id, MARKS.name.indexOf(markOf(g, "name"))]));
  return [...genres].sort((a, b) => (rank.get(a.id) ?? 0) - (rank.get(b.id) ?? 0) || byName(a, b));
}

/** The sorted index cut at its marks; marks with no genre are left out. */
export function indexSteps(genres: GenreRow[], sort: GenreSort): IndexStep[] {
  const steps: IndexStep[] = [];
  for (const g of sortGenres(genres, sort)) {
    const mark = markOf(g, sort);
    const last = steps[steps.length - 1];
    if (last?.mark === mark) last.genres.push(g);
    else steps.push({ mark, genres: [g] });
  }
  return steps;
}

/** How a name answers a typed query: 2 when it starts with it, 1 when it holds it, 0 when neither. */
export function searchRank(name: string, query: string): 0 | 1 | 2 {
  const typed = searchFold(query);
  const plain = searchFold(name);
  // A lone letter as a key would match far too much: "and" and "&" both read as "n".
  const key = alikeKey(query);
  const alike = key.length > 1 ? alikeKey(name).indexOf(key) : -1;
  if (plain.startsWith(typed) || alike === 0) return 2;
  return plain.includes(typed) || alike > 0 ? 1 : 0;
}

/** The genres a query finds, in the given order. A blank query finds all of them. */
export function searchGenres(genres: GenreRow[], query: string): GenreRow[] {
  return genres.filter((g) => searchRank(g.name, query) > 0);
}
