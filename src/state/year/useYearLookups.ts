/*
 * Names for the ids a review carries. A review holds album and track ids only; these resolve them
 * against the library the app already holds, so the page never asks the backend for titles.
 */

// -- Framework Imports --
import { useMemo } from "react";

// -- State Imports --
import { useAlbums, useSingles } from "../organize/store";
import { useTracks } from "../store";

// -- Type Imports --
import type { AlbumRow, TrackRow } from "../../types";

/** Album and track lookups over the live library. An id that is gone resolves to undefined. */
export interface YearLookups {
  album: (id: number) => AlbumRow | undefined;
  track: (id: number) => TrackRow | undefined;
}

export function useYearLookups(): YearLookups {
  const albums = useAlbums();
  const singles = useSingles();
  const tracks = useTracks();
  const albumById = useMemo(() => new Map([...albums, ...singles].map((a) => [a.id, a] as const)), [albums, singles]);
  const trackById = useMemo(() => new Map(tracks.map((t) => [t.id, t] as const)), [tracks]);
  return useMemo(
    () => ({ album: (id) => albumById.get(id), track: (id) => trackById.get(id) }),
    [albumById, trackById],
  );
}
