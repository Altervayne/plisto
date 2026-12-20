// -- Framework Imports --
import { useEffect, useRef, useState } from "react";

// -- State Imports --
import { useAlbums, useSingles } from "../../state/organize/store";

// -- IPC Imports --
import { albumCovers } from "../../lib/ipc";

// -- Utils Imports --
import { toSrc } from "../albums/albumCoverBatch";
import { coverPool, GALLERY_COLUMNS, GALLERY_ROWS, wallColumns, type PoolCover } from "./galleryPick";
import { gatherCovers } from "./galleryPool";

/**
 * The wall's columns, built each time the gallery starts from the covers already in the library and held
 * until the next start, so the fade-out still has a wall to show. Null until the first build lands; an
 * empty array means there is nothing to show and the gallery stays out.
 */
export function useGalleryCovers(starting: boolean): PoolCover[][] | null {
  const albums = useAlbums();
  const singles = useSingles();
  const idsRef = useRef<number[]>([]);
  idsRef.current = [...albums, ...singles].map((row) => row.id);
  const [columns, setColumns] = useState<PoolCover[][] | null>(null);

  useEffect(() => {
    if (!starting) return;
    let live = true;
    setColumns(null);
    void gatherCovers(
      {
        albumIds: idsRef.current,
        random: Math.random,
        fetchCovers: (ids) => albumCovers(ids, "grid"),
        srcOf: toSrc,
        cancelled: () => !live,
      },
      GALLERY_COLUMNS * GALLERY_ROWS,
    ).then((found) => {
      if (live) setColumns(wallColumns(coverPool(found), Math.random));
    });
    return () => {
      live = false;
    };
  }, [starting]);

  return columns;
}
