/*
 * The Lyrics workspace's own state: the search, the chip, the selected track and the saved row held in
 * place. It lives for one visit: a door lands with its track selected, its chip set (else off) and the search
 * cleared so the track is in the list, and leaving the destination resets it, so a visit with no door starts empty.
 * Nothing here is persisted.
 */

// -- Library Imports --
import { create } from "zustand";

// -- Type Imports --
import type { LyricsFilter } from "./listModel";

interface WorkspaceStore {
  query: string;
  filter: LyricsFilter | null;
  selectedId: number | null;
  // A track saved out of the active chip's kind. It keeps its row until the selection moves.
  heldId: number | null;
  // The last door request taken, so a request lands once however often the workspace mounts.
  appliedSeq: number;
  // The door request that landed this visit, 0 when none did. The list takes focus when it grows.
  landSeq: number;
  setQuery: (query: string) => void;
  toggleFilter: (filter: LyricsFilter) => void;
  select: (id: number | null) => void;
  holdSaved: (id: number) => void;
  arrive: (target: { trackId: number | null; filter: LyricsFilter | null; seq: number }) => void;
  reset: () => void;
}

const FRESH = { query: "", filter: null, selectedId: null, heldId: null, landSeq: 0 } as const;

export const useLyricsWorkspace = create<WorkspaceStore>((set, get) => ({
  ...FRESH,
  appliedSeq: 0,
  setQuery: (query) => set({ query }),
  toggleFilter: (filter) => set((s) => ({ filter: s.filter === filter ? null : filter })),
  // Moving to another track lets go of the held row; reselecting the held one keeps it.
  select: (id) => set((s) => ({ selectedId: id, heldId: id === s.heldId ? s.heldId : null })),
  holdSaved: (id) => set({ heldId: id }),
  // A door request lands on its track and chip with the search cleared, the chip off unless the door sets one. A seq already applied does nothing,
  // so applying twice is the same as once.
  arrive: (target) => {
    if (target.seq === get().appliedSeq) return;
    set({ ...FRESH, filter: target.filter, selectedId: target.trackId, appliedSeq: target.seq, landSeq: target.seq });
  },
  reset: () => set({ ...FRESH }),
}));

// -- Selectors --

export const useLyricsQuery = (): string => useLyricsWorkspace((s) => s.query);
export const useLyricsFilter = (): LyricsFilter | null => useLyricsWorkspace((s) => s.filter);
export const useLyricsSelectedId = (): number | null => useLyricsWorkspace((s) => s.selectedId);
export const useLyricsHeldId = (): number | null => useLyricsWorkspace((s) => s.heldId);
export const useLyricsLandSeq = (): number => useLyricsWorkspace((s) => s.landSeq);
