import { describe, expect, it } from "vitest";

import { withHeldRows } from "./heldRows";

describe("withHeldRows", () => {
  it("returns the window itself when nothing outside it is held", () => {
    const rows = [4, 5, 6];
    expect(withHeldRows(rows, [5, -1])).toBe(rows);
  });

  it("adds rows held above and below, in order", () => {
    expect(withHeldRows([4, 5, 6], [90, 1])).toEqual([1, 4, 5, 6, 90]);
  });

  it("adds a row held twice once", () => {
    expect(withHeldRows([4, 5], [9, 9])).toEqual([4, 5, 9]);
  });
});
