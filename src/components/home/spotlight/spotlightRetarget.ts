/*
 * Spotlights across an album merge: every Spotlight in a saved layout that follows a merged-away twin is
 * pointed at the keeper, and an undo points it back. Works on the stored layout string itself, so every
 * other entry is written back exactly as it was read. Pure.
 */

// -- Unit Imports --
import { sameTarget, spotlightConfig } from "./spotlightTarget";

// -- Type Imports --
import type { SpotlightConfig } from "./spotlightTarget";
import type { AlbumMergeReceipt } from "../../../types";

/** One twin a merge removed, with the keeper that took its place. Each side carries its creation stamp. */
export interface MergedAlbum {
  twinId: number;
  twinStamp: number;
  keeperId: number;
  keeperStamp: number;
}

/** One Spotlight a merge rewrote: its config before and after. */
export interface SpotlightRetarget {
  boxId: string;
  before: SpotlightConfig;
  after: SpotlightConfig;
}

/** The twins a merge removed, paired with their keeper. A keeper whose stamp is unknown pairs with nothing. */
export function mergedAlbums(
  receipts: readonly AlbumMergeReceipt[],
  keeperStamp: (keeperId: number) => number | undefined,
): MergedAlbum[] {
  return receipts.flatMap((receipt) => {
    const stamp = keeperStamp(receipt.keeper_id);
    if (stamp === undefined) return [];
    return receipt.removed_albums.map((twin) => ({
      twinId: twin.id,
      twinStamp: twin.created_at,
      keeperId: receipt.keeper_id,
      keeperStamp: stamp,
    }));
  });
}

/** A stored layout's entries, or null when the string is not a layout. */
function entriesOf(json: string | undefined): unknown[] | null {
  if (!json) return null;
  try {
    const raw: unknown = JSON.parse(json);
    return Array.isArray(raw) ? raw : null;
  } catch {
    return null;
  }
}

/** A Spotlight entry's id and config, or null for any other entry. */
function spotlightEntry(entry: unknown): { boxId: string; config: SpotlightConfig } | null {
  if (typeof entry !== "object" || entry === null) return null;
  const fields = entry as Record<string, unknown>;
  if (fields.type !== "spotlight" || typeof fields.id !== "string") return null;
  const config = spotlightConfig(fields.config);
  return config ? { boxId: fields.id, config } : null;
}

/** Rewrites each Spotlight entry `next` returns a config for; null when none changed. */
function rewrite(
  json: string | undefined,
  next: (boxId: string, config: SpotlightConfig) => SpotlightConfig | null,
): { json: string; changes: SpotlightRetarget[] } | null {
  const entries = entriesOf(json);
  if (!entries) return null;
  const changes: SpotlightRetarget[] = [];
  const written = entries.map((entry) => {
    const spot = spotlightEntry(entry);
    const after = spot ? next(spot.boxId, spot.config) : null;
    if (!spot || !after) return entry;
    changes.push({ boxId: spot.boxId, before: spot.config, after });
    return { ...(entry as Record<string, unknown>), config: after };
  });
  return changes.length > 0 ? { json: JSON.stringify(written), changes } : null;
}

/**
 * Points every Spotlight that follows a merged twin at its keeper. Only a config whose stamp is the
 * twin's moves: one that already read as gone stays gone. Null when no Spotlight follows a twin.
 */
export function retargetSpotlights(
  json: string | undefined,
  merged: readonly MergedAlbum[],
): { json: string; changes: SpotlightRetarget[] } | null {
  return rewrite(json, (_, config) => {
    if (config.kind !== "album") return null;
    const twin = merged.find((m) => m.twinId === config.id && m.twinStamp === config.stamp);
    return twin ? { ...config, id: twin.keeperId, stamp: twin.keeperStamp } : null;
  });
}

/**
 * Puts each rewritten Spotlight back on its twin, only where it still follows the keeper it was given: a
 * box changed or removed since keeps what it has. Null when nothing is put back.
 */
export function revertSpotlights(json: string | undefined, changes: readonly SpotlightRetarget[]): string | null {
  return (
    rewrite(json, (boxId, config) => {
      const change = changes.find((c) => c.boxId === boxId);
      return change && sameTarget(config, change.after) ? change.before : null;
    })?.json ?? null
  );
}
