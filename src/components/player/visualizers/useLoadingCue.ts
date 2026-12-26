// -- Framework Imports --
import { useEffect, useState } from "react";

// -- State Imports --
import type { VisualizerKind } from "../../../state/player/visualizerKind";

/** The picker's tile dims after this long; the stage keeps playing the old kind, so its notice waits longer. */
export const TILE_CUE_MS = 150;
export const STAGE_CUE_MS = 500;

/**
 * Whether `loading`, the kind a stage waits for, has been waited for longer than `delayMs`. A short wait
 * never shows it, and moving on to another kind starts the delay again.
 */
export function useLoadingCue(loading: VisualizerKind | null, delayMs: number): boolean {
  const [due, setDue] = useState<VisualizerKind | null>(null);
  useEffect(() => {
    setDue(null);
    if (loading == null) return;
    const timer = window.setTimeout(() => setDue(loading), delayMs);
    return () => window.clearTimeout(timer);
  }, [loading, delayMs]);
  return loading != null && due === loading;
}
