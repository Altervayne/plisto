// -- Framework Imports --
import { useMemo } from "react";

// -- Component Imports --
import { BrowseToolbar } from "./BrowseToolbar";
import { BrowseStage } from "./BrowseStage";

// -- State Imports --
import {
  ALL_KINDS,
  useBrowseFocusId,
  useBrowseGroupBy,
  useBrowseKinds,
  useFocusBrowse,
  useSetBrowseGroupBy,
  useToggleBrowseKind,
} from "../../../state/collection/store";
import { useGenres, useMembership } from "../../../state/organize/store";
import { useAlbumDust } from "../../../state/collection/useAlbumDust";

// -- Utils Imports --
import { browseOrder } from "./browseOrder";
import { dustNote } from "./dust/dustNote";

// -- Type Imports --
import type { AlbumRow } from "../../../types";

// -- i18n Imports --
import { useLocale, useT } from "../../../i18n";

/**
 * The Browse segment: the shelf over every album and single, ordered by the chips and the grouping held
 * in the Collection store, which also keeps the focus. Sleeves gather dust here, and a dusty focused
 * record says since when it has gone unplayed.
 */
export function BrowseView({
  albums,
  singles,
  onOpenPlayer,
  onBackToBrowse,
}: {
  albums: AlbumRow[];
  singles: AlbumRow[];
  onOpenPlayer: () => void;
  /** Brings Browse back after Escape cancels a flight that already reached the Player. */
  onBackToBrowse: () => void;
}) {
  const t = useT();
  const locale = useLocale();
  const { dust, dustySince, now: dustNow } = useAlbumDust();
  const membership = useMembership();
  const genres = useGenres();
  const groupBy = useBrowseGroupBy();
  const setGroupBy = useSetBrowseGroupBy();
  const storedKinds = useBrowseKinds();
  const toggleKind = useToggleBrowseKind();
  const focusId = useBrowseFocusId();
  const focusBrowse = useFocusBrowse();

  // The chips filter only while both kinds exist; with one kind there is nothing to filter.
  const both = albums.length > 0 && singles.length > 0;
  const kinds = both ? storedKinds : ALL_KINDS;
  const records = useMemo(() => [...albums, ...singles], [albums, singles]);
  const { order, nowYear } = useMemo(() => {
    const now = Date.now() / 1000;
    return {
      order: browseOrder({ albums: records, membership, genres, by: groupBy, kinds, now }),
      nowYear: new Date(now * 1000).getUTCFullYear(),
    };
  }, [records, membership, genres, groupBy, kinds]);

  return (
    <BrowseStage
      order={order}
      nowYear={nowYear}
      focusId={focusId}
      onFocusId={focusBrowse}
      filed={groupBy === "genre"}
      dust={dust}
      infoNote={(album) => {
        const since = dustySince(album);
        return since == null ? null : dustNote(since, dustNow, locale, t);
      }}
      onOpenPlayer={onOpenPlayer}
      onBackToBrowse={onBackToBrowse}
      toolbar={(readout) => (
        <BrowseToolbar
          kinds={kinds}
          counts={{ albums: albums.length, singles: singles.length }}
          groupBy={groupBy}
          readout={readout}
          onToggleKind={toggleKind}
          onGroupBy={setGroupBy}
        />
      )}
    />
  );
}
