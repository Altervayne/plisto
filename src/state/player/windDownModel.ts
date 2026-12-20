/*
 * The pure side of wind-down: the engine's status read as a phase, how far the ease has gone, which queue
 * row carries the rest marker, and where the rested run starts. The calm-scene drift and the dim read
 * `windDownEase` too, so one number drives everything that follows the fade.
 */

// -- Type Imports --
import type { WindDownStatus } from "../../types";

export type WindDownPhase = "off" | "on" | "easing" | "rested";

/** The phase a status names; no status is off. */
export function windDownPhase(wd: WindDownStatus | null): WindDownPhase {
  return wd ? wd.state : "off";
}

/** How far the ease has run, 0 at `fadeFrom` and 1 at the end of the track. A source with no known length stays 0. */
export function easeProgress(
  position: number,
  duration: number,
  fadeFrom: number,
): number {
  if (!(duration > 0)) return 0;
  const span = duration - fadeFrom;
  if (span <= 0) return position >= fadeFrom ? 1 : 0;
  return Math.min(1, Math.max(0, (position - fadeFrom) / span));
}

/** The shared fade number: 0 until the ease starts, 0..1 while it runs, 1 once rested. */
export function windDownEase(
  wd: WindDownStatus | null,
  position: number,
  duration: number,
): number {
  if (!wd || wd.state === "on") return 0;
  if (wd.state === "rested") return 1;
  return easeProgress(position, duration, wd.fade_from_secs);
}

/** How far the visualizer dims once rested: the shade over it, as a share of full opacity. */
export const WIND_DOWN_DIM = 0.55;

/** The visualizer's dim for an ease: 0 before it starts, `WIND_DOWN_DIM` once rested. */
export function windDownDim(ease: number): number {
  return WIND_DOWN_DIM * Math.min(1, Math.max(0, ease));
}

/**
 * Whether the visualizer follows the ease to the calm scene: from the start of the ease until the next play,
 * unless a manual pick cancelled the drift.
 */
export function windDownDrifts(phase: WindDownPhase, cancelled = false): boolean {
  return (phase === "easing" || phase === "rested") && !cancelled;
}

/**
 * The drift-cancelled flag after a phase or a manual pick. A pick during the ease or while rested sets it;
 * any other phase clears it, so a pick before the ease cancels nothing and the next play starts fresh.
 */
export function driftCancelledNext(phase: WindDownPhase, cancelled: boolean, picked: boolean): boolean {
  if (phase !== "easing" && phase !== "rested") return false;
  return cancelled || picked;
}

/** The queue row that carries the "Rest after this" marker, or null when none shows. */
export function markedRow(wd: WindDownStatus | null): number | null {
  return wd && wd.state !== "rested" ? wd.rest_index : null;
}

/**
 * The first row of the run that ends at `rest`: the rows before it that share its filed album. A row with
 * no album is its own run.
 */
export function runStart(
  albumIds: readonly (number | null)[],
  rest: number,
): number {
  const album = albumIds[rest];
  if (album == null) return rest;
  let start = rest;
  while (start > 0 && albumIds[start - 1] === album) start -= 1;
  return start;
}
