// -- Test Imports --
import { describe, expect, it } from "vitest";

// -- Unit Imports --
import { flipFrom } from "./sleeveFlip";

const room = { left: 0, top: 0, width: 1000, height: 600 };

describe("flipFrom", () => {
  it("is the identity for a cover already in the slot", () => {
    const cover = { left: 500, top: 100, width: 400, height: 400 };
    expect(flipFrom(cover, room, 400)).toEqual({ x: 0, y: 0, scale: 1 });
  });

  it("offsets the centres and scales by the widths", () => {
    const cover = { left: 100, top: 50, width: 200, height: 200 };
    expect(flipFrom(cover, room, 400)).toEqual({ x: 200 - 700, y: 150 - 300, scale: 0.5 });
  });

  it("gives nothing without a width to scale", () => {
    expect(flipFrom({ left: 0, top: 0, width: 0, height: 0 }, room, 400)).toBeNull();
    expect(flipFrom({ left: 0, top: 0, width: 10, height: 10 }, room, 0)).toBeNull();
  });
});
