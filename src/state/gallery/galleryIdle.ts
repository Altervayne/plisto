/*
 * The cover gallery's idle watch, pure over injected timers. `mayStartGallery` says whether the gallery
 * is allowed to run right now; the watch counts down only while it is, restarts the count on any
 * activity, and reports the gallery started or stopped through `onChange`.
 */

// -- Utils Imports --
import { createIdleTimer, type IdleTimer, type Timers } from "../../components/player/ambient/idleTimer";

/** What decides whether the gallery may run. Each flag is a reason to stay out of the way when set. */
export interface GalleryContext {
  /** The Settings switch. */
  enabled: boolean;
  /** Playback is running: music is sounding in the Player. */
  playing: boolean;
  /** A Browse snippet or a needle drop holds the sound. */
  snippet: boolean;
  /** A plugin stream is seated. */
  stream: boolean;
  /** The library is held by a scan or a restore. */
  libraryHold: boolean;
  /** The window is on screen (not minimized or hidden). */
  visible: boolean;
  /** Plisto is the focused window, so the gallery never takes the screen from another app. */
  focused: boolean;
  /** Ambient mode owns the screen. */
  ambient: boolean;
  /** The Year story is running. */
  yearStory: boolean;
  /** A modal sheet or dialog is open. */
  modal: boolean;
  /** A text field has the focus. */
  textFieldFocused: boolean;
}

/** Whether the gallery may start, or keep running, under this context. */
export function mayStartGallery(ctx: GalleryContext): boolean {
  return (
    ctx.enabled &&
    ctx.visible &&
    ctx.focused &&
    !ctx.playing &&
    !ctx.snippet &&
    !ctx.stream &&
    !ctx.libraryHold &&
    !ctx.ambient &&
    !ctx.yearStory &&
    !ctx.modal &&
    !ctx.textFieldFocused
  );
}

/** The idle wait in milliseconds. */
export const galleryDelayMs = (minutes: number): number => minutes * 60_000;

export interface GalleryWatch {
  /** The context or the wait changed: starts the count when the gallery may run, ends everything when not. */
  update: (ctx: GalleryContext, delayMs: number) => void;
  /** Activity: stops a running gallery and restarts the count. A no-op while the gallery may not run. */
  wake: () => void;
  dispose: () => void;
}

/** Starts the watch. `onChange` fires only when the gallery flips between running and not. */
export function createGalleryWatch(onChange: (running: boolean) => void, timers?: Timers): GalleryWatch {
  let idle: IdleTimer | null = null;
  let delay = 0;
  let running = false;

  const set = (next: boolean) => {
    if (running === next) return;
    running = next;
    onChange(next);
  };

  const stop = () => {
    idle?.dispose();
    idle = null;
    set(false);
  };

  return {
    update(ctx, delayMs) {
      if (!mayStartGallery(ctx)) {
        stop();
        return;
      }
      if (idle && delay === delayMs) return;
      idle?.dispose();
      delay = delayMs;
      idle = createIdleTimer(delayMs, set, timers);
    },
    wake() {
      idle?.wake();
    },
    dispose: stop,
  };
}
