/*
 * The bare rating keys on a track row: 1-5 rate, 0 clears, L toggles the heart. They act on the row that
 * holds focus, never one that is merely hovered, and reach the whole selection when that row is part of
 * it. A key from a text field, from a menu portalled out of the row, or with a modifier is left alone.
 */

// -- Framework Imports --
import type { KeyboardEvent } from "react";

// -- State Imports --
import { useOrganizeStore } from "../../state/organize/store";
import { heartTracks, rateTracks, rateableTracks } from "../../state/ratings/applyRating";

// -- Utils Imports --
import { inTextEntry, menuOpen, modalOpen } from "../../lib/keyScope";
import { ratingTargets } from "../../lib/ratings/targets";
import { resolveRatingKey } from "../shell/resolveShortcut";

/** The library-wide track selection, read when a key lands so rows never subscribe to it. */
export const globalSelection = (): ReadonlySet<number> => useOrganizeStore.getState().selection;

const NO_SELECTION: ReadonlySet<number> = new Set();

/**
 * The keydown handler for one row. `getSelection` reads the selection the row belongs to (none by default).
 * `heartOnly` is for a row that has no stars, such as a queue row. A gone or unloaded row does nothing.
 */
export function rowRatingKeyHandler(
  trackId: number,
  { getSelection, heartOnly = false }: { getSelection?: () => ReadonlySet<number>; heartOnly?: boolean } = {},
): (e: KeyboardEvent<HTMLElement>) => void {
  return (e) => {
    if (e.defaultPrevented || e.repeat || e.ctrlKey || e.metaKey || e.altKey) return;
    if (!e.currentTarget.contains(e.target as Node) || inTextEntry(e.target as Element)) return;
    if (modalOpen() || menuOpen()) return;
    const key = resolveRatingKey(e);
    if (key == null || (heartOnly && key.kind !== "heart")) return;
    if (rateableTracks([trackId]).length === 0) return;

    e.preventDefault();
    const tracks = rateableTracks(ratingTargets(trackId, getSelection?.() ?? NO_SELECTION));
    if (key.kind === "stars") void rateTracks(tracks, key.stars);
    else void heartTracks(tracks);
  };
}
