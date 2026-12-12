/*
 * The pure side of a cover change: what a target is bound to before it, what it is bound to after, and
 * whether the item shows the user's own art. A set of tracks is read track by track, and tracks bound
 * alike share one slot, so an undo puts back covers that differed from track to track.
 */

// -- Type Imports --
import type { CoverState, CoverTarget } from "../../types";

/** One target's binding: the bound cover, and the user's own cover kept behind a Plisto cover. */
export interface CoverSlot {
  target: CoverTarget;
  coverId: number | null;
  keptArtId: number | null;
}

/** A binding as read before a change. `library` marks a Plisto cover. */
export interface BoundCover {
  coverId: number | null;
  keptArtId: number | null;
  library: boolean;
}

/** A slot as read, still knowing whether it holds a Plisto cover. */
export interface BoundSlot extends CoverSlot {
  library: boolean;
}

export function boundOf(state: CoverState): BoundCover {
  return { coverId: state.cover_id, keptArtId: state.kept_art_id, library: state.source === "library" };
}

/**
 * The slots a target was read as. `bounds` holds one binding per track of a set of tracks, in order, and
 * one binding for any other target.
 */
export function slotsOf(target: CoverTarget, bounds: readonly BoundCover[]): BoundSlot[] {
  if (target.kind !== "tracks") {
    const b = bounds[0] ?? { coverId: null, keptArtId: null, library: false };
    return [{ target, ...b }];
  }
  const slots: BoundSlot[] = [];
  target.ids.forEach((id, i) => {
    const b = bounds[i] ?? { coverId: null, keptArtId: null, library: false };
    const same = slots.find((s) => s.coverId === b.coverId && s.keptArtId === b.keptArtId);
    if (same && same.target.kind === "tracks") same.target.ids.push(id);
    else slots.push({ target: { kind: "tracks", ids: [id] }, ...b });
  });
  return slots;
}

/** The user's own cover that a Plisto cover bound over `b` keeps: the bound image, or the one already kept. */
export function keptBehind(b: BoundCover): number | null {
  if (b.library) return b.keptArtId;
  return b.coverId;
}

/** A Plisto cover bound over each slot, each keeping the user's own cover it covers. */
export function libraryNext(prev: readonly BoundSlot[], coverId: number): CoverSlot[] {
  return prev.map((s) => ({ target: s.target, coverId, keptArtId: keptBehind(s) }));
}

/**
 * The user's own art back on each slot: a Plisto cover gives way to the cover kept behind it, or to the
 * art in the files when none is kept. Any other binding is already the user's own and stays.
 */
export function ownArtNext(prev: readonly BoundSlot[]): CoverSlot[] {
  return prev.map((s) =>
    s.library ? { target: s.target, coverId: s.keptArtId, keptArtId: null } : { target: s.target, coverId: s.coverId, keptArtId: s.keptArtId },
  );
}

/** Whether going from `prev` to `next` changes any binding. */
export function changes(prev: readonly CoverSlot[], next: readonly CoverSlot[]): boolean {
  return prev.some((p, i) => p.coverId !== next[i]?.coverId || p.keptArtId !== next[i]?.keptArtId);
}

/** Whether the item has art of its own, shown or kept behind a Plisto cover. */
export function hasOwnArt(state: CoverState): boolean {
  return state.own_art || state.kept_art_id != null || (state.cover_id != null && state.source !== "library");
}
