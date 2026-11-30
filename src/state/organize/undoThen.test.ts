// -- Test Imports --
import { describe, expect, it, vi } from "vitest";

// -- Unit Imports --
import { undoThen } from "./undoThen";

describe("undoThen", () => {
  it("drops the receipt only once the undo landed", async () => {
    const undone = vi.fn();
    const kept = vi.fn();
    await undoThen(async () => true, undone, kept);
    expect(undone).toHaveBeenCalledOnce();
    expect(kept).not.toHaveBeenCalled();
  });

  it("keeps the receipt and reports when the undo did not run", async () => {
    const undone = vi.fn();
    const kept = vi.fn();
    await undoThen(async () => false, undone, kept);
    expect(undone).not.toHaveBeenCalled();
    expect(kept).toHaveBeenCalledOnce();
  });
});
