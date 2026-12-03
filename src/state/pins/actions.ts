/*
 * The pinned box edits that announce themselves: each write goes through the store, then raises the
 * pill with the Undo that reverses it. Adds hand back the new item ids and removes the rows they took,
 * so Undo is a plain remove or restore with no entry on the organize stack. A failed write reloads the
 * rows from truth and says nothing.
 */

// -- State Imports --
import { announcePin } from "./pinToast";
import { planPicks } from "./pinPicks";
import { usePinsStore } from "./store";

// -- Type Imports --
import type { PinCopyResult, PinRow } from "../../types";
import type { PinPick } from "./pinPicks";

/** What an add writes: a track by its id, an album by its id. */
export interface PinTarget {
  addKind: "track" | "album";
  targetId: number;
}

/** Resyncs from the table after a write that did not land. */
function resync(): void {
  void usePinsStore.getState().load();
}

/** Appends one item to a box, skipping a repeat. Resolves with the new item id, or null when it was there or failed. */
export async function addPinItem(pin: Pick<PinRow, "id">, target: PinTarget): Promise<number | null> {
  const store = usePinsStore.getState();
  try {
    const ids =
      target.addKind === "album"
        ? await store.addAlbums(pin.id, [target.targetId])
        : await store.addTracks(pin.id, [target.targetId]);
    return ids[0] ?? null;
  } catch {
    resync();
    return null;
  }
}

/**
 * Adds what a menu picked to a box and says so. Only the missing picks are written, in one call per
 * kind; Undo removes the new ids. Nothing missing writes nothing and says it is already there, with no
 * Undo. `title` names a lone pick; several picks are counted instead.
 */
export async function addPicksToPin(pin: Pick<PinRow, "id" | "label">, picks: PinPick[], title: string): Promise<void> {
  const store = usePinsStore.getState();
  const { missing, total } = planPicks(store.items, pin.id, picks);
  const many = total > 1;
  if (missing.length === 0) {
    announcePin({ kind: "already", title, box: pin.label, count: many ? total : undefined });
    return;
  }
  const trackIds = missing.filter((pick) => pick.kind === "track").map((pick) => pick.id);
  const albumIds = missing.filter((pick) => pick.kind === "album").map((pick) => pick.id);
  try {
    const added = [
      ...(trackIds.length > 0 ? await store.addTracks(pin.id, trackIds) : []),
      ...(albumIds.length > 0 ? await usePinsStore.getState().addAlbums(pin.id, albumIds) : []),
    ];
    if (added.length === 0) {
      announcePin({ kind: "already", title, box: pin.label, count: many ? total : undefined });
      return;
    }
    announcePin(
      { kind: "added", title, box: pin.label, count: many ? added.length : undefined, skipped: total - added.length },
      () => {
        void usePinsStore.getState().removeItems(added).catch(resync);
      },
    );
  } catch {
    resync();
  }
}

/** Removes stored items and offers to put them back. */
export async function removePinnedItems(box: string, title: string, itemIds: number[]): Promise<void> {
  const store = usePinsStore.getState();
  try {
    const rows = await store.removeItems(itemIds);
    if (rows.length === 0) return;
    announcePin({ kind: "removed", title, box }, () => {
      void usePinsStore.getState().restoreItems(rows).catch(resync);
    });
  } catch {
    resync();
  }
}

/** Appends a playlist's entries to a box and reports what went in and what was skipped. */
export async function addPlaylistToPin(
  pin: Pick<PinRow, "id" | "label">,
  playlistId: number,
  playlistName: string,
): Promise<PinCopyResult | null> {
  const store = usePinsStore.getState();
  try {
    const result = await store.addPlaylist(pin.id, playlistId);
    if (result.added.length === 0) {
      announcePin({ kind: "allPresent", playlist: playlistName, box: pin.label });
    } else {
      announcePin(
        {
          kind: "addedFrom",
          count: result.added.length,
          skipped: result.skipped,
          playlist: playlistName,
          box: pin.label,
        },
        () => {
          void usePinsStore.getState().removeItems(result.added).catch(resync);
        },
      );
    }
    return result;
  } catch {
    resync();
    return null;
  }
}

/** Says a new box started from a playlist: the count copied, with no Undo (the box is its own thing now). */
export function announceCopied(count: number, playlist: string): void {
  announcePin({ kind: "copied", count, playlist });
}
