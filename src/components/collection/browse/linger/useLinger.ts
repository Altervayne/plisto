/*
 * Drives the linger machine for the shelf's front record: it arms on mount, on every stir and whenever the
 * front record or a switch changes, ticks on its own timer, and disarms at once on unmount. The record it
 * slides out is pinned to the front record of that moment, so a new front never inherits an out record.
 * The sound goes through the Browse voice; a snippet that ends on its own (its end, Esc, a media key,
 * the window losing focus) leaves the sound off until the next stir.
 */

// -- Framework Imports --
import { useCallback, useEffect, useRef, useState } from "react";

// -- State Imports --
import { usePlayerEnabled } from "../../../../state/player/store";
import {
  cutBrowseSnippet,
  fadeBrowseSnippet,
  startBrowseSnippet,
  useBrowseSnippetStore,
} from "../../../../state/collection/browseSnippet";

// -- Unit Imports --
import { LINGER_IDLE, lingerStep, nextDue } from "./lingerMachine";

// -- Type Imports --
import type { LingerConfig, LingerEvent } from "./lingerMachine";

export interface LingerOptions extends LingerConfig {
  /** The front record's album id, or null when the shelf is empty. */
  front: number | null;
}

export interface Linger {
  /** The front record's record is out. */
  out: boolean;
  /** Re-arms from the start: any wheel event, moving key or jump, the same record included. */
  stir: () => void;
  /** Cuts the sound before a play of the caller's own; the record stays out until the next stir. */
  stop: () => void;
  /** Hands the sound to a Play that may continue it: nothing is cut, and the record stays out. */
  decide: () => void;
}

/** The linger on the shelf's front record. */
export function useLinger({ front, slide, sound, motion }: LingerOptions): Linger {
  const [outFor, setOutFor] = useState<number | null>(null);
  const state = useRef(LINGER_IDLE);
  const timer = useRef<number | null>(null);
  const playerEnabled = usePlayerEnabled();
  const live = useRef({ front, cfg: { slide, sound, motion }, playerEnabled });
  live.current = { front, cfg: { slide, sound, motion }, playerEnabled };

  const send = useCallback((event: LingerEvent) => {
    const { front: at, cfg } = live.current;
    const step = lingerStep(state.current, event, cfg);
    state.current = step.state;
    let silent = false;
    step.effects.forEach((effect) => {
      if (effect === "slideOut") setOutFor(at);
      else if (effect === "slideBack") setOutFor(null);
      else if (effect === "fadeSound") fadeBrowseSnippet();
      else if (effect === "cutSound") cutBrowseSnippet();
      else if (effect === "startSound") {
        silent =
          at === null ||
          !startBrowseSnippet(at, { slide: cfg.slide, snippet: cfg.sound, playerEnabled: live.current.playerEnabled });
      }
    });
    if (timer.current !== null) window.clearTimeout(timer.current);
    timer.current = null;
    const due = nextDue(step.state, cfg);
    if (due !== null) {
      timer.current = window.setTimeout(
        () => send({ type: "tick", now: performance.now() }),
        Math.max(0, due - performance.now()),
      );
    }
    if (silent) send({ type: "ended" });
  }, []);

  const stir = useCallback(() => send({ type: "stir", now: performance.now() }), [send]);
  // A voice already fading after a stir is cut too, so nothing of it outlives the play.
  const stop = useCallback(() => {
    send({ type: "stop", kind: "instant" });
    cutBrowseSnippet();
  }, [send]);

  const decide = useCallback(() => send({ type: "decide" }), [send]);

  useEffect(stir, [front, slide, sound, motion, playerEnabled, stir]);

  // The voice went quiet without being asked: the linger stops until the next stir.
  useEffect(
    () =>
      useBrowseSnippetStore.subscribe((now, before) => {
        if (before.active && !now.active && state.current.phase === "sounding") send({ type: "ended" });
      }),
    [send],
  );

  useEffect(
    () => () => {
      if (timer.current !== null) window.clearTimeout(timer.current);
      timer.current = null;
      const step = lingerStep(state.current, { type: "leave" }, live.current.cfg);
      state.current = step.state;
      if (step.effects.includes("cutSound")) cutBrowseSnippet();
    },
    [],
  );

  return { out: outFor !== null && outFor === front, stir, stop, decide };
}
