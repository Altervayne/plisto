/*
 * The records Play has wiped clean on the Browse shelf. A wipe lasts the visit it happened in. The next
 * visit keeps only the record still loaded in the player: a play that was counted is clean from the play
 * log itself, and one stopped before it counted gets its dust back.
 */

// -- Library Imports --
import { create } from "zustand";

/** The wipes a new visit keeps: only the record still loaded in the player. */
export function settleSweeps(swept: ReadonlySet<number>, playingAlbumId: number | null): Set<number> {
  return playingAlbumId != null && swept.has(playingAlbumId) ? new Set([playingAlbumId]) : new Set();
}

interface DustSweepStore {
  swept: ReadonlySet<number>;
  wipe: (albumId: number) => void;
  /** Starts a visit: drops every wipe but the loaded record's. */
  settle: (playingAlbumId: number | null) => void;
}

export const useDustSweepStore = create<DustSweepStore>((set) => ({
  swept: new Set(),
  wipe: (albumId) =>
    set((s) => (s.swept.has(albumId) ? s : { swept: new Set(s.swept).add(albumId) })),
  settle: (playingAlbumId) => set((s) => ({ swept: settleSweeps(s.swept, playingAlbumId) })),
}));
