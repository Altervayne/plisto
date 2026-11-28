/*
 * The Lyrics workspace's hold on the library player: taken on the first preview play, released on leaving
 * the destination, when the window hides, or by "Resume my music". A track change in the list keeps it.
 * It goes through the app's one hold, so it never runs beside the Track Editor's, and it records what it
 * found so the editor can say what comes back on release. A library track the user starts meanwhile (a
 * new start count with a track, which a preview never has) drops the restore, so newer playback wins.
 * Nothing here is persisted.
 */

// -- Library Imports --
import { create } from "zustand";

// -- State Imports --
import { appLibraryHold } from "../player/appLibraryHold";
import { usePlayerStore } from "../player/store";

/**
 * What the hold found: music playing, paused, nothing at all, or a seated plugin stream playing; or
 * `dropped` once the user started a track of their own, which then keeps playing.
 */
export type HeldKind = "playing" | "paused" | "nothing" | "stream" | "dropped";

export interface HeldMusic {
  kind: HeldKind;
  trackId: number | null;
  // The seated stream's plugin, null with none.
  plugin: string | null;
  // The engine's start count at the capture.
  startSeq: number;
}

interface LyricsHoldStore {
  held: HeldMusic | null;
  take: () => void;
  release: () => void;
}

const onVisibility = (): void => {
  if (document.hidden) useLyricsHold.getState().release();
};

let unwatch: (() => void) | null = null;

// Watches for the user starting a track of their own while the hold stands.
function watchPlayback(): void {
  unwatch = usePlayerStore.subscribe((s) => {
    const { held } = useLyricsHold.getState();
    const { status } = s;
    if (!held || held.kind === "dropped") return;
    if (!status.playing || status.track_id == null || status.start_seq === held.startSeq) return;
    appLibraryHold.forget("lyrics");
    useLyricsHold.setState({ held: { ...held, kind: "dropped", trackId: status.track_id, plugin: null } });
  });
}

export const useLyricsHold = create<LyricsHoldStore>((set, get) => ({
  held: null,

  take: () => {
    const before = get().held;
    if (before && before.kind !== "dropped") return;
    // A play after the user took over holds afresh: their music is paused and captured in its turn.
    if (before) get().release();
    const { status, streamNow } = usePlayerStore.getState();
    const plugin = status.stream != null ? (streamNow?.plugin_name ?? "") : null;
    appLibraryHold.enter("lyrics");
    // A hold handed over from the Track Editor keeps its capture, so it is read back, not the status.
    const capture = appLibraryHold.captured();
    let kind: HeldKind;
    if (!capture || (!capture.hadTrack && plugin == null)) kind = "nothing";
    else if (!capture.wasPlaying) kind = "paused";
    else kind = plugin != null ? "stream" : "playing";
    const startSeq = capture?.startSeq ?? status.start_seq;
    set({ held: { kind, trackId: capture?.trackId ?? null, plugin, startSeq } });
    watchPlayback();
    if (typeof document !== "undefined") document.addEventListener("visibilitychange", onVisibility);
  },

  release: () => {
    if (!get().held) return;
    if (typeof document !== "undefined") document.removeEventListener("visibilitychange", onVisibility);
    unwatch?.();
    unwatch = null;
    set({ held: null });
    appLibraryHold.leave("lyrics");
  },
}));

/** Ends a Lyrics visit's hold: called whenever the shell stands anywhere but Lyrics. */
export function releaseLyricsHold(): void {
  useLyricsHold.getState().release();
}

// -- Selectors --

export const useLyricsHeld = (): HeldMusic | null => useLyricsHold((s) => s.held);
