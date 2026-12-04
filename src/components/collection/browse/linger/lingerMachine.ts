/*
 * The linger state machine: the shelf comes to rest on a record, the record slides out, then the sound
 * starts. Pure: the caller injects the clock through each event and performs the effects it returns.
 * Any stir (wheel, handled key, neighbour click, rail jump) re-arms from the start, even on the same
 * index; a stop (even before the record is out) leaves the sound off until the next stir.
 */

// -- Unit Imports --
import { LINGER, SOUND_AT_MS } from "./lingerTiming";

export type LingerPhase = "idle" | "arming" | "out" | "sounding" | "stopped";

/** What the caller must do; the machine never touches the DOM or the engine. */
export type LingerEffect = "slideOut" | "slideBack" | "startSound" | "fadeSound" | "cutSound";

export interface LingerState {
  phase: LingerPhase;
  /** The clock of the stir the current linger counts from. */
  since: number;
}

/**
 * The switches: with the feature off (slide) nothing arms; with the sound off the record is the whole cue.
 * `motion` false (reduced motion) drops the record effects only; the timing and the sound are unchanged.
 */
export interface LingerConfig {
  slide: boolean;
  sound: boolean;
  motion: boolean;
}

export type LingerEvent =
  | { type: "stir"; now: number }
  | { type: "tick"; now: number }
  | { type: "stop"; kind: "fade" | "instant" }
  | { type: "ended" }
  | { type: "decide" }
  | { type: "leave" };

export const LINGER_IDLE: LingerState = { phase: "idle", since: 0 };

export interface LingerStep {
  state: LingerState;
  effects: LingerEffect[];
}

const VISUAL: LingerEffect[] = ["slideOut", "slideBack"];

const recordOut = (phase: LingerPhase) => phase === "out" || phase === "sounding" || phase === "stopped";

function stir(state: LingerState, now: number, cfg: LingerConfig): LingerStep {
  const effects: LingerEffect[] = [];
  if (state.phase === "sounding") effects.push("fadeSound");
  if (recordOut(state.phase)) effects.push("slideBack");
  return { state: cfg.slide ? { phase: "arming", since: now } : { phase: "idle", since: now }, effects };
}

function tick(state: LingerState, now: number, cfg: LingerConfig): LingerStep {
  let { phase } = state;
  const effects: LingerEffect[] = [];
  const held = now - state.since;
  if (phase === "arming" && held >= LINGER.recordMs) {
    phase = "out";
    effects.push("slideOut");
  }
  if (phase === "out" && cfg.sound && held >= SOUND_AT_MS) {
    phase = "sounding";
    effects.push("startSound");
  }
  return { state: { phase, since: state.since }, effects };
}

function stop(state: LingerState, kind: "fade" | "instant"): LingerStep {
  if (state.phase === "sounding") {
    return { state: { ...state, phase: "stopped" }, effects: [kind === "fade" ? "fadeSound" : "cutSound"] };
  }
  if (state.phase === "arming" || state.phase === "out") return { state: { ...state, phase: "stopped" }, effects: [] };
  return { state, effects: [] };
}

/** The next state and the effects to perform for one event. */
export function lingerStep(state: LingerState, event: LingerEvent, cfg: LingerConfig): LingerStep {
  const r = step(state, event, cfg);
  return cfg.motion ? r : { ...r, effects: r.effects.filter((e) => !VISUAL.includes(e)) };
}

function step(state: LingerState, event: LingerEvent, cfg: LingerConfig): LingerStep {
  switch (event.type) {
    case "stir":
      return stir(state, event.now, cfg);
    case "tick":
      return tick(state, event.now, cfg);
    case "stop":
      return stop(state, event.kind);
    case "ended":
      return { state: state.phase === "sounding" ? { ...state, phase: "stopped" } : state, effects: [] };
    case "decide":
      // The decision owns the sound from here: it may continue it, so no effect.
      return { state: { ...LINGER_IDLE, since: state.since }, effects: [] };
    case "leave":
      return { state: { ...LINGER_IDLE, since: state.since }, effects: state.phase === "sounding" ? ["cutSound"] : [] };
  }
}

/** The next tick time for the state, or null when nothing is pending. */
export function nextDue(state: LingerState, cfg: LingerConfig): number | null {
  if (state.phase === "arming") return state.since + LINGER.recordMs;
  if (state.phase === "out" && cfg.sound) return state.since + SOUND_AT_MS;
  return null;
}
