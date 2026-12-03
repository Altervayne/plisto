// -- Test Imports --
import { describe, expect, it } from "vitest";

// -- Unit Imports --
import { pointerListeners, reorderStep } from "./arrangeKeys";

describe("the arranged box's keys", () => {
  it("keeps the pointer drag and drops the sensor's key handler", () => {
    const onPointerDown = () => {};
    const kept = pointerListeners({ onPointerDown, onKeyDown: () => {} });
    expect(kept).toEqual({ onPointerDown });
    expect(pointerListeners(undefined)).toEqual({});
  });

  it("reorders on Ctrl+Arrow only", () => {
    expect(reorderStep("ArrowLeft", true)).toBe(-1);
    expect(reorderStep("ArrowUp", true)).toBe(-1);
    expect(reorderStep("ArrowRight", true)).toBe(1);
    expect(reorderStep("ArrowDown", true)).toBe(1);
    expect(reorderStep("ArrowRight", false)).toBe(0);
    expect(reorderStep("Enter", false)).toBe(0);
    expect(reorderStep(" ", false)).toBe(0);
  });
});
