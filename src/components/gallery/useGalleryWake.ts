// -- Framework Imports --
import { useEffect } from "react";

// -- Utils Imports --
import { inGrace, pointerWakes, type Point } from "./galleryWake";

/**
 * While the gallery layer is mounted: a key is swallowed before the app sees it and wakes; a click or a
 * wheel turn wakes; a pointer wakes after travelling past a few pixels from where it rested.
 */
export function useGalleryWake(mounted: boolean, onWake: () => void): void {
  useEffect(() => {
    if (!mounted) return;
    const shownAt = performance.now();
    let origin: Point | null = null;

    const swallow = (event: Event) => {
      event.preventDefault();
      event.stopPropagation();
      event.stopImmediatePropagation();
    };
    const onKeyDown = (event: KeyboardEvent) => {
      swallow(event);
      onWake();
    };
    const onPointerMove = (event: PointerEvent) => {
      const at = { x: event.clientX, y: event.clientY };
      if (inGrace(shownAt, performance.now()) || origin == null) {
        origin = at;
        return;
      }
      if (pointerWakes(origin, at)) onWake();
    };

    // Capture on the window runs ahead of every bubble-phase key handler the app holds.
    window.addEventListener("keydown", onKeyDown, true);
    window.addEventListener("keyup", swallow, true);
    window.addEventListener("pointermove", onPointerMove, true);
    window.addEventListener("pointerdown", onWake, true);
    window.addEventListener("wheel", onWake, { capture: true, passive: true });
    return () => {
      window.removeEventListener("keydown", onKeyDown, true);
      window.removeEventListener("keyup", swallow, true);
      window.removeEventListener("pointermove", onPointerMove, true);
      window.removeEventListener("pointerdown", onWake, true);
      window.removeEventListener("wheel", onWake, true);
    };
  }, [mounted, onWake]);
}
