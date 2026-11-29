/*
 * The Favourites list and an open playlist never show together. Each open path closes the other pane in
 * the same update, so no frame shows the wrong page.
 */

// -- Type Imports --
import type { Dispatch, SetStateAction } from "react";

/** Wraps the open-playlist setter: opening a playlist closes Favourites in the same batch. */
export function playlistOpener(
  setPlaylistId: Dispatch<SetStateAction<number | null>>,
  closeFavourites: () => void,
): Dispatch<SetStateAction<number | null>> {
  return (next) => {
    if (typeof next === "number") closeFavourites();
    setPlaylistId(next);
  };
}

/** Whether Favourites just opened over an open playlist, which must close with it. */
export function favouritesOpenedOverPlaylist(
  wasOpen: boolean,
  isOpen: boolean,
  playlistId: number | null,
): boolean {
  return isOpen && !wasOpen && playlistId != null;
}
