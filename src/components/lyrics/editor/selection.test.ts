import { describe, expect, it } from "vitest";
import { moveSelection, rebindOf } from "./selection";

describe("moveSelection", () => {
  const start = { seq: 4, kind: "pick" as const };

  it("grows on a move and records why", () => {
    expect(moveSelection(start, 2, 3, "advance")).toEqual({ seq: 5, kind: "advance" });
    expect(moveSelection(start, 3, 1, "pick")).toEqual({ seq: 5, kind: "pick" });
  });

  it("stays the same object when the highlight did not move, as when rows renumber", () => {
    expect(moveSelection(start, 3, 3, "pick")).toBe(start);
    expect(moveSelection(start, 3, 3, "advance")).toBe(start);
  });
});

describe("rebindOf", () => {
  it("keeps the line while the signal is unchanged", () => {
    expect(rebindOf(4, { seq: 4, kind: "pick" })).toBe("keep");
    expect(rebindOf(4, { seq: 4, kind: "advance" })).toBe("keep");
  });

  it("follows an advance quietly and announces a pick", () => {
    expect(rebindOf(4, { seq: 5, kind: "advance" })).toBe("follow");
    expect(rebindOf(4, { seq: 5, kind: "pick" })).toBe("announce");
  });

  it("follows a renumbering by never seeing a new signal", () => {
    const sel = { seq: 7, kind: "advance" as const };
    const renumbered = moveSelection(sel, 6, 6, "pick");
    expect(rebindOf(7, renumbered)).toBe("keep");
  });
});
