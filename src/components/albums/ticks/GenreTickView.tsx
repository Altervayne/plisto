// -- Framework Imports --
import { useRef } from "react";

// -- Component Imports --
import { ScrollArea } from "../../common/ScrollArea/ScrollArea";
import { TickBar } from "./TickBar";
import { TickRows } from "./TickRows";

// -- Hook Imports --
import { useTickKeys } from "./useTickKeys";

// -- State Imports --
import { useGenreTickStore } from "../../../state/organize/genreTickStore";
import { useAlbumTracks, useGenres } from "../../../state/organize/store";

// -- Type Imports --
import type { AlbumRow } from "../../../types";

// -- Style Imports --
import styles from "./GenreTickView.module.css";

/**
 * An album's track list taking one tick per row for the open genre, under a bar that stays in view. It
 * stands in for the scrolling content of the full pane and of the drawer, while this album holds the
 * draft.
 */
export function GenreTickView({ album, inDrawer = false }: { album: AlbumRow; inDrawer?: boolean }) {
  const rootRef = useRef<HTMLDivElement>(null);
  const draft = useGenreTickStore((s) => s.draft);
  const tracks = useAlbumTracks(album.id);
  const genres = useGenres();
  useTickKeys(rootRef, tracks);

  if (!draft || draft.albumId !== album.id) return null;

  const names = new Map(genres.map((g) => [g.id, g.name]));
  for (const [key, name] of Object.entries(draft.names)) names.set(Number(key), name);
  const nameOf = (key: number): string => names.get(key) ?? "";

  return (
    <div ref={rootRef} className={`${styles.view} ${inDrawer ? styles.inDrawer : ""}`}>
      <TickBar album={album} draft={draft} tracks={tracks} genres={genres} nameOf={nameOf} />
      <ScrollArea className={styles.rows} edgeFade>
        <TickRows draft={draft} tracks={tracks} nameOf={nameOf} />
      </ScrollArea>
    </div>
  );
}
