/*
 * The first-run snippet question: when it shows, and how an answer plays out. Either answer marks the
 * question asked; Turn on also switches the slide and the snippet on and holds a short confirmation
 * before the card fades.
 */

// -- Framework Imports --
import { useCallback, useEffect, useRef, useState } from "react";

// -- State Imports --
import { usePlayerEnabled, usePlayerStore } from "../../../state/player/store";
import { appLibraryHold } from "../../../state/player/appLibraryHold";
import {
  useBrowseListenAsked,
  useBrowseSnippet,
  usePreferencesLoaded,
  useSetBrowseListenAsked,
  useSetBrowseRecordSlide,
  useSetBrowseSnippet,
} from "../../../state/preferences/store";

/** How long the confirmation stays before the card fades. */
export const CONFIRM_MS = 2600;

/** The fade out, collapsed to nothing under reduced motion. */
export const FADE_MS = 450;

/**
 * Whether the question may show: preferences have loaded, it was never answered, the snippet is not
 * already on, the Player exists and nothing holds it. `busy` is anything loaded in the Player or a hold.
 */
export function cardShows(
  loaded: boolean,
  asked: boolean,
  snippetOn: boolean,
  playerEnabled: boolean,
  busy: boolean,
): boolean {
  return loaded && !asked && !snippetOn && playerEnabled && !busy;
}

/** Whether the Player is busy for the card: anything loaded, a queue, a stream, or a hold on the engine. */
export function playerBusy(p: { trackId: number | null; queueLen: number; stream: boolean; holding: boolean }): boolean {
  return p.trackId != null || p.queueLen > 0 || p.stream || p.holding;
}

export type CardPhase = "ask" | "thanks" | "fading" | "done";

export interface BrowseListenCard {
  /** Null when nothing renders. */
  phase: CardPhase | null;
  turnOn: () => void;
  decline: () => void;
}

/** Drives the first-run card. */
export function useBrowseListenCard(reduced: boolean): BrowseListenCard {
  const loaded = usePreferencesLoaded();
  const asked = useBrowseListenAsked();
  const snippetOn = useBrowseSnippet();
  const playerEnabled = usePlayerEnabled();
  // The hold is not a store; a hold taken or released moves the player, which re-runs this.
  const busy = usePlayerStore((s) =>
    playerBusy({
      trackId: s.status.track_id,
      queueLen: s.queue.length,
      stream: s.status.stream != null,
      holding: appLibraryHold.holding(),
    }),
  );
  const setSlide = useSetBrowseRecordSlide();
  const setSnippet = useSetBrowseSnippet();
  const setAsked = useSetBrowseListenAsked();
  const [phase, setPhase] = useState<CardPhase>("ask");
  const timer = useRef<number | null>(null);

  useEffect(
    () => () => {
      if (timer.current != null) window.clearTimeout(timer.current);
    },
    [],
  );

  const turnOn = useCallback(() => {
    setSlide(true);
    setSnippet(true);
    setAsked();
    setPhase("thanks");
    timer.current = window.setTimeout(() => {
      setPhase("fading");
      timer.current = window.setTimeout(() => setPhase("done"), reduced ? 0 : FADE_MS);
    }, CONFIRM_MS);
  }, [setSlide, setSnippet, setAsked, reduced]);

  const decline = useCallback(() => {
    setAsked();
    setPhase("done");
  }, [setAsked]);

  if (phase === "ask") {
    return { phase: cardShows(loaded, asked, snippetOn, playerEnabled, busy) ? "ask" : null, turnOn, decline };
  }
  return { phase: phase === "done" ? null : phase, turnOn, decline };
}
