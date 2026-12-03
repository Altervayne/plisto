/*
 * Sleeve art for a deck: each item's cover srcs, requested together so album and track covers ride their
 * frame batches. A playlist with a bound cover reads it; one without reads a mosaic of its tracks' covers.
 * A failed read is a blank tile, never an error.
 */

// -- Library Imports --
import { convertFileSrc } from "@tauri-apps/api/core";

// -- IPC Imports --
import { playlistCover } from "../../../lib/ipc";

// -- Utils Imports --
import { requestAlbumCover } from "../../albums/albumCoverBatch";
import { requestTrackCover } from "../../covers/trackCoverBatch";

// -- Type Imports --
import type { SpinArtSource } from "./spinPool";

/** A sleeve's art: one cover, or the tiles of a mosaic. A null src is a blank tile. */
export interface SpinArt {
  mosaic: boolean;
  srcs: (string | null)[];
}

/** Wraps a cache path for the webview, degrading to the raw path outside the desktop shell. */
function toSrc(path: string): string {
  try {
    return convertFileSrc(path);
  } catch {
    return path;
  }
}

/** One item's art. */
export async function requestSpinArt(source: SpinArtSource): Promise<SpinArt> {
  if (source.kind === "album") return { mosaic: false, srcs: [await requestAlbumCover(source.id, "grid")] };
  if (source.kind === "playlist") {
    const ref = await playlistCover(source.id, "grid").catch(() => null);
    return { mosaic: false, srcs: [ref ? toSrc(ref.path) : null] };
  }
  const srcs = await Promise.all(
    source.tiles.map((tile) =>
      tile.kind === "album"
        ? requestAlbumCover(tile.id, "thumb")
        : requestTrackCover(tile.id, "thumb").catch(() => null),
    ),
  );
  return { mosaic: true, srcs };
}

/** The art for every item not already in `known`, keyed by item key. */
export async function requestDeckArt(
  items: readonly ({ key: string; art: SpinArtSource } | null)[],
  known: ReadonlyMap<string, SpinArt>,
): Promise<Map<string, SpinArt>> {
  const wanted = new Map<string, SpinArtSource>();
  for (const item of items) if (item && !known.has(item.key)) wanted.set(item.key, item.art);
  const entries = await Promise.all(
    [...wanted].map(async ([key, source]) => [key, await requestSpinArt(source)] as const),
  );
  return new Map(entries);
}
