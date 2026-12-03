// -- Framework Imports --
import { useMemo } from "react";

// -- Library Imports --
import { useShallow } from "zustand/react/shallow";

// -- Unit Imports --
import { buildPinLookup, resolvePinItems } from "./pinItems";

// -- State Imports --
import { useOrganizeStore, useMembership } from "../../../state/organize/store";
import { usePinItems } from "../../../state/pins/store";
import { useTracks } from "../../../state/store";

// -- Type Imports --
import type { PinEntry, PinLookup } from "./pinItems";
import type { AlbumRow, AlbumTrackRow, TrackRow } from "../../../types";

// -- i18n Imports --
import { useT } from "../../../i18n";

// One lookup serves every pinned box on screen: it rebuilds only when a source array changes.
let memo: { tracks: TrackRow[]; albums: AlbumRow[]; membership: AlbumTrackRow[]; lookup: PinLookup } | null = null;

/** The library indexes pinned items resolve against, shared by every box. */
export function usePinLookup(): PinLookup {
  const tracks = useTracks();
  const albums = useOrganizeStore(useShallow((s) => s.org.albums));
  const membership = useMembership();
  return useMemo(() => {
    if (memo && memo.tracks === tracks && memo.albums === albums && memo.membership === membership) return memo.lookup;
    const lookup = buildPinLookup(tracks, albums, membership);
    memo = { tracks, albums, membership, lookup };
    return lookup;
  }, [tracks, albums, membership]);
}

/** A box's items resolved against the library, in the box's order. */
export function usePinEntries(pinId: number | null): PinEntry[] {
  const t = useT();
  const rows = usePinItems(pinId);
  const lookup = usePinLookup();
  const untitled = t((d) => d.albums.untitled);
  return useMemo(() => resolvePinItems(rows, lookup, untitled), [rows, lookup, untitled]);
}
