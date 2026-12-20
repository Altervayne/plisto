// -- Test Imports --
import { describe, expect, it } from "vitest";

// -- Unit Imports --
import { inGrace, pointerWakes, WAKE_GRACE_MS, WAKE_MOVE_PX } from "./galleryWake";

describe("pointerWakes", () => {
  it("does not wake without a resting point", () => {
    expect(pointerWakes(null, { x: 500, y: 500 })).toBe(false);
  });

  it("ignores jitter inside the threshold", () => {
    expect(pointerWakes({ x: 100, y: 100 }, { x: 100 + WAKE_MOVE_PX - 1, y: 100 })).toBe(false);
    expect(pointerWakes({ x: 100, y: 100 }, { x: 100, y: 100 })).toBe(false);
  });

  it("wakes once the pointer has travelled past it, in any direction", () => {
    expect(pointerWakes({ x: 100, y: 100 }, { x: 100, y: 100 + WAKE_MOVE_PX + 1 })).toBe(true);
    expect(pointerWakes({ x: 100, y: 100 }, { x: 90, y: 92 })).toBe(true);
  });
});

describe("inGrace", () => {
  it("holds for the grace window, then ends", () => {
    expect(inGrace(1000, 1000 + WAKE_GRACE_MS - 1)).toBe(true);
    expect(inGrace(1000, 1000 + WAKE_GRACE_MS)).toBe(false);
  });
});
