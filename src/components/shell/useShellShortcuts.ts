// -- Framework Imports --
import { useEffect, useRef } from "react";

// -- State Imports --
import { usePlayerStore } from "../../state/player/store";
import { resolveStream, showsPause, skipAllowed } from "../../state/player/streamView";
import { SEEK_STEP, VOLUME_STEP, nudgeSeek, nudgeVolume } from "../../state/player/nudge";
import { askPicker } from "../../state/trackEditor/pickerAsk";
import { activeViewKeys } from "../../state/shell/viewKeys";
import { rateableTracks, heartTracks, rateTracks } from "../../state/ratings/applyRating";
import { loadedTrack } from "../../state/ratings/useTrackRating";
import { playingRatable } from "../../state/ratings/useRatable";

// -- Utils Imports --
import { inLyricsTiming, inTextEntry, menuOpen, modalOpen } from "../../lib/keyScope";
import { resolveRatingKey, resolveShortcut } from "./resolveShortcut";

/** What the shell knows and does for the app-wide keys. */
export interface ShellShortcuts {
  finderEnabled: boolean;
  openFinder: () => void;
  undo: () => void;
  redo: () => void;
  // Closes the open album or playlist full pane; null when none is open.
  onBack: (() => void) | null;
  // The Track Editor destination is showing with a session open.
  editorSession: boolean;
  // The Track Editor destination is showing, with or without a session.
  editorShowing: boolean;
  // False while the current view's registration sits hidden under a full pane.
  viewKeysLive: boolean;
  playerEnabled: boolean;
  openShortcuts: () => void;
}

/** Whether focus sits on an element reached by keyboard, which keeps Space for itself. */
function keyboardFocused(el: Element | null): boolean {
  return el instanceof HTMLElement && el !== document.body && el.matches(":focus-visible");
}

/**
 * Binds the app-wide shortcuts to the window for the shell's life. The shell's state rides a ref, so
 * the listener binds once and stays ahead of every surface that opens later: a dialog's own Escape
 * handler always runs after this one, which finds the dialog still open. Playback reads the player store
 * at key time, so the shell never subscribes to the status tick.
 */
export function useShellShortcuts(shell: ShellShortcuts): void {
  const ref = useRef(shell);
  ref.current = shell;

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const s = ref.current;
      const active = document.activeElement;
      const { status, actions, streamNow } = usePlayerStore.getState();
      const stream = resolveStream(status.stream != null, streamNow, status.track_id);
      const view = s.viewKeysLive ? activeViewKeys() : null;
      const action = resolveShortcut(e, {
        typing: inTextEntry(active),
        overlay: modalOpen() || menuOpen(),
        editorSession: s.editorSession,
        editorShowing: s.editorShowing,
        lyricsTiming: inLyricsTiming(active),
        focusVisible: keyboardFocused(active),
        playback: s.playerEnabled && status.track_id != null,
        ratable: playingRatable(
          s.playerEnabled,
          status.track_id,
          stream,
          status.track_id == null ? null : loadedTrack(status.track_id),
        ),
        canGoBack: s.onBack != null,
        canSelectAll: view?.selectAll != null,
      });
      if (action == null) return;
      e.preventDefault();

      switch (action) {
        case "swallow":
          break;
        case "finder":
          if (s.finderEnabled) s.openFinder();
          break;
        case "find":
          if (view?.focusSearch) view.focusSearch();
          else if (s.finderEnabled) s.openFinder();
          break;
        case "openFile":
          askPicker();
          break;
        case "undo":
          s.undo();
          break;
        case "redo":
          s.redo();
          break;
        case "togglePlay":
          if (stream) (showsPause(stream) ? actions.pause : actions.resume)();
          else actions.toggle();
          break;
        case "next":
        case "prev":
          // A stream takes a skip only when its plugin accepts that direction.
          if (skipAllowed(stream, action)) (action === "next" ? actions.next : actions.prev)();
          break;
        case "seekForward":
        case "seekBack": {
          const delta = action === "seekForward" ? SEEK_STEP : -SEEK_STEP;
          const secs = nudgeSeek(status.position_secs, status.duration_secs, delta);
          if (secs != null) actions.seek(secs);
          break;
        }
        case "volumeUp":
          actions.setVolume(nudgeVolume(status.volume, VOLUME_STEP));
          break;
        case "volumeDown":
          actions.setVolume(nudgeVolume(status.volume, -VOLUME_STEP));
          break;
        case "selectAll":
          view?.selectAll?.();
          break;
        case "back":
          s.onBack?.();
          break;
        case "shortcuts":
          s.openShortcuts();
          break;
        case "ratePlaying": {
          const key = resolveRatingKey(e);
          const tracks = rateableTracks(status.track_id == null ? [] : [status.track_id]);
          if (key?.kind === "stars") void rateTracks(tracks, key.stars);
          else if (key) void heartTracks(tracks);
          break;
        }
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, []);
}
