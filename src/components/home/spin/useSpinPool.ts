// -- Framework Imports --
import { useMemo } from "react";

// -- Library Imports --
import { useShallow } from "zustand/react/shallow";

// -- Unit Imports --
import { buildSpinPools } from "./spinPool";

// -- Hook Imports --
import { usePinLookup } from "../pinned/usePinEntries";

// -- State Imports --
import { useMembership, useOrganizeStore, useOrgReady } from "../../../state/organize/store";
import { usePlaylistsStore } from "../../../state/playlists/store";

// -- Type Imports --
import type { SpinPools } from "./spinPool";

// -- i18n Imports --
import { useT } from "../../../i18n";

/** The library's spin candidates by kind, and whether albums and playlists have both loaded. */
export function useSpinPool(): { pools: SpinPools; loaded: boolean } {
  const t = useT();
  const lookup = usePinLookup();
  const albums = useOrganizeStore(useShallow((s) => s.org.albums));
  const membership = useMembership();
  const orgReady = useOrgReady();
  const playlistsReady = usePlaylistsStore((s) => s.ready);
  const playlists = usePlaylistsStore(useShallow((s) => s.playlists));
  const slots = usePlaylistsStore(useShallow((s) => s.tracks));
  const albumEntries = usePlaylistsStore(useShallow((s) => s.albumEntries));
  const untitledAlbum = t((d) => d.albums.untitled);
  const untitledPlaylist = t((d) => d.playlists.untitled);

  const pools = useMemo(
    () =>
      buildSpinPools({
        albums,
        membership,
        trackById: lookup.trackById,
        albumIndex: lookup.albumIndex,
        playlists,
        slots,
        albumEntries,
        orgReady,
        untitledAlbum,
        untitledPlaylist,
      }),
    [albums, membership, lookup, playlists, slots, albumEntries, orgReady, untitledAlbum, untitledPlaylist],
  );
  return { pools, loaded: orgReady && playlistsReady };
}
