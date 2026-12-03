// -- Framework Imports --
import { useMemo } from "react";

// -- Library Imports --
import { useShallow } from "zustand/react/shallow";

// -- Unit Imports --
import { albumView, playlistView } from "./spotlightView";

// -- State Imports --
import { useAlbumIndex, useAlbumTracks, useOrganizeStore, useOrgReady } from "../../../state/organize/store";
import { usePlaylistExpansion } from "../../../state/playlists/expansion";
import { usePlaylistsStore } from "../../../state/playlists/store";

// -- Type Imports --
import type { SpotlightLibrary, SpotlightTarget } from "./spotlightTarget";
import type { SpotlightView } from "./spotlightView";

// -- i18n Imports --
import { useT } from "../../../i18n";

/** The loaded playlists and albums a Spotlight resolves against. Ready only once both have loaded. */
export function useSpotlightLibrary(): SpotlightLibrary {
  const playlistsReady = usePlaylistsStore((s) => s.ready);
  const orgReady = useOrgReady();
  const playlists = usePlaylistsStore(useShallow((s) => s.playlists));
  const slots = usePlaylistsStore(useShallow((s) => s.tracks));
  const entries = usePlaylistsStore(useShallow((s) => s.albumEntries));
  const albums = useOrganizeStore(useShallow((s) => s.org.albums));
  return useMemo(() => {
    const holding = new Set<number>();
    for (const slot of slots) holding.add(slot.playlist_id);
    for (const entry of entries) holding.add(entry.playlist_id);
    return {
      ready: playlistsReady && orgReady,
      playlists,
      albums,
      playlistHolds: (id: number) => holding.has(id),
    };
  }, [playlistsReady, orgReady, playlists, slots, entries, albums]);
}

/** A live or emptied target as the box draws it; null while pending or gone. */
export function useSpotlightView(target: SpotlightTarget): SpotlightView | null {
  const t = useT();
  const playlist =
    target.state !== "pending" && target.state !== "gone" && target.kind === "playlist" ? target.playlist : null;
  const album = target.state !== "pending" && target.state !== "gone" && target.kind === "album" ? target.album : null;
  const expansion = usePlaylistExpansion(playlist?.id ?? -1);
  const members = useAlbumTracks(album?.id ?? -1);
  const albumIndex = useAlbumIndex();
  const untitledPlaylist = t((d) => d.playlists.untitled);
  const untitledAlbum = t((d) => d.albums.untitled);
  if (playlist) return playlistView(playlist, expansion, albumIndex, untitledPlaylist, t);
  if (album) return albumView(album, members, untitledAlbum, t);
  return null;
}
