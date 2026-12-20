import { describe, expect, it } from "vitest";
import { NEEDLE_OUT, needleStep } from "./needleMachine";
import { GROOVES } from "./needleMath";
import type { NeedleEvent, NeedleState } from "./needleMachine";

function run(events: NeedleEvent[], from: NeedleState = NEEDLE_OUT) {
  let state = from;
  const effects: string[] = [];
  for (const e of events) {
    const step = needleStep(state, e);
    state = step.state;
    effects.push(...step.effects.map((x) => x.kind));
  }
  return { state, effects };
}

const reached = run([
  { type: "grabRecord" },
  { type: "moveRecord", pull: 0.9 },
  { type: "releaseRecord" },
]).state;
const playing = run(
  [
    { type: "grabArm" },
    { type: "moveArm", radius: 0.3 },
    { type: "releaseArm" },
  ],
  reached,
).state;

describe("pulling the record", () => {
  it("hushes the linger's snippet as the record is taken", () => {
    const { state, effects } = run([{ type: "grabRecord" }]);
    expect(state.phase).toBe("pulling");
    expect(effects).toEqual(["hush"]);
  });

  it("rests fully out past the threshold", () => {
    expect(reached).toMatchObject({
      phase: "reached",
      pull: 1,
      radius: GROOVES.rest,
    });
  });

  it("slides back when let go before the threshold", () => {
    const { state } = run([
      { type: "grabRecord" },
      { type: "moveRecord", pull: 0.7 },
      { type: "releaseRecord" },
    ]);
    expect(state).toEqual(NEEDLE_OUT);
  });

  it("ignores record moves while nothing holds it", () => {
    expect(run([{ type: "moveRecord", pull: 0.5 }]).state).toEqual(NEEDLE_OUT);
  });
});

describe("dropping the needle", () => {
  it("plays from where the arm is let go on the grooves", () => {
    const step = run(
      [
        { type: "grabArm" },
        { type: "moveArm", radius: 0.3 },
        { type: "releaseArm" },
      ],
      reached,
    );
    expect(step.state.phase).toBe("playing");
    expect(needleStep(step.state, { type: "ended" }).state.phase).toBe(
      "reached",
    );
    const drop = needleStep(
      { ...reached, phase: "dragging", radius: 0.3 },
      { type: "releaseArm" },
    );
    expect(drop.effects).toEqual([{ kind: "play", radius: 0.3 }]);
  });

  it("goes back to its rest when let go off the grooves, playing nothing", () => {
    const { state, effects } = run(
      [
        { type: "grabArm" },
        { type: "moveArm", radius: 0.55 },
        { type: "releaseArm" },
      ],
      reached,
    );
    expect(state).toMatchObject({ phase: "reached", radius: GROOVES.rest });
    expect(effects).toEqual([]);
  });

  it("clamps the dragged arm between the label and its rest", () => {
    const { state } = run(
      [{ type: "grabArm" }, { type: "moveArm", radius: 0.01 }],
      reached,
    );
    expect(state.radius).toBe(GROOVES.inner);
  });

  it("lifts a playing needle when the arm is taken again", () => {
    const { state, effects } = run([{ type: "grabArm" }], playing);
    expect(state.phase).toBe("dragging");
    expect(effects).toEqual(["stop"]);
  });

  it("does not take the arm before the record rests out", () => {
    expect(run([{ type: "grabArm" }]).state).toEqual(NEEDLE_OUT);
  });
});

describe("pushing the record back", () => {
  it("stops the needle and retracts when pushed past the threshold", () => {
    const { state, effects } = run(
      [
        { type: "grabRecord" },
        { type: "moveRecord", pull: 0.55 },
        { type: "releaseRecord" },
      ],
      playing,
    );
    expect(effects).toEqual(["stop"]);
    expect(state).toEqual(NEEDLE_OUT);
  });

  it("settles fully out again when barely pushed", () => {
    const { state } = run(
      [
        { type: "grabRecord" },
        { type: "moveRecord", pull: 0.9 },
        { type: "releaseRecord" },
      ],
      reached,
    );
    expect(state.phase).toBe("reached");
  });
});

describe("retract and settle", () => {
  it("retracts from anywhere, stopping a playing needle", () => {
    expect(run([{ type: "retract" }], playing)).toEqual({
      state: NEEDLE_OUT,
      effects: ["stop"],
    });
    expect(run([{ type: "retract" }], reached)).toEqual({
      state: NEEDLE_OUT,
      effects: [],
    });
  });

  it("settles for Play without stopping the drop", () => {
    expect(run([{ type: "settle" }], playing)).toEqual({
      state: NEEDLE_OUT,
      effects: [],
    });
  });
});
