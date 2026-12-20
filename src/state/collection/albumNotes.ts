/*
 * The notes read for the back of a sleeve, one per album. A note is read each time its sleeve opens, so a
 * merge or a restore that changed it shows; the last answer stays on screen while the new read runs. A
 * failed read is its own state and never reads as "no note", so a blip cannot invite the user to write over
 * a note that exists. A read that lands after a save of the same album is dropped: the save is newer.
 */

// -- Library Imports --
import { create } from "zustand";

// -- IPC Imports --
import { getAlbumNote, setAlbumNote } from "../../lib/ipc";

// -- Type Imports --
import type { AlbumNote } from "../../types";

/** One album's note as last read. */
export type NoteRead = { state: "pending" } | { state: "ready"; note: AlbumNote | null } | { state: "failed" };

interface NotesState {
  reads: Record<number, NoteRead>;
}

export const useAlbumNotes = create<NotesState>(() => ({ reads: {} }));

/** Saves made per album, so a read that started before one can tell it is stale. */
const saves = new Map<number, number>();

function put(albumId: number, read: NoteRead): void {
  useAlbumNotes.setState((s) => ({ reads: { ...s.reads, [albumId]: read } }));
}

/** Reads the album's note. The prior answer stays until the new one arrives; a failure keeps a prior answer. */
export async function loadAlbumNote(albumId: number): Promise<void> {
  const prior = useAlbumNotes.getState().reads[albumId];
  if (!prior || prior.state === "failed") put(albumId, { state: "pending" });
  const epoch = saves.get(albumId) ?? 0;
  try {
    const note = await getAlbumNote(albumId);
    if ((saves.get(albumId) ?? 0) === epoch) put(albumId, { state: "ready", note });
  } catch {
    if ((saves.get(albumId) ?? 0) === epoch && useAlbumNotes.getState().reads[albumId]?.state !== "ready") {
      put(albumId, { state: "failed" });
    }
  }
}

/** Saves the body (null or blank clears the note). Resolves true when it was stored, false when it was not. */
export async function saveAlbumNote(albumId: number, body: string | null): Promise<boolean> {
  try {
    const note = await setAlbumNote(albumId, body);
    saves.set(albumId, (saves.get(albumId) ?? 0) + 1);
    put(albumId, { state: "ready", note });
    return true;
  } catch {
    return false;
  }
}

/** The album's note as last read; pending until the first answer. */
export function useAlbumNote(albumId: number): NoteRead {
  return useAlbumNotes((s) => s.reads[albumId]) ?? { state: "pending" };
}
