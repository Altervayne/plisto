// -- Test Imports --
import { describe, expect, it } from "vitest";

// -- Unit Imports --
import { FOCUS_HOST_SELECTOR, findFocusHost, isTriggerShown } from "./tooltipVisibility";

describe("isTriggerShown", () => {
  it("is true for a sized, intersecting trigger", () => {
    expect(isTriggerShown({ isIntersecting: true, boundingClientRect: { width: 40, height: 20 } })).toBe(true);
  });

  it("is false when nothing intersects, as after an ancestor goes hidden or scrolls away", () => {
    expect(isTriggerShown({ isIntersecting: false, boundingClientRect: { width: 40, height: 20 } })).toBe(false);
  });

  it("is false for an empty rect even when reported as intersecting", () => {
    expect(isTriggerShown({ isIntersecting: true, boundingClientRect: { width: 0, height: 0 } })).toBe(false);
    expect(isTriggerShown({ isIntersecting: true, boundingClientRect: { width: 40, height: 0 } })).toBe(false);
  });
});

describe("findFocusHost", () => {
  it("returns what the parent's closest lookup finds, using the focusable selector", () => {
    const host = { tag: "button" };
    let asked = "";
    const node = {
      parentElement: {
        closest: (selector: string) => {
          asked = selector;
          return host;
        },
      },
    };
    expect(findFocusHost(node)).toBe(host);
    expect(asked).toBe(FOCUS_HOST_SELECTOR);
  });

  it("returns null with no focusable ancestor or no parent", () => {
    expect(findFocusHost({ parentElement: { closest: () => null } })).toBeNull();
    expect(findFocusHost({ parentElement: null })).toBeNull();
  });
});
