/*
 * The pinned boxes store: every box and every item across them, read once at boot and reloaded after each
 * write, like the playlists store. A failed read keeps the rows already held and never reads as "no
 * boxes", so a layout is never stripped on a bad launch. Reorder is the one optimistic path. Writes
 * refuse until the first read has landed, since rows that only look empty would be acted on.
 */

// -- Library Imports --
import { useMemo } from "react";
import { create } from "zustand";
import { useShallow } from "zustand/react/shallow";

// -- IPC Imports --
import {
  addPinAlbums as ipcAddPinAlbums,
  addPinTracks as ipcAddPinTracks,
  addPlaylistToPin as ipcAddPlaylistToPin,
  createPin as ipcCreatePin,
  createPinFromPlaylist as ipcCreatePinFromPlaylist,
  deletePin as ipcDeletePin,
  listPins as ipcListPins,
  notReadyError,
  removePinItems as ipcRemovePinItems,
  renamePin as ipcRenamePin,
  reorderPin as ipcReorderPin,
  restorePinItems as ipcRestorePinItems,
} from "../../lib/ipc";

// -- State Imports --
import { createProjectionLoader } from "../projectionLoad";

// -- Type Imports --
import type { PinCopyResult, PinItemRow, PinRow } from "../../types";

interface PinsStore {
  pins: PinRow[];
  items: PinItemRow[];
  /** True once a read has landed; `stalled` is true while the first read is outstanding past the threshold. */
  ready: boolean;
  stalled: boolean;

  load: () => Promise<void>;
  create: (label: string, mode: PinRow["mode"]) => Promise<PinRow>;
  createFromPlaylist: (label: string, mode: PinRow["mode"], playlistId: number) => Promise<PinRow>;
  rename: (pinId: number, label: string) => Promise<void>;
  remove: (pinId: number) => Promise<void>;
  addTracks: (pinId: number, trackIds: number[]) => Promise<number[]>;
  addAlbums: (pinId: number, albumIds: number[]) => Promise<number[]>;
  addPlaylist: (pinId: number, playlistId: number) => Promise<PinCopyResult>;
  removeItems: (itemIds: number[]) => Promise<PinItemRow[]>;
  restoreItems: (rows: PinItemRow[]) => Promise<void>;
  reorder: (pinId: number, orderedItemIds: number[]) => void;
}

export const usePinsStore = create<PinsStore>((set, get) => ({
  pins: [],
  items: [],
  ready: false,
  stalled: false,

  // Before the first read lands this only starts it (or joins it). A later reload that fails keeps the rows.
  load: async () => {
    const landed = await pinsLoader.load();
    if (!landed && pinsLoader.isReady()) console.warn("Pinned boxes failed to load; keeping the current rows.");
  },

  create: async (label, mode) => {
    if (!get().ready) throw notReadyError();
    const row = await ipcCreatePin(label, mode);
    await get().load();
    return row;
  },

  createFromPlaylist: async (label, mode, playlistId) => {
    if (!get().ready) throw notReadyError();
    const row = await ipcCreatePinFromPlaylist(label, mode, playlistId);
    await get().load();
    return row;
  },

  rename: async (pinId, label) => {
    if (!get().ready) throw notReadyError();
    await ipcRenamePin(pinId, label);
    await get().load();
  },

  remove: async (pinId) => {
    if (!get().ready) throw notReadyError();
    await ipcDeletePin(pinId);
    // The row is gone whatever the reload does: a layout must never see it as still there.
    set((state) => ({
      pins: state.pins.filter((pin) => pin.id !== pinId),
      items: state.items.filter((row) => row.pin_id !== pinId),
    }));
    await get().load();
  },

  addTracks: async (pinId, trackIds) => {
    if (!get().ready) throw notReadyError();
    const ids = await ipcAddPinTracks(pinId, trackIds);
    await get().load();
    return ids;
  },

  addAlbums: async (pinId, albumIds) => {
    if (!get().ready) throw notReadyError();
    const ids = await ipcAddPinAlbums(pinId, albumIds);
    await get().load();
    return ids;
  },

  addPlaylist: async (pinId, playlistId) => {
    if (!get().ready) throw notReadyError();
    const result = await ipcAddPlaylistToPin(pinId, playlistId);
    await get().load();
    return result;
  },

  removeItems: async (itemIds) => {
    if (!get().ready) throw notReadyError();
    const rows = await ipcRemovePinItems(itemIds);
    await get().load();
    return rows;
  },

  restoreItems: async (rows) => {
    if (!get().ready) throw notReadyError();
    await ipcRestorePinItems(rows);
    await get().load();
  },

  // Optimistic: renumber the box's items to the new order at once, then persist. A failed write reloads
  // from truth to drop the optimistic order.
  reorder: (pinId, orderedItemIds) => {
    if (!get().ready) return;
    const position = new Map(orderedItemIds.map((id, i) => [id, i + 1]));
    set((s) => ({
      items: s.items.map((row) =>
        row.pin_id === pinId && position.has(row.id) ? { ...row, position: position.get(row.id) ?? row.position } : row,
      ),
    }));
    ipcReorderPin(pinId, orderedItemIds).catch(() => {
      void get().load();
    });
  },
}));

/**
 * The pins read: boot starts it, and every later load joins or follows it.
 */
export const pinsLoader = createProjectionLoader({
  name: "pins",
  read: () => ipcListPins(),
  apply: ([pins, items]) => usePinsStore.setState({ pins, items }),
  onFlags: ({ ready, stalled }) => usePinsStore.setState({ ready, stalled }),
});

// -- Selectors (narrow: each returns one primitive or one shallow-stable reference) --

export const usePins = (): PinRow[] => usePinsStore(useShallow((s) => s.pins));

/** Whether the first read has landed: a layout may drop an instance with no row only once it has. */
export const usePinsReady = (): boolean => usePinsStore((s) => s.ready);

/** One box by id, or undefined when it is not loaded or gone. */
export const usePin = (id: number | null): PinRow | undefined =>
  usePinsStore((s) => (id == null ? undefined : s.pins.find((pin) => pin.id === id)));

/** One box's items in (position, id) order. */
export const usePinItems = (pinId: number | null): PinItemRow[] => {
  const items = usePinsStore(useShallow((s) => s.items));
  return useMemo(
    () =>
      pinId == null
        ? []
        : items.filter((row) => row.pin_id === pinId).sort((a, b) => a.position - b.position || a.id - b.id),
    [items, pinId],
  );
};

/** How many items a box holds, from the loaded rows. */
export const usePinItemCount = (pinId: number): number =>
  usePinsStore((s) => s.items.reduce((n, row) => (row.pin_id === pinId ? n + 1 : n), 0));
