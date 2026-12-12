/*
 * The cover picker's state: the item it is open on, and the two lists the library remembers across
 * sessions, favourites and recently used. The lists live in the settings kv under their own keys and are
 * read when the picker opens; a failed write never reaches the UI. Closing keeps the lists in memory.
 */

// -- Library Imports --
import { create } from "zustand";

// -- IPC Imports --
import { getSetting, setSetting } from "../../lib/ipc";

// -- Utils Imports --
import { LIBRARY_COVERS } from "../../components/covers/library/registry";
import { parseIdList, pushRecentCover, RECENT_LIMIT, toggleFavourite as toggled } from "../../components/covers/picker/pickerModel";

export const FAVOURITES_KEY = "cover_library_favourites";
export const RECENT_KEY = "cover_library_recent";

/** What the picker sets a cover for. `tracks` is a selection of album tracks, counted by `count`. */
export type PickerKind = "album" | "single" | "playlist" | "track" | "folder" | "tracks";

export interface PickerTarget {
  kind: PickerKind;
  /** The album, playlist or track id, or a folded folder path. */
  id: number | string;
  title: string;
  /** The artist, or the track count of a folder. */
  subtitle: string;
  /** The selection size of a `tracks` target. */
  count?: number;
  /** The tracks of a `tracks` target. */
  trackIds?: number[];
}

interface PickerStore {
  target: PickerTarget | null;
  favourites: string[];
  recents: string[];
  open: (target: PickerTarget) => void;
  close: () => void;
  toggleFavourite: (id: string) => void;
  rememberRecent: (id: string) => void;
}

const known = new Set(LIBRARY_COVERS.map((c) => c.id));
const isKnown = (id: string) => known.has(id);

function persist(key: string, ids: string[]): void {
  void setSetting(key, JSON.stringify(ids)).catch(() => {});
}

export const usePickerStore = create<PickerStore>((set, get) => ({
  target: null,
  favourites: [],
  recents: [],

  open: (target) => {
    set({ target });
    // The lists are read on every open so a second window's edits are not overwritten. A failed read
    // keeps what memory holds.
    void Promise.all([getSetting(FAVOURITES_KEY), getSetting(RECENT_KEY)])
      .then(([fav, recent]) => {
        if (get().target !== target) return;
        set({ favourites: parseIdList(fav, isKnown), recents: parseIdList(recent, isKnown, RECENT_LIMIT) });
      })
      .catch(() => {});
  },

  close: () => set({ target: null }),

  toggleFavourite: (id) => {
    const favourites = toggled(get().favourites, id);
    set({ favourites });
    persist(FAVOURITES_KEY, favourites);
  },

  rememberRecent: (id) => {
    const recents = pushRecentCover(get().recents, id);
    set({ recents });
    persist(RECENT_KEY, recents);
  },
}));

/** Opens the cover picker for an item. */
export function openCoverPicker(target: PickerTarget): void {
  usePickerStore.getState().open(target);
}

// A dev console hook so the picker can be tried before its menus exist; absent from a release build.
if (import.meta.env.DEV) {
  (window as unknown as { openCoverPicker: typeof openCoverPicker }).openCoverPicker = openCoverPicker;
}
