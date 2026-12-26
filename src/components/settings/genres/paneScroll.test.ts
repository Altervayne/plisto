// -- Test Imports --
import { describe, expect, it } from "vitest";

// -- Unit Imports --
import { nextPaneTop, revealDelta } from "./paneScroll";

const short = { tools: 50, view: 600, pane: 300 };
const tall = { tools: 50, view: 600, pane: 900 };

describe("nextPaneTop", () => {
  it("holds a short pane under the search row", () => {
    expect(nextPaneTop(50, 200, short)).toBe(50);
    expect(nextPaneTop(50, -200, short)).toBe(50);
  });

  it("scrolls a tall pane with the page to its end, then back to its top", () => {
    expect(nextPaneTop(50, 100, tall)).toBe(-50);
    expect(nextPaneTop(-50, 1000, tall)).toBe(-320);
    expect(nextPaneTop(-320, -100, tall)).toBe(-220);
    expect(nextPaneTop(-220, -1000, tall)).toBe(50);
  });

  it("puts a pane opened afresh at its top, and one that shrank back in range", () => {
    expect(nextPaneTop(Infinity, 0, tall)).toBe(50);
    expect(nextPaneTop(-320, 0, short)).toBe(50);
  });
});

describe("revealDelta", () => {
  const view = { top: 100, bottom: 700 };

  it("leaves an element in view alone", () => {
    expect(revealDelta({ top: 300, bottom: 330 }, view, 80)).toBe(0);
  });

  it("scrolls up clear of what sticks to the top", () => {
    expect(revealDelta({ top: 150, bottom: 180 }, view, 80)).toBe(-30);
  });

  it("scrolls down to the end of an element, never past its top", () => {
    expect(revealDelta({ top: 690, bottom: 720 }, view, 80)).toBe(76);
    expect(revealDelta({ top: 400, bottom: 1400 }, view, 80)).toBe(220);
  });
});
