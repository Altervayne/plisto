/*
 * The ask to show the editor's file picker. A counter, not a flag, so asking twice still fires; the
 * open session's header or the idle stage takes it, whichever shows.
 */

// -- Library Imports --
import { create } from "zustand";

const usePickerAskStore = create<{ seq: number }>(() => ({ seq: 0 }));

/** Asks the editor to show its file picker. */
export function askPicker(): void {
  usePickerAskStore.setState((s) => ({ seq: s.seq + 1 }));
}

/** The latest picker ask; a change is a new ask. */
export const usePickerAsk = (): number => usePickerAskStore((s) => s.seq);
