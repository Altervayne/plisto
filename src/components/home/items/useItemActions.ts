// -- State Imports --
import { usePlayerActions, usePlayerEnabled } from "../../../state/player/store";
import {
  useRevealLibraryTrack,
  useSetLibraryFacets,
  useSetLibraryGone,
  useSetLibraryMissingMetadata,
  useSetLibrarySearch,
} from "../../../state/store";

// -- Utils Imports --
import { sourceForContainer } from "../../albums/playbackSource";

// -- Type Imports --
import type { PlayFrom } from "../../../types";
import type { HomeItem } from "./homeItem";
import type { NavTarget } from "../../shell/navVisibility";

/** What a click on a Home item does, and whether the items show a play disc. */
export interface ItemActions {
  /** True while the player is on: a click plays, and covers carry the play disc. */
  plays: boolean;
  /** Acts on an item; a gone item does nothing. A play is logged as from Home unless `from` says otherwise. */
  activate: (item: HomeItem, from?: PlayFrom) => void;
}

/** Opens All Tracks cleared of every narrowing, with one track revealed. */
export function useRevealInAllTracks(onNavigate: (target: NavTarget) => void): (trackId: number) => void {
  const setFacets = useSetLibraryFacets();
  const setSearch = useSetLibrarySearch();
  const setMissing = useSetLibraryMissingMetadata();
  const setGone = useSetLibraryGone();
  const reveal = useRevealLibraryTrack();
  return (trackId) => {
    setFacets([]);
    setSearch("");
    setMissing(false);
    setGone(false);
    onNavigate({ segment: "tracks" });
    reveal(trackId);
  };
}

/**
 * A Home item's click. With the player on, a track plays alone, an album plays as itself and a single
 * plays its track. With it off, an album or a single opens in the Collection with its drawer, and a
 * track opens All Tracks cleared of every narrowing and revealed.
 */
export function useItemActions(onNavigate: (target: NavTarget) => void): ItemActions {
  const plays = usePlayerEnabled();
  const { play } = usePlayerActions();
  const revealTrack = useRevealInAllTracks(onNavigate);

  const activate = (item: HomeItem, from: PlayFrom = { kind: "home" }) => {
    if (item.gone || item.trackIds.length === 0) return;
    if (plays) {
      const source =
        item.kind === "track"
          ? { kind: "single" as const, id: item.id, label: item.title }
          : sourceForContainer({ id: item.id, kind: item.kind, title: item.title }, item.title);
      play(item.trackIds, 0, source, undefined, from);
      return;
    }
    if (item.kind === "track") {
      revealTrack(item.id);
      return;
    }
    onNavigate({ segment: item.kind === "album" ? "albums" : "singles", drawer: item.id });
  };

  return { plays, activate };
}
