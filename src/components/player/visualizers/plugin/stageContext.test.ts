// -- Test Imports --
import { afterEach, describe, expect, it, vi } from "vitest";

// -- Unit Imports --
import { hushSignature, measureLayout } from "./stageContext";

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

  it("takes a hush box by its own rect, skips an absent one, and never reads its words", () => {
    const wide = box(300, 500, 820, 160);
    const layout = measureLayout(stage, {
      coverRef: { current: null },
      hushBoxRefs: [{ current: wide }, { current: null }],
    });
    expect(layout.hush).toEqual([[300, 500, 820, 160]]);
  });

  it("drops the hush rect once the box is gone, and the signature follows", () => {
    const ref: { current: HTMLElement | null } = { current: box(300, 500, 820, 160) };
    const refs = { coverRef: { current: null }, hushBoxRefs: [ref] };
    const shown = hushSignature(measureLayout(stage, refs));
    expect(shown).not.toBe("");
    expect(hushSignature(measureLayout(stage, refs))).toBe(shown);
    ref.current = null;
    const gone = measureLayout(stage, refs);
    expect(gone.hush).toEqual([]);
    expect(hushSignature(gone)).not.toBe(shown);
  });
});
