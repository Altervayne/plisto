/*
 * The cover picker's apply flows: an image file, the item's own art, a Plisto cover, or a clear. Each
 * reads the target's bindings first (a set of tracks track by track), writes, lands one undo step
 * holding both sides, refreshes every cover shown, and announces the change.
 */

// -- IPC Imports --
import {
  coverState,
  importFolderCoverByPath,
  importLibraryCover,
  importTrackCover,
  setAlbumCover,
  setCoverBinding,
  setPlaylistCover,
} from "../../lib/ipc";

// -- State Imports --
import { useOrganizeStore } from "../organize/store";
import { announceCover } from "./coverToast";
import { refreshCoverSlots } from "./coverRefresh";

// -- Utils Imports --
import { FULL_QUALITY, renderLibraryCover, TIER_QUALITY } from "../../components/covers/library/coverRenderer";
import { libraryCover } from "../../components/covers/library/registry";
import { boundOf, changes, libraryNext, ownArtNext, slotsOf } from "./coverBinding";

// -- Type Imports --
import type { DrawOptions } from "../../components/covers/library/kit";
import type { CoverTarget } from "../../types";
import type { BoundSlot, CoverSlot } from "./coverBinding";
import type { CoverNotice } from "./coverToast";

/** The renders a stored Plisto cover carries: the full size export embeds, then the three cache tiers. */
const EDGES = [1200, 512, 256, 128];

/** The target's bindings as they stand, one per track for a set of tracks. */
export async function readSlots(target: CoverTarget): Promise<BoundSlot[]> {
  const bounds =
    target.kind === "tracks" && target.ids.length > 1
      ? await Promise.all(target.ids.map((id) => coverState({ kind: "tracks", ids: [id] }).then(boundOf)))
      : [boundOf(await coverState(target))];
  return slotsOf(target, bounds);
}

async function writeSlots(slots: readonly CoverSlot[]): Promise<void> {
  for (const slot of slots) await setCoverBinding(slot.target, slot.coverId, slot.keptArtId);
}

// Lands the change on the undo stack, refreshes, and announces it.
function land(read: BoundSlot[], next: CoverSlot[], notice: CoverNotice): void {
  const prev = read.map(({ target, coverId, keptArtId }) => ({ target, coverId, keptArtId }));
  useOrganizeStore.getState().recordCover({ kind: "setCover", next, prev });
  refreshCoverSlots(next);
  announceCover(notice);
}

// Runs a write; a failure still refreshes, since part of it may have landed.
async function written(slots: readonly CoverSlot[], write: () => Promise<void>): Promise<void> {
  try {
    await write();
  } catch (e) {
    refreshCoverSlots(slots);
    throw e;
  }
}

/** The file name of a path, for the toast. */
export function fileName(path: string): string {
  return path.split(/[\\/]/).pop() ?? path;
}

/** Imports an image file and binds it, through the same import every cover slot uses. */
export async function applyFile(target: CoverTarget, path: string): Promise<void> {
  const prev = await readSlots(target);
  await written(prev, async () => {
    switch (target.kind) {
      case "album":
        await setAlbumCover(target.id, path);
        return;
      case "playlist":
        await setPlaylistCover(target.id, path);
        return;
      case "tracks":
        await importTrackCover(target.ids, path);
        return;
      case "folder":
        await importFolderCoverByPath(target.path, path);
    }
  });
  const now = await coverState(target);
  land(prev, [{ target, coverId: now.cover_id, keptArtId: null }], { kind: "fromFile", file: fileName(path) });
}

/** Renders a Plisto cover at every stored size and adds it to the manifest, returning its cover id. */
export async function storeLibraryCover(libraryId: string, opts: DrawOptions): Promise<number> {
  const entry = libraryCover(libraryId);
  if (!entry) throw new Error("unknown cover");
  const parts = await Promise.all(
    EDGES.map(async (size) => {
      const quality = size === EDGES[0] ? FULL_QUALITY : TIER_QUALITY;
      const blob = await renderLibraryCover({ coverId: libraryId, size, opts, quality }, "interactive");
      return new Uint8Array(await blob.arrayBuffer());
    }),
  );
  const title = entry.usesTitle ? opts.title || opts.untitled || "" : "";
  const stored = await importLibraryCover({ libraryId, seed: opts.seed ?? "", title, version: entry.v }, parts);
  return stored.cover_id;
}

/**
 * Binds a Plisto cover over the target. Any cover of the user's own it covers is kept behind it. `item`
 * marks the keep-it action, which announces the cover as the item's own.
 */
export async function applyLibrary(
  target: CoverTarget,
  libraryId: string,
  opts: DrawOptions,
  item?: "album" | "single" | "track",
): Promise<void> {
  const coverId = await storeLibraryCover(libraryId, opts);
  const prev = await readSlots(target);
  const next = libraryNext(prev, coverId);
  await written(next, () => writeSlots(next));
  const name = libraryCover(libraryId)?.name ?? libraryId;
  land(prev, next, item ? { kind: "kept", name, item } : { kind: "picked", name });
}

/**
 * Brings the user's own art back: the cover kept behind a Plisto cover, or the art in the files.
 * Resolves false when the target already shows its own art.
 */
export async function applyOwnArt(target: CoverTarget): Promise<boolean> {
  const prev = await readSlots(target);
  const next = ownArtNext(prev);
  if (!changes(prev, next)) return false;
  await written(next, () => writeSlots(next));
  land(prev, next, { kind: "artBack" });
  return true;
}

/** Clears the binding: the item falls back to its automatic cover, or to none. */
export async function applyClear(target: CoverTarget): Promise<void> {
  const prev = await readSlots(target);
  const next: CoverSlot[] = [{ target, coverId: null, keptArtId: null }];
  await written(next, () => writeSlots(next));
  land(prev, next, { kind: "cleared" });
}
