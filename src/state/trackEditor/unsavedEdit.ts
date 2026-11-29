/*
 * Mirrors the Track Editor's unsaved edit to the quit guard in Rust, so a quit asks before it drops
 * hand-placed cuts or a changed trim. A running write is not an unsaved edit: the quit guard already
 * names it as a running job.
 */

// -- IPC Imports --
import { setUnsavedEdit } from "../../lib/ipc";

// -- State Imports --
import { editorGuard } from "./editorGuard";

// -- Type Imports --
import type { StoreApi } from "zustand/vanilla";
import type { EditorEdit, GuardState } from "./editorGuard";

/** The kind of unsaved edit a quit asks about, or null for none. */
export type UnsavedEdit = EditorEdit["kind"] | null;

/** The unsaved edit a quit asks about: none while a write runs. */
export function unsavedEditOf(s: Pick<GuardState, "edit" | "running">): UnsavedEdit {
  return s.running ? null : s.edit?.kind ?? null;
}

/** Sends the unsaved edit each time it changes. Returns the unsubscribe. */
export function mirrorUnsavedEdit(store: StoreApi<GuardState>, send: (edit: UnsavedEdit) => void): () => void {
  return store.subscribe((s, prev) => {
    const edit = unsavedEditOf(s);
    if (edit !== unsavedEditOf(prev)) send(edit);
  });
}

mirrorUnsavedEdit(editorGuard.store, (edit) => {
  setUnsavedEdit(edit).catch(() => {});
});
