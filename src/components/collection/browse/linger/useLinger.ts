/*
 * Drives the linger machine for the shelf's front record: it arms on mount, on every stir and whenever the
 * front record or a switch changes, ticks on its own timer, and disarms at once on unmount. The record it
 * slides out is pinned to the front record of that moment, so a new front never inherits an out record.
 */

// -- Framework Imports --
import { useCallback, useEffect, useRef, useState } from "react";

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
}

/** The linger on the shelf's front record. */
export function useLinger({ front, slide, sound, motion }: LingerOptions): Linger {
  const [outFor, setOutFor] = useState<number | null>(null);
  const state = useRef(LINGER_IDLE);
  const timer = useRef<number | null>(null);
  const live = useRef({ front, cfg: { slide, sound, motion } });
  live.current = { front, cfg: { slide, sound, motion } };

  const send = useCallback((event: LingerEvent) => {
    const { front: at, cfg } = live.current;
    const step = lingerStep(state.current, event, cfg);
    state.current = step.state;
    step.effects.forEach((effect) => {
      if (effect === "slideOut") setOutFor(at);
      else if (effect === "slideBack") setOutFor(null);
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
  }, []);

  const stir = useCallback(() => send({ type: "stir", now: performance.now() }), [send]);

  useEffect(stir, [front, slide, sound, motion, stir]);

  useEffect(
    () => () => {
      if (timer.current !== null) window.clearTimeout(timer.current);
      timer.current = null;
      state.current = lingerStep(state.current, { type: "leave" }, live.current.cfg).state;
    },
    [],
  );

  return { out: outFor !== null && outFor === front, stir };
}
