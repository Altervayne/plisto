/*
 * The genre page's store: which genre is open, and the one way a merge or a removal is counted and
 * written. A change rewrites genre ids on tracks and members, so the organization and the track rows
 * both reload before plugins hear of it. A stale refusal means the vocabulary shown is out of date, so it
 * reloads too.
 */

// -- Library Imports --
import { create } from "zustand";

// -- State Imports --
import { useAppStore } from "../store";
import { useOrganizeStore } from "../organize/store";
import { reportLibraryChange } from "../plugins/libraryWatch";

// -- IPC Imports --
import {
  applyGenreChange as ipcApplyGenreChange,
  previewGenreChange as ipcPreviewGenreChange,
} from "../../lib/ipc";

// -- Type Imports --
import type { GenreChange, GenreChangeImpact, GenreChangeOutcome } from "../../types";

/** Why nothing changed. Every refusal the user can only retry reads as "failed". */
export type GenreChangeFailure = "stale" | "noPoint" | "failed";

export type GenreChangeResult<T> = { ok: true; value: T } | { ok: false; reason: GenreChangeFailure };

interface GenresStore {
  /** The genre last opened, kept while Settings is closed; it may be gone from the vocabulary. */
  openId: number | null;
  openGenre: (id: number | null) => void;
}

export const useGenresStore = create<GenresStore>((set) => ({
  openId: null,
  openGenre: (openId) => set({ openId }),
}));

async function reloadGenreRows(): Promise<void> {
  await Promise.all([useOrganizeStore.getState().loadOrganization(), useAppStore.getState().loadTracks()]);
}

async function settled<T>(call: () => Promise<T>): Promise<GenreChangeResult<T>> {
  if (!useOrganizeStore.getState().orgReady) return { ok: false, reason: "failed" };
  try {
    return { ok: true, value: await call() };
  } catch (e) {
    if (e === "stale") await reloadGenreRows();
    return { ok: false, reason: e === "stale" || e === "noPoint" ? e : "failed" };
  }
}

/** Counts what a change would touch. */
export function previewGenreChange(change: GenreChange): Promise<GenreChangeResult<GenreChangeImpact>> {
  return settled(() => ipcPreviewGenreChange(change));
}

/**
 * Writes a change, then reloads what it touched. When the open genre goes away, the kept one opens in its
 * place, or `next` after a removal.
 */
export async function applyGenreChange(
  change: GenreChange,
  next: number | null = null,
): Promise<GenreChangeResult<GenreChangeOutcome>> {
  const result = await settled(() => ipcApplyGenreChange(change));
  if (!result.ok) return result;
  const { track_ids, landed_ids } = result.value;
  const gone = change.kind === "merge" ? change.groups.flatMap((g) => g.source_ids) : change.genre_ids;
  const { openId, openGenre } = useGenresStore.getState();
  if (openId !== null && gone.includes(openId)) openGenre(landed_ids[0] ?? next);
  await reloadGenreRows();
  if (track_ids.length > 0) reportLibraryChange({ track_ids, albums: false, playlists: false });
  return result;
}

export const useOpenGenreId = () => useGenresStore((s) => s.openId);
export const useOpenGenre = () => useGenresStore((s) => s.openGenre);
