// -- State Imports --
import { usePlayerStore } from "./store";

// -- IPC Imports --
import { playerRestoreLibrary } from "../../lib/ipc";

// -- Utils Imports --
import { createLibraryHold } from "./libraryHold";

/** The app's one hold on the library player, shared by every surface that previews. */
export const appLibraryHold = createLibraryHold({
  read: () => {
    const { status } = usePlayerStore.getState();
    return {
      playing: status.playing,
      trackId: status.track_id,
      positionSecs: status.position_secs,
      startSeq: status.start_seq,
    };
  },
  pause: () => usePlayerStore.getState().actions.pause(),
  stop: () => usePlayerStore.getState().actions.stop(),
  restore: (positionSecs, play) => {
    void playerRestoreLibrary(positionSecs, play);
  },
});
