/*
 * Which year's Save as image sheet is open over its page. It lives outside the page, so the story's last
 * step can ask for the sheet as it lands and the page that mounts under it opens it.
 */

// -- Library Imports --
import { create } from "zustand";

interface YearExportStore {
  /** The year whose sheet is open, or null. */
  year: number | null;
  open: (year: number) => void;
  close: () => void;
}

export const useYearExportStore = create<YearExportStore>((set) => ({
  year: null,
  open: (year) => set({ year }),
  close: () => set({ year: null }),
}));

export const useYearExportOpen = (year: number): boolean => useYearExportStore((s) => s.year === year);
export const useOpenYearExport = (): ((year: number) => void) => useYearExportStore((s) => s.open);
export const useCloseYearExport = (): (() => void) => useYearExportStore((s) => s.close);
