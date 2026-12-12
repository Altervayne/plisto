// -- Utils Imports --
import { resetAutoCovers } from "../../components/covers/library/autoCoverEpoch";
import { invalidateAlbumCover } from "../../components/albums/albumCoverBatch";
import { invalidateAllTrackCovers, invalidateTrackCover } from "../../components/covers/trackCoverBatch";
import { reportLibraryChange } from "../plugins/libraryWatch";

// -- State Imports --
import { useOrganizeStore } from "../organize/store";
import { usePlaylistsStore } from "../playlists/store";

// -- Type Imports --
import type { CoverTarget } from "../../types";
import type { CoverSlot } from "./coverBinding";

/** Drops every cached read of a bound target, so each surface showing it reads the new cover. */
function refreshCoverTarget(target: CoverTarget): void {
  switch (target.kind) {
    case "album":
      invalidateAlbumCover(target.id);
      invalidateAllTrackCovers();
      void useOrganizeStore.getState().loadOrganization();
      reportLibraryChange({ track_ids: null, albums: true, playlists: false });
      return;
    case "playlist":
      void usePlaylistsStore.getState().load();
      reportLibraryChange({ track_ids: null, albums: false, playlists: true });
      return;
    case "tracks":
      target.ids.forEach(invalidateTrackCover);
      reportLibraryChange({ track_ids: target.ids, albums: false, playlists: false });
      return;
    case "folder":
      invalidateAllTrackCovers();
      reportLibraryChange({ track_ids: null, albums: true, playlists: false });
  }
}

/**
 * Refreshes every surface after a cover change. A member track can wear its album's cover, so every
 * cached cover is reread, not only the targets'.
 */
export function refreshCoverSlots(slots: readonly CoverSlot[]): void {
  for (const slot of slots) refreshCoverTarget(slot.target);
  resetAutoCovers();
}
