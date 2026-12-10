/*
 * What the window shows of the playing track, reported to the engine for the play log: the visualizer
 * kind on screen and whether the karaoke view shows. The Player and ambient mode each claim what they
 * show while mounted; ambient mode covers the Player, so its claim wins. A hidden window shows nothing.
 * The engine hears a report only when the shown screen changes, never per frame.
 */

// -- Framework Imports --
import { useEffect } from "react";

// -- IPC Imports --
import { playerSetScreen } from "../../lib/ipc";

// -- Type Imports --
import type { VisualizerKind } from "./visualizerKind";

/** What one surface shows: the visualizer kind on screen, null for none, and whether karaoke shows. */
export interface ScreenClaim {
  kind: string | null;
  karaoke: boolean;
}

/** The surfaces that show a visualizer. */
export type ScreenSurface = "player" | "ambient";

const NOTHING: ScreenClaim = { kind: null, karaoke: false };

/** What the window shows from the surfaces' claims: ambient over the Player, nothing while hidden. */
export function screenShown(
  claims: Partial<Record<ScreenSurface, ScreenClaim>>,
  visible: boolean,
): ScreenClaim {
  if (!visible) return NOTHING;
  return claims.ambient ?? claims.player ?? NOTHING;
}

/** A surface's claim for the kind it draws; Off draws no visualizer. */
export function claimOf(kind: VisualizerKind, karaoke: boolean): ScreenClaim {
  return { kind: kind === "off" ? null : kind, karaoke };
}

/** Keeps the claims and the window's visibility, and calls `send` each time the shown screen changes. */
export function createScreenReporter(send: (shown: ScreenClaim) => void) {
  const claims: Partial<Record<ScreenSurface, ScreenClaim>> = {};
  let visible = true;
  let last: ScreenClaim = NOTHING;
  const update = () => {
    const shown = screenShown(claims, visible);
    if (shown.kind === last.kind && shown.karaoke === last.karaoke) return;
    last = shown;
    send(shown);
  };
  return {
    claim(surface: ScreenSurface, claim: ScreenClaim | null) {
      if (claim) claims[surface] = claim;
      else delete claims[surface];
      update();
    },
    setVisible(next: boolean) {
      visible = next;
      update();
    },
  };
}

let reporter: ReturnType<typeof createScreenReporter> | null = null;

// The window's one reporter, created on first use with the visibility listener beside it.
function windowReporter(): ReturnType<typeof createScreenReporter> {
  if (reporter) return reporter;
  const made = createScreenReporter((shown) => void playerSetScreen(shown.kind, shown.karaoke).catch(() => {}));
  made.setVisible(document.visibilityState === "visible");
  document.addEventListener("visibilitychange", () => made.setVisible(document.visibilityState === "visible"));
  reporter = made;
  return made;
}

/** Claims what `surface` shows while it is mounted: the visualizer `kind` it draws and whether karaoke shows. */
export function useScreenReport(surface: ScreenSurface, kind: VisualizerKind, karaoke: boolean): void {
  useEffect(() => {
    const report = windowReporter();
    report.claim(surface, claimOf(kind, karaoke));
    return () => report.claim(surface, null);
  }, [surface, kind, karaoke]);
}
