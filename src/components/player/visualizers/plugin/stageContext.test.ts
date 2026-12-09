// -- Test Imports --
import { afterEach, describe, expect, it, vi } from "vitest";

// -- State Imports --
import { startCoverGlide } from "../../../../state/player/coverGlide";

// -- Unit Imports --
import { layoutSignature, measureLayout } from "./stageContext";

/** A stand-in element with a fixed box, optionally marked as the cover anchor. */
function box(left: number, top: number, width: number, height: number, anchor = false): HTMLElement {
  return {
    getBoundingClientRect: () => ({ left, top, width, height }) as DOMRect,
    hasAttribute: (name: string) => anchor && name === "data-cover-anchor",
  } as unknown as HTMLElement;
}

/** A stand-in control group, optionally inside chrome marked `data-faded`. */
function group(left: number, top: number, width: number, height: number, faded = false): HTMLElement {
  return {
    getBoundingClientRect: () => ({ left, top, width, height }) as DOMRect,
    closest: (selector: string) => (faded && selector === "[data-faded]" ? ({} as Element) : null),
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
    const layout = measureLayout(stage, { coverRef: { current: anchor } }, "corner", "show");
    expect(layout.cover).toEqual([440, 125, 400, 400]);
    expect(layout.radius).toBe(20);
    expect(layout.coverShown).toBe(false);
  });

  it("reads a real cover tile as shown", () => {
    vi.stubGlobal("getComputedStyle", () => ({ borderTopLeftRadius: "12px" }));
    const layout = measureLayout(stage, { coverRef: { current: box(48, 45, 104, 104) } }, "center", "show");
    expect(layout.cover).toEqual([48, 45, 104, 104]);
    expect(layout.coverShown).toBe(true);
  });

  it("reads no cover element as no cover shown, on a point at the centre", () => {
    const layout = measureLayout(stage, { coverRef: { current: null } }, "center", "show");
    expect(layout.cover).toEqual([640, 400, 1, 1]);
    expect(layout.coverShown).toBe(false);
  });

  it("takes a hush box by its own rect, skips an absent one, and never reads its words", () => {
    const wide = box(300, 500, 820, 160);
    const layout = measureLayout(stage, {
      coverRef: { current: null },
      hushBoxRefs: [{ current: wide }, { current: null }],
    }, "center", "show");
    expect(layout.hush).toEqual([[300, 500, 820, 160]]);
  });

  it("drops the hush rect once the box is gone, and the signature follows", () => {
    const ref: { current: HTMLElement | null } = { current: box(300, 500, 820, 160) };
    const refs = { coverRef: { current: null }, hushBoxRefs: [ref] };
    const shown = layoutSignature(measureLayout(stage, refs, "center", "show"));
    expect(shown).not.toBe("");
    expect(layoutSignature(measureLayout(stage, refs, "center", "show"))).toBe(shown);
    ref.current = null;
    const gone = measureLayout(stage, refs, "center", "show");
    expect(gone.hush).toEqual([]);
    expect(layoutSignature(gone)).not.toBe(shown);
  });

  it("reports a centered cover as its own tile", () => {
    vi.stubGlobal("getComputedStyle", () => ({ borderTopLeftRadius: "16px" }));
    const cover = box(440, 125, 400, 400);
    const layout = measureLayout(stage, { coverRef: { current: cover }, tileRef: { current: cover } }, "center", "show");
    expect(layout.place).toBe("center");
    expect(layout.tile).toEqual(layout.cover);
  });

  it("reports the corner tile beside the anchor the scenes frame on", () => {
    vi.stubGlobal("getComputedStyle", () => ({ borderTopLeftRadius: "20px" }));
    const refs = { coverRef: { current: box(440, 125, 400, 400, true) }, tileRef: { current: box(48, 45, 96, 96) } };
    const layout = measureLayout(stage, refs, "corner", "show");
    expect(layout.place).toBe("corner");
    expect(layout.cover).toEqual([440, 125, 400, 400]);
    expect(layout.tile).toEqual([48, 45, 96, 96]);
  });

  it("glides the cover frame during a move while the tile stays where it is drawn", () => {
    vi.stubGlobal("getComputedStyle", () => ({ borderTopLeftRadius: "16px" }));
    vi.spyOn(performance, "now").mockReturnValue(1050);
    const slot = box(10, 20, 1280, 800);
    const tile = box(48, 45, 96, 96);
    const refs = { coverRef: { current: tile }, tileRef: { current: tile } };
    startCoverGlide(refs.coverRef, {
      from: [440, 125, 400, 400],
      to: [440, 225, 400, 400],
      start: 1000,
      duration: 100,
      ease: (t) => t,
    });
    const gliding = measureLayout(slot, refs, "center", "show");
    expect(gliding.cover).toEqual([430, 155, 400, 400]);
    expect(gliding.tile).toEqual([38, 25, 96, 96]);
    vi.spyOn(performance, "now").mockReturnValue(1100);
    expect(measureLayout(slot, refs, "center", "show").cover).toEqual([38, 25, 96, 96]);
    vi.restoreAllMocks();
  });

  it("takes a real cover as the tile when no tile ref is given, and an anchor as no tile", () => {
    vi.stubGlobal("getComputedStyle", () => ({ borderTopLeftRadius: "12px" }));
    expect(measureLayout(stage, { coverRef: { current: box(48, 45, 104, 104) } }, "center", "show").tile).toEqual([
      48, 45, 104, 104,
    ]);
    expect(measureLayout(stage, { coverRef: { current: box(440, 125, 400, 400, true) } }, "corner", "show").tile).toBeNull();
  });

  it("reads the art as shown on a real tile only when the kind leaves it be", () => {
    vi.stubGlobal("getComputedStyle", () => ({ borderTopLeftRadius: "16px" }));
    const cover = box(440, 125, 400, 400);
    const refs = { coverRef: { current: cover }, tileRef: { current: cover } };
    expect(measureLayout(stage, refs, "center", "show").coverShown).toBe(true);
    expect(measureLayout(stage, refs, "center", "drawn").coverShown).toBe(false);
    expect(measureLayout(stage, refs, "center", "none").coverShown).toBe(false);
  });

  it("changes the signature when the tile moves or the place changes", () => {
    vi.stubGlobal("getComputedStyle", () => ({ borderTopLeftRadius: "12px" }));
    const tile: { current: HTMLElement | null } = { current: box(48, 45, 104, 104) };
    const refs = { coverRef: { current: box(440, 125, 400, 400, true) }, tileRef: tile };
    const before = layoutSignature(measureLayout(stage, refs, "corner", "show"));
    expect(layoutSignature(measureLayout(stage, refs, "center", "show"))).not.toBe(before);
    tile.current = box(48, 160, 104, 104);
    expect(layoutSignature(measureLayout(stage, refs, "corner", "show"))).not.toBe(before);
  });

  it("lists the control groups by role in a fixed order, and drops an absent or empty one", () => {
    const refs = {
      coverRef: { current: null },
      controlRefs: {
        upNext: { current: group(96, 710, 200, 48) },
        trailing: { current: group(996, 716, 188, 36) },
        transport: { current: group(562, 706, 156, 56) },
        seek: { current: null },
        leading: { current: group(0, 0, 0, 0) },
      },
    };
    expect(measureLayout(stage, refs, "center", "show").controls).toEqual([
      { role: "transport", rect: [562, 706, 156, 56], shown: true },
      { role: "trailing", rect: [996, 716, 188, 36], shown: true },
      { role: "upNext", rect: [96, 710, 200, 48], shown: true },
    ]);
  });

  it("reads a group inside faded chrome as not shown, relative to the slot", () => {
    const slot = box(10, 20, 1280, 800);
    const refs = { coverRef: { current: null }, controlRefs: { seek: { current: group(340, 677, 620, 35, true) } } };
    expect(measureLayout(slot, refs, "center", "show").controls).toEqual([
      { role: "seek", rect: [330, 657, 620, 35], shown: false },
    ]);
  });

  it("changes the signature when a group comes, goes or fades", () => {
    const glance: { current: HTMLElement | null } = { current: null };
    const refs = { coverRef: { current: null }, controlRefs: { upNext: glance } };
    const none = layoutSignature(measureLayout(stage, refs, "center", "show"));
    glance.current = group(96, 710, 200, 48);
    const shown = layoutSignature(measureLayout(stage, refs, "center", "show"));
    expect(shown).not.toBe(none);
    glance.current = group(96, 710, 200, 48, true);
    const faded = layoutSignature(measureLayout(stage, refs, "center", "show"));
    expect(faded).not.toBe(shown);
    glance.current = null;
    expect(layoutSignature(measureLayout(stage, refs, "center", "show"))).toBe(none);
  });
});
