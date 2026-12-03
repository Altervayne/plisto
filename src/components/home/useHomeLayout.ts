/*
 * The Home layout hook: binds the pure layout engine to the preferences store, one saved layout per app
 * mode. It reads the mode's pref, parses it (seed fallback when absent), and each mutator writes the
 * next layout back through the store. The in-memory pref cache updates synchronously, so the grid
 * re-renders at once; the disk write is best-effort like every other pref. Switching mode swaps to that
 * mode's saved layout and never re-seeds a customized one. Reading never writes: a layout stored in an
 * older shape, or one the pinned boxes table has since changed, stays as it is until the user's next edit.
 */

// -- Framework Imports --
import { useMemo } from "react";

// -- Unit Imports --
import { seedLayout } from "./boxCatalog";
import { reconcilePins } from "./pinned/reconcile";
import {
  addBox,
  configureBox,
  cycleSize,
  parseLayout,
  removeBox,
  reorderLayout,
  resizeLayout,
  serializeLayout,
  switchLayout,
} from "./homeLayout";

// -- State Imports --
import { usePins, usePinsReady } from "../../state/pins/store";
import { PREF_KEYS, usePreference, useSetPreference } from "../../state/preferences/store";

// -- Type Imports --
import type { BoxConfig, BoxSeed, BoxSize, BoxType, LayoutKind } from "./boxCatalog";
import type { BoxInit } from "./homeLayout";
import type { AppMode } from "../../state/player/store";

/** Each mode's layout pref key. */
const MODE_KEY: Record<AppMode, string> = {
  player: PREF_KEYS.homeLayoutPlayer,
  organizer: PREF_KEYS.homeLayoutOrganizer,
  both: PREF_KEYS.homeLayoutBoth,
};

/** The arrange surface's read and mutators for one mode, each box addressed by its instance id. */
export interface HomeLayout {
  layout: BoxSeed[];
  reorder: (fromId: string, toId: string) => void;
  cycle: (id: string) => void;
  resize: (id: string, size: BoxSize) => void;
  remove: (id: string) => void;
  /** Places a box and returns the id it landed under, or null when its config was refused. */
  add: (type: BoxType, init?: BoxInit) => string | null;
  switchLayout: (id: string, kind: LayoutKind) => void;
  configure: (id: string, config: BoxConfig) => void;
  reset: () => void;
}

export function useHomeLayout(mode: AppMode): HomeLayout {
  const key = MODE_KEY[mode];
  const raw = usePreference(key);
  const setPreference = useSetPreference();

  const pins = usePins();
  const pinsReady = usePinsReady();

  // The pinned boxes table decides which pinned instances stand; the pref only says where they sit.
  const layout = useMemo(
    () => reconcilePins(parseLayout(raw, mode), pins, pinsReady, mode),
    [raw, mode, pins, pinsReady],
  );

  return useMemo(() => {
    const persist = (next: BoxSeed[]) => setPreference(key, serializeLayout(next));
    return {
      layout,
      reorder: (fromId, toId) => persist(reorderLayout(layout, fromId, toId)),
      cycle: (id) => persist(cycleSize(layout, id)),
      resize: (id, size) => persist(resizeLayout(layout, id, size)),
      remove: (id) => persist(removeBox(layout, id)),
      add: (type, init) => {
        const next = addBox(layout, type, init);
        persist(next.layout);
        return next.id;
      },
      switchLayout: (id, kind) => persist(switchLayout(layout, id, kind)),
      configure: (id, config) => persist(configureBox(layout, id, config)),
      reset: () => persist(seedLayout(mode)),
    };
  }, [layout, key, mode, setPreference]);
}
