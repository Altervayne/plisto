// -- State Imports --
import {
  useRevealLibraryTrack,
  useSetLibraryFacets,
  useSetLibraryGone,
  useSetLibraryMissingMetadata,
  useSetLibrarySearch,
} from "../../state/store";
import { usePlayerActions } from "../../state/player/store";
import { announceAfterBlock } from "../../state/player/queueToast";
import { openLyrics, openPluginHub, useOpenAlbumTwins, useOpenDuplicates, useOpenSettings } from "../../state/shell/store";

// -- Utils Imports --
import { sourceForContainer } from "../albums/playbackSource";
import { destinationTarget } from "./finderDestinations";

// -- Type Imports --
import type { FinderEntry, SettingFinderEntry } from "./finderIndex";
import type { NavTarget } from "../shell/navVisibility";
import type { GridFacet } from "../tracks/trackFacets";
import type { SettingsTarget } from "../settings/settingsTarget";
import type { PlaybackSource, PlayFrom } from "../../types";

// -- i18n Imports --
import { useT } from "../../i18n";

// Where a play from the finder came from, for the play log.
const FINDER_FROM: PlayFrom = { kind: "finder" };

/** The shell's navigation, handed in because the open panes live in the shell's own state. */
export interface FinderNav {
  go: (target: NavTarget) => void;
  openAlbum: (albumId: number) => void;
  openSingle: (albumId: number) => void;
  openPlaylist: (playlistId: number) => void;
  openPlugin: (pluginId: string, route: string | null) => void;
}

/** Where a Settings result goes: a hub row opens its plugin's panel too, anything else lands on its target. */
export function openSetting(
  entry: SettingFinderEntry,
  go: { openSettings: (opts: { target: SettingsTarget }) => void; openPluginHub: (id: string) => void },
): void {
  if (entry.variant === "hub" && entry.pluginId) go.openPluginHub(entry.pluginId);
  else go.openSettings({ target: entry.id as SettingsTarget });
}

/** What the finder can do with an entry: go to it, play it, or queue it. */
export interface FinderActions {
  open: (entry: FinderEntry) => void;
  play: (entry: FinderEntry) => void;
  playNext: (entry: FinderEntry) => void;
  enqueue: (entry: FinderEntry) => void;
  editLyrics: (entry: FinderEntry) => void;
  showAllTracks: (query: string) => void;
}

/** Whether an entry plays: tracks and the containers that hold an ordered track list. */
export function isPlayable(entry: FinderEntry): boolean {
  return (
    entry.kind === "track" ||
    entry.kind === "album" ||
    entry.kind === "single" ||
    entry.kind === "playlist"
  );
}

/**
 * The finder's actions over the shell's navigation. A jump into All Tracks clears its search and every
 * narrowing first, so the view shows exactly what the entry stands for.
 */
export function useFinderActions(nav: FinderNav): FinderActions {
  const setFacets = useSetLibraryFacets();
  const setSearch = useSetLibrarySearch();
  const setMissing = useSetLibraryMissingMetadata();
  const setGone = useSetLibraryGone();
  const reveal = useRevealLibraryTrack();
  const { play, addToQueue, playNext } = usePlayerActions();
  const openDuplicates = useOpenDuplicates();
  const openAlbumTwins = useOpenAlbumTwins();
  const openSettings = useOpenSettings();
  const t = useT();

  const allTracks = (facets: GridFacet[], search = "") => {
    setFacets(facets);
    setSearch(search);
    setMissing(false);
    setGone(false);
    nav.go({ segment: "tracks" });
  };

  // The same tags a play carries from the entry's own surface: an album or playlist names itself, a
  // single names the Singles wall, and a lone track plays as a one-off.
  const sourceOf = (entry: FinderEntry): PlaybackSource | null => {
    switch (entry.kind) {
      case "album":
      case "single":
        return sourceForContainer(
          { id: entry.id, kind: entry.kind, title: entry.label },
          t((d) => d.albums.untitled),
        );
      case "playlist":
        return { kind: "playlist", id: entry.id, label: entry.label };
      case "track":
        return { kind: "single", id: entry.id, label: entry.label };
      default:
        return null;
    }
  };

  const open = (entry: FinderEntry) => {
    switch (entry.kind) {
      case "album":
        nav.openAlbum(entry.id);
        break;
      case "single":
        nav.openSingle(entry.id);
        break;
      case "playlist":
        nav.openPlaylist(entry.id);
        break;
      case "artist": {
        // A name only ever seen as an album artist has no track-artist chip to match, so it filters on
        // the album-artist facet. Every spelling goes in, so no variant drops out.
        const albumOnly = entry.role === "album";
        const spellings = albumOnly ? entry.albumSpellings : entry.trackSpellings;
        const facet = albumOnly ? "album_artist" : "artist";
        allTracks(spellings.map((value) => ({ facet, value })));
        break;
      }
      case "genre":
        allTracks([{ facet: "genre", value: entry.label }]);
        break;
      case "track":
        allTracks([]);
        reveal(entry.id);
        break;
      case "destination":
        // The review sheets open over wherever the finder was summoned.
        if (entry.id === "duplicates") openDuplicates();
        else if (entry.id === "albumTwins") openAlbumTwins();
        else nav.go(destinationTarget(entry.id));
        break;
      case "plugin":
        nav.openPlugin(entry.pluginId, entry.route);
        break;
      case "setting":
        openSetting(entry, { openSettings, openPluginHub });
        break;
    }
  };

  // Only a container carries blocks; an entry that does not has none to send.
  const blocksOf = (entry: FinderEntry) => ("blocks" in entry ? entry.blocks : undefined);

  return {
    open,
    play: (entry) => {
      const source = sourceOf(entry);
      if (source && entry.trackIds.length > 0) play(entry.trackIds, 0, source, blocksOf(entry), FINDER_FROM);
    },
    playNext: (entry) => {
      const source = sourceOf(entry);
      if (source && entry.trackIds.length > 0) {
        announceAfterBlock(playNext(entry.trackIds, source, blocksOf(entry), FINDER_FROM));
      }
    },
    enqueue: (entry) => {
      const source = sourceOf(entry);
      if (source && entry.trackIds.length > 0) addToQueue(entry.trackIds, source, blocksOf(entry), FINDER_FROM);
    },
    // Only a track has lyrics of its own to edit.
    editLyrics: (entry) => {
      if (entry.kind === "track") openLyrics(entry.id);
    },
    showAllTracks: (query) => allTracks([], query),
  };
}
