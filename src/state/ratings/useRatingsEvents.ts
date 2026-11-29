/*
 * Follows the `library:ratings` event into the app store, so a heart set in the widget and a rating set
 * in another surface reach the main window's rows. The shell mounts it once; the widget does not.
 */

// -- Framework Imports --
import { useEffect } from "react";

// -- Library Imports --
import { listen } from "@tauri-apps/api/event";

// -- State Imports --
import { useAppStore } from "../store";
import { reportLibraryChange } from "../plugins/libraryWatch";

// -- IPC Imports --
import { RATINGS_EVENT } from "../../lib/ipc";
import type { RatingsEvent } from "../../lib/ipc";

/** Patches the app store's rows from each rating event for the calling component's life. */
export function useRatingsEvents(): void {
  useEffect(() => {
    let alive = true;
    let unlisten: (() => void) | null = null;
    void listen<RatingsEvent>(RATINGS_EVENT, (e) => {
      const changed = useAppStore.getState().patchTrackRatings(e.payload);
      if (changed.length > 0) reportLibraryChange({ track_ids: changed, albums: false, playlists: false });
    })
      .then((fn) => {
        if (alive) unlisten = fn;
        else fn();
      })
      .catch(() => {
        // No listener: the rows still update from this window's own writes.
      });
    return () => {
      alive = false;
      unlisten?.();
    };
  }, []);
}
