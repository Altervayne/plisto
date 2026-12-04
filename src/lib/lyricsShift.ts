/*
 * The trim receipt's lyrics shift: when a trim that cut the start leaves a synced lyrics file behind, and
 * how a refused shift reads. Pure, so the rules test without the flow.
 */

// -- State Imports --
import { PREF_KEYS } from "../state/preferences/store";
import { flushLibraryChanges } from "../state/store";

// -- IPC Imports --
import { lyricsShift, lyricsUndo, setSetting } from "./ipc";

// -- Utils Imports --
import { trimFailureOf } from "./trimReplace";

// -- Type Imports --
import type { LyricsView } from "../types";

/** Why a shift was refused: the Lyrics files switch, or a trim failure kind or busy lock. */
export type ShiftFailure = "off" | ReturnType<typeof trimFailureOf>["kind"];

/** The trimmed head in whole milliseconds, 0 when the trim kept the start. */
export function headMs(headSecs: number): number {
  return Math.max(0, Math.round(headSecs * 1000));
}

/**
 * The hash of the synced lyrics file the shift would move, or null when there is none to offer: the
 * lyrics file must be the source shown, hold timed lines and be writable by Plisto.
 */
export function shiftableHash(view: LyricsView | null): string | null {
  if (!view || !view.editable || view.source?.kind !== "sidecar") return null;
  if (view.doc?.kind !== "synced" && view.doc?.kind !== "words") return null;
  return view.sidecar_hash;
}

/** Reads a rejected shift or undo: `off` is the switch, anything else a trim failure kind. */
export function shiftFailureOf(error: unknown): ShiftFailure {
  if (String(error).trim() === "off") return "off";
  return trimFailureOf(error).kind;
}

/** How a shift or its undo ended. */
export type ShiftOutcome = { ok: true; handle: string; reencoded: boolean } | { ok: false; failure: ShiftFailure };

/**
 * Moves the synced lyrics file back by `ms`, on the file that hashes to `expected`. `enable` turns the
 * Lyrics files switch on first; the back end reads it at the write, so it is stored before the shift is
 * asked.
 */
export async function shiftLyrics(
  trackId: number,
  ms: number,
  expected: string,
  enable?: (on: boolean) => void,
): Promise<ShiftOutcome> {
  try {
    if (enable) {
      enable(true);
      await setSetting(PREF_KEYS.lyricsFiles, "1").catch(() => {});
    }
    const done = await lyricsShift(trackId, -ms, expected).finally(flushLibraryChanges);
    return { ok: true, handle: done.undoHandle, reencoded: done.reencoded };
  } catch (error) {
    return { ok: false, failure: shiftFailureOf(error) };
  }
}

/** Puts the lyrics file back as the shift behind `handle` found it; null when it did, else why not. */
export async function undoShift(handle: string): Promise<ShiftFailure | null> {
  try {
    await lyricsUndo(handle).finally(flushLibraryChanges);
    return null;
  } catch (error) {
    return shiftFailureOf(error);
  }
}
