/*
 * The tick view's draft session: one album at a time, begun from a genre pill, patched by the ticks, and
 * either saved in one write or discarded. Leaving with changes holds the move until the user answers.
 */

// -- Library Imports --
import { create } from "zustand";

// -- State Imports --
import { useOrganizeStore } from "./store";

// -- Unit Imports --
import { addName, changedRows, openTab, pruneGenres, savePayload, startDraft } from "./genreTicks";
import { registerLeaveHold } from "./tickLeave";

// -- IPC Imports --
import { isStaleProposal } from "../../lib/ipc";

// -- Type Imports --
import type { GenreKey, TickDraft } from "./genreTicks";

interface TickStore {
  draft: TickDraft | null;
  // The move held back while the view asks about unsaved ticks; `asking` covers Cancel and Escape too.
  asking: boolean;
  pending: (() => void) | null;
  saving: boolean;
  failed: "stale" | "other" | null;
  // The history entry of the last save, while its notice shows.
  saved: object | null;

  begin: (albumId: number, key: GenreKey) => void;
  beginName: (albumId: number, name: string) => void;
  patch: (next: (draft: TickDraft) => TickDraft) => void;
  cancel: () => void;
  stay: () => void;
  discard: () => void;
  save: () => Promise<void>;
  clearSaved: () => void;
}

const membersOf = (albumId: number) =>
  useOrganizeStore.getState().org.membership.filter((r) => r.album_id === albumId);

const closed = { draft: null, asking: false, pending: null, saving: false, failed: null };

export const useGenreTickStore = create<TickStore>((set, get) => ({
  ...closed,
  saved: null,

  begin: (albumId, key) => set({ ...closed, draft: startDraft(albumId, membersOf(albumId), key) }),

  beginName: (albumId, name) => {
    const draft = startDraft(albumId, membersOf(albumId), -1);
    set({ ...closed, draft: addName({ ...draft, tabs: draft.tabs.filter((k) => k >= 0) }, name) });
  },

  patch: (next) => {
    const { draft, saving } = get();
    if (draft && !saving) set({ draft: next(draft), failed: null });
  },

  cancel: () => {
    const { draft } = get();
    if (!draft) return;
    if (changedRows(draft, membersOf(draft.albumId)).length > 0) set({ asking: true, pending: null });
    else set(closed);
  },

  stay: () => set({ asking: false, pending: null }),

  discard: () => {
    const { pending } = get();
    set(closed);
    pending?.();
  },

  save: async () => {
    const { draft, saving, pending } = get();
    if (!draft || saving) return;
    const { tracks, newGenres } = savePayload(draft, membersOf(draft.albumId));
    if (tracks.length === 0) return;
    set({ saving: true, asking: false, pending: null, failed: null });
    try {
      const entry = await useOrganizeStore.getState().saveAlbumGenres(draft.albumId, tracks, newGenres);
      set({ ...closed, saved: entry });
      pending?.();
    } catch (e) {
      // Nothing was written: read the library again and keep the ticks over it.
      const org = useOrganizeStore.getState();
      await Promise.all([org.refreshOrganization(), org.loadGenres()]);
      const known = new Set(useOrganizeStore.getState().genres.map((g) => g.id));
      set((s) => ({
        draft: s.draft && pruneGenres(s.draft, known),
        saving: false,
        failed: isStaleProposal(e) ? "stale" : "other",
      }));
    }
  },

  clearSaved: () => set({ saved: null }),
}));

registerLeaveHold({
  hold: (proceed) => {
    const { draft } = useGenreTickStore.getState();
    if (!draft) return false;
    // A deleted album leaves no members, so nothing counts as changed and the draft goes.
    if (changedRows(draft, membersOf(draft.albumId)).length === 0) {
      useGenreTickStore.setState(closed);
      return false;
    }
    useGenreTickStore.setState({ asking: true, pending: proceed });
    return true;
  },
  drop: () => useGenreTickStore.setState(closed),
});

/** Makes a typed or picked genre the open tab of the draft in view. */
export const openGenreTab = (key: GenreKey): void =>
  useGenreTickStore.getState().patch((d) => openTab(d, key));

export const addGenreName = (name: string): void =>
  useGenreTickStore.getState().patch((d) => addName(d, name));

/** Whether this album's tick view is up. */
export const useTicking = (albumId: number): boolean =>
  useGenreTickStore((s) => s.draft?.albumId === albumId);
