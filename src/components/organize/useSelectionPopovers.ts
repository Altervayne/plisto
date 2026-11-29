/*
 * Which of the selection bar's popovers is open: the album picker, the playlist picker or the rate popover.
 * At most one shows; toggling one closes the other two.
 */

// -- Framework Imports --
import { useState } from "react";

export function useSelectionPopovers() {
  const [albumOpen, setAlbumOpen] = useState(false);
  const [playlistOpen, setPlaylistOpen] = useState(false);
  const [rateOpen, setRateOpen] = useState(false);

  const toggleAlbum = () => {
    setPlaylistOpen(false);
    setRateOpen(false);
    setAlbumOpen((open) => !open);
  };

  const togglePlaylist = () => {
    setAlbumOpen(false);
    setRateOpen(false);
    setPlaylistOpen((open) => !open);
  };

  const toggleRate = () => {
    setAlbumOpen(false);
    setPlaylistOpen(false);
    setRateOpen((open) => !open);
  };

  return {
    albumOpen,
    playlistOpen,
    rateOpen,
    toggleAlbum,
    togglePlaylist,
    toggleRate,
    closeAlbum: () => setAlbumOpen(false),
    closePlaylist: () => setPlaylistOpen(false),
    closeRate: () => setRateOpen(false),
  };
}
