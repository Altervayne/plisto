// -- Framework Imports --
import { useCallback, useEffect, useRef, useState } from "react";

// -- State Imports --
import { useCoverGallery, useCoverGalleryAfter } from "../../state/preferences/store";
import { usePlayerStatus } from "../../state/player/store";
import { useBlockingScan } from "../../state/store";
import { useRestoreRunning } from "../../state/restorePoints/store";
import { useYearStory } from "../../state/shell/store";

// -- Utils Imports --
import {
  createGalleryWatch,
  galleryDelayMs,
  mayStartGallery,
  type GalleryContext,
  type GalleryWatch,
} from "../../state/gallery/galleryIdle";

/** The context before the first render: nothing may start. */
const OFF: GalleryContext = {
  enabled: false,
  playing: false,
  snippet: false,
  stream: false,
  libraryHold: false,
  visible: false,
  focused: false,
  ambient: false,
  yearStory: false,
  modal: false,
  textFieldFocused: false,
};

/** The window's own attention: on screen, and focused. Tracked from its events. */
function useWindowAttention(): { visible: boolean; focused: boolean } {
  const [visible, setVisible] = useState(() => document.visibilityState === "visible");
  const [focused, setFocused] = useState(() => document.hasFocus());
  useEffect(() => {
    const onVisibility = () => setVisible(document.visibilityState === "visible");
    const onFocus = () => setFocused(true);
    const onBlur = () => setFocused(false);
    document.addEventListener("visibilitychange", onVisibility);
    window.addEventListener("focus", onFocus);
    window.addEventListener("blur", onBlur);
    return () => {
      document.removeEventListener("visibilitychange", onVisibility);
      window.removeEventListener("focus", onFocus);
      window.removeEventListener("blur", onBlur);
    };
  }, []);
  return { visible, focused };
}

/** The context parts only the document knows: ambient mode inerts the app root, sheets are modal, a field has focus. */
function documentContext(): Pick<GalleryContext, "ambient" | "modal" | "textFieldFocused"> {
  const active = document.activeElement as HTMLElement | null;
  const typing =
    active != null &&
    (active.tagName === "INPUT" ||
      active.tagName === "TEXTAREA" ||
      active.tagName === "SELECT" ||
      active.isContentEditable);
  return {
    ambient: document.getElementById("root")?.inert === true,
    modal: document.querySelector('[aria-modal="true"]') != null,
    textFieldFocused: typing,
  };
}

/**
 * Wires the idle watch to the app: the Settings switch and wait, the player, the scan and restore holds,
 * the Year story and the window. Returns whether the gallery is running, and the wake that ends it.
 *
 * Paused counts as not playing: the gallery is for a screen with nothing sounding, and any key or
 * pointer travel ends it without acting on the app. The document-derived parts are read when the wait
 * runs out, and a start that finds the app busy again restarts the count instead.
 */
export function useGalleryIdle(): { running: boolean; wake: () => void } {
  const enabled = useCoverGallery();
  const minutes = useCoverGalleryAfter();
  const status = usePlayerStatus();
  const blockingScan = useBlockingScan();
  const restoring = useRestoreRunning();
  const yearStory = useYearStory() !== null;
  const { visible, focused } = useWindowAttention();
  const [running, setRunning] = useState(false);

  const watchRef = useRef<GalleryWatch | null>(null);
  const contextRef = useRef<() => GalleryContext>(() => OFF);
  const streaming = status.stream != null;
  const delay = galleryDelayMs(minutes);

  contextRef.current = () => ({
    enabled,
    playing: status.playing,
    snippet: status.snippet,
    stream: streaming,
    libraryHold: blockingScan || restoring,
    visible,
    focused,
    yearStory,
    ...documentContext(),
  });

  useEffect(() => {
    const watch = createGalleryWatch((next) => {
      // The wait ran out: a busy app restarts the count, a free one lets the gallery in.
      if (next && !mayStartGallery(contextRef.current())) {
        watch.wake();
        return;
      }
      setRunning(next);
    });
    watchRef.current = watch;
    return () => {
      watch.dispose();
      watchRef.current = null;
    };
  }, []);

  // The context or the wait changed: re-arm the count, or end everything when the gallery may not run.
  useEffect(() => {
    watchRef.current?.update(contextRef.current(), delay);
  }, [enabled, delay, status.playing, status.snippet, streaming, blockingScan, restoring, yearStory, visible, focused]);

  // Activity restarts the count while the gallery is not up; the running gallery wakes itself.
  useEffect(() => {
    if (running) return;
    const onActivity = () => watchRef.current?.wake();
    const options = { capture: true, passive: true } as const;
    const events = ["pointermove", "pointerdown", "keydown", "wheel"] as const;
    for (const name of events) window.addEventListener(name, onActivity, options);
    return () => {
      for (const name of events) window.removeEventListener(name, onActivity, options);
    };
  }, [running]);

  const wake = useCallback(() => watchRef.current?.wake(), []);
  return { running, wake };
}
