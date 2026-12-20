/*
 * The needle drop's state machine, pure: the record slid out, pulled further by its rim, resting fully
 * out with the tonearm beside it, the arm dragged across the grooves, the snippet playing from the drop,
 * and the record pushed back in. The caller performs the effects it returns. Taking the record or the
 * arm lifts the needle, so nothing sounds while either is held.
 */

// -- Unit Imports --
import { GROOVES, armRadius, onGrooves, settlePull } from "./needleMath";

export type NeedlePhase =
  "out" | "pulling" | "reached" | "dragging" | "playing" | "pushing";

export interface NeedleState {
  phase: NeedlePhase;
  /** 0 at the linger slide, 1 fully out. */
  pull: number;
  /** The pull when the record was taken; a move counts from it. */
  from: number;
  /** The arm's radius, in record diameters. */
  radius: number;
}

export type NeedleEvent =
  | { type: "grabRecord" }
  | { type: "moveRecord"; pull: number }
  | { type: "releaseRecord" }
  | { type: "grabArm" }
  | { type: "moveArm"; radius: number }
  | { type: "releaseArm" }
  /** The needle's snippet went quiet: its end, Esc, a refused start, or a play elsewhere. */
  | { type: "ended" }
  /** A focus move, the wheel or a key put the record back. */
  | { type: "retract" }
  /** Play took the album: the record goes back and a playing drop carries on in the Player. */
  | { type: "settle" };

/**
 * `hush` silences the linger's snippet as the record is first taken; `stop` silences the needle's own;
 * `play` drops the needle at a radius.
 */
export type NeedleEffect =
  { kind: "hush" } | { kind: "stop" } | { kind: "play"; radius: number };

export interface NeedleStep {
  state: NeedleState;
  effects: NeedleEffect[];
}

export const NEEDLE_OUT: NeedleState = {
  phase: "out",
  pull: 0,
  from: 0,
  radius: GROOVES.rest,
};

const REACHED: NeedleState = {
  phase: "reached",
  pull: 1,
  from: 1,
  radius: GROOVES.rest,
};

const same = (state: NeedleState): NeedleStep => ({ state, effects: [] });

/** The next state and the effects to perform for one event. */
export function needleStep(state: NeedleState, event: NeedleEvent): NeedleStep {
  const { phase } = state;
  switch (event.type) {
    case "grabRecord":
      if (phase === "out")
        return {
          state: { ...state, phase: "pulling", from: state.pull },
          effects: [{ kind: "hush" }],
        };
      if (phase === "reached" || phase === "playing") {
        return {
          state: {
            ...state,
            phase: "pushing",
            from: state.pull,
            radius: GROOVES.rest,
          },
          effects: phase === "playing" ? [{ kind: "stop" }] : [],
        };
      }
      return same(state);
    case "moveRecord":
      return phase === "pulling" || phase === "pushing"
        ? same({ ...state, pull: event.pull })
        : same(state);
    case "releaseRecord":
      if (phase !== "pulling" && phase !== "pushing") return same(state);
      return same(settlePull(state.pull) === 1 ? REACHED : NEEDLE_OUT);
    case "grabArm":
      if (phase === "reached") return same({ ...state, phase: "dragging" });
      if (phase === "playing")
        return {
          state: { ...state, phase: "dragging" },
          effects: [{ kind: "stop" }],
        };
      return same(state);
    case "moveArm":
      return phase === "dragging"
        ? same({ ...state, radius: armRadius(event.radius) })
        : same(state);
    case "releaseArm":
      if (phase !== "dragging") return same(state);
      if (!onGrooves(state.radius)) return same(REACHED);
      return {
        state: { ...state, phase: "playing" },
        effects: [{ kind: "play", radius: state.radius }],
      };
    case "ended":
      return phase === "playing" ? same(REACHED) : same(state);
    case "retract":
      if (phase === "out") return same(state);
      return {
        state: NEEDLE_OUT,
        effects: phase === "playing" ? [{ kind: "stop" }] : [],
      };
    case "settle":
      return same(NEEDLE_OUT);
  }
}
