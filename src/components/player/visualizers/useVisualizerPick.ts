// -- Framework Imports --
import { useCallback } from "react";

// -- Hook Imports --
import { useVisualizerResolution } from "./useVisualizerResolution";

// -- State Imports --
import { useSetPlayerVisualizer } from "../../../state/preferences/store";
import { cancelWindDownDrift } from "../../../state/player/windDown";
import { useVisualizerDefaults } from "../../../state/player/visualizerDefaults";
import { applyManualPick, type ManualPick } from "../../../state/player/visualizerResolve";
import type { VisualizerKind } from "../../../state/player/visualizerKind";

/**
 * A manual pick for the playing track `trackId`, from the picker or V, writing what `applyManualPick`
 * decides: the global pref, the temporary override, or both. Returns what the pick did, so a caller can
 * tell whether a default was set aside. During the wind-down ease or while rested, a pick also cancels the calm-scene drift.
 */
export function useVisualizerPick(trackId: number): (kind: VisualizerKind) => ManualPick {
  const { input } = useVisualizerResolution(trackId);
  const setGlobal = useSetPlayerVisualizer();
  return useCallback(
    (kind) => {
      const pick = applyManualPick(input, kind);
      cancelWindDownDrift();
      if (pick.global) setGlobal(pick.global);
      const { setOverride, clearOverride } = useVisualizerDefaults.getState();
      if (pick.override) setOverride(pick.override);
      else clearOverride();
      return pick;
    },
    [input, setGlobal],
  );
}
