// -- Test Imports --
import { describe, expect, it } from "vitest";

// -- Unit Imports --
import { TURN_SECS, createTurn, faceAt, stepTurn } from "./turn";

const DT = 1 / 60;

describe("faceAt", () => {
  it("shows the cover's face whole before any beat", () => {
    expect(faceAt(createTurn(), 50, 100)).toEqual([0, 1]);
  });

  it("turns a ring outward: past it the new face, ahead of it the old one, in it a squeezed stone", () => {
    const s = createTurn();
    stepTurn(s, 1, 0);
    for (let i = 0; i < 30; i++) stepTurn(s, 0, DT);
    const speed = 100;
    const front = s.waves[0].age * speed;
    expect(faceAt(s, front - TURN_SECS * speed - 1, speed)).toEqual([1, 1]);
    expect(faceAt(s, front + 1, speed)).toEqual([0, 1]);
    const [, mid] = faceAt(s, front - (TURN_SECS * speed) / 2, speed);
    expect(mid).toBeLessThan(0.2);
  });

  it("turns back on the next beat, and keeps only the last three rings", () => {
    const s = createTurn();
    for (let k = 0; k < 5; k++) {
      stepTurn(s, 1, 0);
      for (let i = 0; i < 60; i++) stepTurn(s, 0, DT);
    }
    expect(s.waves.length).toBe(3);
    expect(faceAt(s, 0, 100)).toEqual([s.face, 1]);
  });

  it("never turns under Calm, where the beat reads 0", () => {
    const s = createTurn();
    for (let i = 0; i < 600; i++) stepTurn(s, 0, DT);
    expect(s.waves.length).toBe(0);
    expect(faceAt(s, 10, 100)).toEqual([0, 1]);
  });
});
