/*
 * What the open genre's panel is asking, and the change it would make.
 */

// -- Type Imports --
import type { GenreChange, GenreRow } from "../../../types";

/**
 * `pick` chooses the genre to merge into, `merge` confirms it, `near` sets the genre beside a close name
 * to choose which one to keep, and `remove` confirms a removal.
 */
export type GenrePanel =
  | { kind: "pick" }
  | { kind: "merge"; targetId: number }
  | { kind: "near"; otherId: number; keepId: number }
  | { kind: "remove" };

const mergeOf = (target_id: number, source: number): GenreChange => ({
  kind: "merge",
  groups: [{ target_id, source_ids: [source] }],
});

/** The change a panel would make to a genre; null while the target is still to pick. */
export function changeOf(genreId: number, panel: GenrePanel): GenreChange | null {
  switch (panel.kind) {
    case "pick":
      return null;
    case "merge":
      return mergeOf(panel.targetId, genreId);
    case "near":
      return mergeOf(panel.keepId, panel.keepId === genreId ? panel.otherId : genreId);
    case "remove":
      return { kind: "remove", genre_ids: [genreId] };
  }
}

/** Whether every genre a panel names is still in the vocabulary. */
export function panelStands(panel: GenrePanel, genres: GenreRow[]): boolean {
  const id = panel.kind === "merge" ? panel.targetId : panel.kind === "near" ? panel.otherId : null;
  return id === null || genres.some((g) => g.id === id);
}

/** The genre that takes a removed one's place: the next in the index, else the one before. */
export function neighbourOf(id: number, index: GenreRow[]): number | null {
  const at = index.findIndex((g) => g.id === id);
  if (at < 0) return null;
  return (index[at + 1] ?? index[at - 1])?.id ?? null;
}
