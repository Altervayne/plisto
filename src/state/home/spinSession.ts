/*
 * The Spin boxes' held picks for the session, keyed by box instance id. Not persisted: a new launch draws
 * again. A pick is drawn once, by the box's effect, never in render, so a return to Home keeps it and only
 * Spin replaces it. A preview copy of the box holds its own pick and never writes here.
 */

// -- Library Imports --
import { create } from "zustand";

interface SpinSession {
  /** The held pick's item key per box, null when the library had nothing to draw. */
  picks: Record<string, string | null>;
  hold: (boxId: string, key: string | null) => void;
}

export const useSpinSession = create<SpinSession>((set) => ({
  picks: {},
  hold: (boxId, key) => set((s) => ({ picks: { ...s.picks, [boxId]: key } })),
}));

/** A box's held pick key, null when none is held. */
export const useSpinPick = (boxId: string): string | null => useSpinSession((s) => s.picks[boxId] ?? null);

/** What a draw waits on: the library, the recent plays it steers away from, and the end of a run. */
export interface DrawGate {
  libraryLoaded: boolean;
  historyRead: boolean;
  running: boolean;
}

/**
 * Whether a box may draw now. Before the recent plays have been read a draw would land on what was just
 * played; during a run a redraw would leave the shelf landing on one item and the caption naming another.
 */
export function mayDraw(gate: DrawGate): boolean {
  return gate.libraryLoaded && gate.historyRead && !gate.running;
}

/** The pick to hold: the held one while `valid` accepts it, else what `draw` returns. */
export function nextHeld(
  held: string | null,
  valid: (key: string) => boolean,
  draw: () => string | null,
): string | null {
  return held != null && valid(held) ? held : draw();
}

/**
 * Keeps a box's held pick while `valid` accepts it, else holds what `draw` returns. Returns the key held.
 * A pick whose album or playlist has left the library is drawn again.
 */
export function ensureSpinPick(
  boxId: string,
  valid: (key: string) => boolean,
  draw: () => string | null,
): string | null {
  const held = useSpinSession.getState().picks[boxId] ?? null;
  const next = nextHeld(held, valid, draw);
  if (next !== held) useSpinSession.getState().hold(boxId, next);
  return next;
}
