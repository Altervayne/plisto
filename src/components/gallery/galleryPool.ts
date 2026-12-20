/*
 * Gathers the gallery's cover pool by asking for covers a chunk of albums at a time, in random order, and
 * stopping once enough of the user's own have turned up or the cap is reached. The grid size is the
 * smallest that still fills a wall tile, so the webview holds small images and not full art.
 */

// -- Utils Imports --
import { isRealSource, shuffled, type PoolCover } from "./galleryPick";

// -- Type Imports --
import type { AlbumCoverEntry } from "../../types";

/** Albums asked about per call, and the most albums asked about per start. */
const CHUNK = 24;
const CAP = 480;

export interface PoolSource {
  /** The album and single ids to draw from. */
  albumIds: number[];
  random: () => number;
  /** Resolves one chunk of albums' covers at the grid size. */
  fetchCovers: (ids: number[]) => Promise<AlbumCoverEntry[]>;
  /** Wraps a cache path for the webview. */
  srcOf: (path: string) => string;
  /** True once the caller no longer wants the answer. */
  cancelled: () => boolean;
}

/** The covers found for `want` real ones or the cap, whichever comes first. A failed chunk is skipped. */
export async function gatherCovers(source: PoolSource, want: number): Promise<PoolCover[]> {
  const order = shuffled(source.albumIds, source.random).slice(0, CAP);
  const found: PoolCover[] = [];
  let real = 0;
  for (let at = 0; at < order.length && real < want; at += CHUNK) {
    if (source.cancelled()) return [];
    const ids = order.slice(at, at + CHUNK);
    let entries: AlbumCoverEntry[];
    try {
      entries = await source.fetchCovers(ids);
    } catch {
      continue;
    }
    for (const entry of entries) {
      if (!entry.cover) continue;
      const isReal = isRealSource(entry.cover.source);
      if (isReal) real++;
      found.push({ albumId: entry.album_id, src: source.srcOf(entry.cover.path), real: isReal });
    }
  }
  return source.cancelled() ? [] : found;
}
