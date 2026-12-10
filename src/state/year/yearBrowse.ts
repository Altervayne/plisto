/*
 * Browse my year's session state: which year's shelf stands in for its page, and the shelf's own
 * grouping, chips and per-year focus, kept apart from the Collection's Browse so neither moves the
 * other. It lives outside History, so a flight to the Player and Escape back find the shelf as it was.
 */

// -- Library Imports --
import { create } from "zustand";

// -- State Imports --
import { ALL_KINDS, toggleKind } from "../collection/store";

// -- Type Imports --
import type { BrowseBy, BrowseKinds } from "../../components/collection/browse/browseOrder";

interface YearBrowseStore {
  /** The year whose shelf shows in place of its page, or null for the page. */
  year: number | null;
  groupBy: BrowseBy;
  kinds: BrowseKinds;
  /** Per year, the album its shelf rests on. */
  focus: Readonly<Record<number, number>>;
  open: (year: number) => void;
  close: () => void;
  setGroupBy: (by: BrowseBy) => void;
  toggleKind: (kind: keyof BrowseKinds) => void;
  focusOn: (year: number, albumId: number) => void;
}

export const useYearBrowseStore = create<YearBrowseStore>((set) => ({
  year: null,
  groupBy: "month",
  kinds: ALL_KINDS,
  focus: {},
  open: (year) => set({ year }),
  close: () => set({ year: null }),
  setGroupBy: (groupBy) => set({ groupBy }),
  toggleKind: (kind) => set((s) => ({ kinds: toggleKind(s.kinds, kind) })),
  focusOn: (year, albumId) =>
    set((s) => (s.focus[year] === albumId ? s : { focus: { ...s.focus, [year]: albumId } })),
}));

export const useYearBrowseYear = (): number | null => useYearBrowseStore((s) => s.year);
export const useOpenYearBrowse = (): ((year: number) => void) => useYearBrowseStore((s) => s.open);
export const useCloseYearBrowse = (): (() => void) => useYearBrowseStore((s) => s.close);
