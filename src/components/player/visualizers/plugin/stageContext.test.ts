// -- Test Imports --
import { afterEach, describe, expect, it, vi } from "vitest";

// -- Unit Imports --
import { measureLayout } from "./stageContext";

/** A stand-in element with a fixed box, optionally marked as the cover anchor. */
function box(left: number, top: number, width: number, height: number, anchor = false): HTMLElement {
  return {
    getBoundingClientRect: () => ({ left, top, width, height }) as DOMRect,
    hasAttribute: (name: string) => anchor && name === "data-cover-anchor",
  } as unknown as HTMLElement;
}

const stage = box(0, 0, 1280, 800);

afterEach(() => {
  vi.unstubAllGlobals();
});

describe("measureLayout", () => {
  it("hands the scenes the anchor as their cover, marked as not shown", () => {
    vi.stubGlobal("getComputedStyle", () => ({ borderTopLeftRadius: "20px" }));
    const anchor = box(440, 125, 400, 400, true);
    const layout = measureLayout(stage, { coverRef: { current: anchor } });
    expect(layout.cover).toEqual([440, 125, 400, 400]);
    expect(layout.radius).toBe(20);
    expect(layout.coverShown).toBe(false);
  });

  it("reads a real cover tile as shown", () => {
    vi.stubGlobal("getComputedStyle", () => ({ borderTopLeftRadius: "12px" }));
    const layout = measureLayout(stage, { coverRef: { current: box(48, 45, 104, 104) } });
    expect(layout.cover).toEqual([48, 45, 104, 104]);
    expect(layout.coverShown).toBe(true);
  });

  it("reads no cover element as no cover shown, on a point at the centre", () => {
    const layout = measureLayout(stage, { coverRef: { current: null } });
    expect(layout.cover).toEqual([640, 400, 1, 1]);
    expect(layout.coverShown).toBe(false);
  });
});
