// -- Test Imports --
import { beforeEach, describe, expect, it } from "vitest";

// -- State Imports --
import { mayDraw, nextHeld, useSpinSession } from "./spinSession";

describe("the held spin pick", () => {
  beforeEach(() => useSpinSession.setState({ picks: {} }));

  it("keeps a pick still in the library without drawing again", () => {
    let draws = 0;
    const draw = () => {
      draws += 1;
      return `a${draws}`;
    };
    const first = nextHeld(null, () => true, draw);
    expect(first).toBe("a1");
    expect(nextHeld(first, () => true, draw)).toBe("a1");
    expect(draws).toBe(1);
  });

  it("draws again when the held one has left the library", () => {
    expect(nextHeld("a1", (key) => key !== "a1", () => "p2")).toBe("p2");
  });

  it("keeps one pick per box", () => {
    useSpinSession.getState().hold("spin", "a1");
    useSpinSession.getState().hold("spin:b", "s4");
    expect(useSpinSession.getState().picks).toEqual({ spin: "a1", "spin:b": "s4" });
  });
});

describe("when a box may draw", () => {
  const ready = { libraryLoaded: true, historyRead: true, running: false };

  it("draws once the library and the recent plays have both been read", () => {
    expect(mayDraw(ready)).toBe(true);
    expect(mayDraw({ ...ready, libraryLoaded: false })).toBe(false);
  });

  it("waits for the recent plays, so the first pick still steers away from them", () => {
    expect(mayDraw({ ...ready, historyRead: false })).toBe(false);
  });

  it("holds a redraw until a run has landed, so shelf and caption name the same pick", () => {
    expect(mayDraw({ ...ready, running: true })).toBe(false);
  });
});
