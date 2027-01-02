// -- Framework Imports --
import { useEffect } from "react";

// -- State Imports --
import { usePreferencesLoaded } from "../../state/preferences/store";

// -- IPC Imports --
import { getPlayerStatus, satelliteDrawn } from "../../lib/ipc";

/**
 * Tells Rust a small window's page is ready to be seen: the theme and language are in, and the track too.
 * The window stays hidden until then. The status read here follows the page's own first one, so its answer
 * means that one has landed.
 */
export function useSatelliteDrawn(): void {
  const loaded = usePreferencesLoaded();
  useEffect(() => {
    if (!loaded) return;
    let alive = true;
    void getPlayerStatus()
      .catch(() => {})
      .then(() => {
        requestAnimationFrame(() => {
          if (alive) void satelliteDrawn().catch(() => {});
        });
      });
    return () => {
      alive = false;
    };
  }, [loaded]);
}
