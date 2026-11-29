// -- Test Imports --
import { beforeEach, describe, expect, it, vi } from "vitest";

// -- Unit Imports --
import { rowRatingKeyHandler } from "./rowRatingKeyHandler";

// -- State Imports --
import { heartTracks, rateTracks } from "../../state/ratings/applyRating";

// -- Utils Imports --
import { inTextEntry, menuOpen, modalOpen } from "../../lib/keyScope";

// -- Type Imports --
import type { KeyboardEvent } from "react";
import type { TrackRow } from "../../types";

const h = vi.hoisted(() => ({ gone: new Set<number>([9]) }));

vi.mock("../../state/ratings/applyRating", () => ({
  rateableTracks: (ids: Iterable<number>) => [...ids].filter((id) => !h.gone.has(id)).map((id) => ({ id })),
  rateTracks: vi.fn(),
  heartTracks: vi.fn(),
}));
vi.mock("../../lib/keyScope", () => ({ inTextEntry: vi.fn(), menuOpen: vi.fn(), modalOpen: vi.fn() }));

const ids = (call: unknown[]) => (call[0] as Pick<TrackRow, "id">[]).map((t) => t.id);

/** A keydown on a row: `inside` false models a key that landed outside the row, as a hovered row sees none. */
function press(key: string, code: string, over: Record<string, unknown> = {}, inside = true) {
  const preventDefault = vi.fn();
  const e = {
    key,
    code,
    shiftKey: false,
    ctrlKey: false,
    metaKey: false,
    altKey: false,
    repeat: false,
    defaultPrevented: false,
    target: {},
    currentTarget: { contains: () => inside },
    preventDefault,
    ...over,
  };
  return { e: e as unknown as KeyboardEvent<HTMLElement>, preventDefault };
}

const digit = (n: number, over: Record<string, unknown> = {}) => press(String(n), `Digit${n}`, over);

beforeEach(() => {
  vi.clearAllMocks();
});

describe("rowRatingKeyHandler", () => {
  it("rates the focused row that is outside the selection, alone", () => {
    const keys = rowRatingKeyHandler(2, { getSelection: () => new Set([5, 6]) });
    const { e, preventDefault } = digit(3);
    keys(e);
    expect(preventDefault).toHaveBeenCalled();
    expect(vi.mocked(rateTracks).mock.calls).toHaveLength(1);
    expect(ids(vi.mocked(rateTracks).mock.calls[0])).toEqual([2]);
    expect(vi.mocked(rateTracks).mock.calls[0][1]).toBe(3);
  });

  it("rates the whole selection when the focused row is in it", () => {
    const keys = rowRatingKeyHandler(5, { getSelection: () => new Set([5, 6, 7]) });
    keys(digit(4).e);
    expect(ids(vi.mocked(rateTracks).mock.calls[0])).toEqual([5, 6, 7]);
  });

  it("clears with 0 and hearts with L, over the same targets", () => {
    const keys = rowRatingKeyHandler(5, { getSelection: () => new Set([5, 6]) });
    keys(digit(0).e);
    expect(vi.mocked(rateTracks).mock.calls[0][1]).toBe(0);
    keys(press("l", "KeyL").e);
    expect(ids(vi.mocked(heartTracks).mock.calls[0])).toEqual([5, 6]);
  });

  it("reads the keypad, and ignores Shift on the digits", () => {
    const keys = rowRatingKeyHandler(2);
    keys(press("&", "Digit1", { shiftKey: true }).e);
    keys(press("2", "Numpad2").e);
    expect(vi.mocked(rateTracks).mock.calls.map((c) => c[1])).toEqual([1, 2]);
  });

  it("leaves keypad navigation keys alone with NumLock off", () => {
    const keys = rowRatingKeyHandler(2);
    const { e, preventDefault } = press("End", "Numpad1");
    keys(e);
    expect(preventDefault).not.toHaveBeenCalled();
    expect(rateTracks).not.toHaveBeenCalled();
  });

  it("does nothing for a key that did not land in the row, as with a hovered row", () => {
    const keys = rowRatingKeyHandler(2);
    const { e, preventDefault } = press("3", "Digit3", {}, false);
    keys(e);
    expect(preventDefault).not.toHaveBeenCalled();
    expect(rateTracks).not.toHaveBeenCalled();
  });

  it("does nothing on a gone row, even inside a selection", () => {
    const keys = rowRatingKeyHandler(9, { getSelection: () => new Set([9, 1]) });
    keys(digit(3).e);
    keys(press("l", "KeyL").e);
    expect(rateTracks).not.toHaveBeenCalled();
    expect(heartTracks).not.toHaveBeenCalled();
  });

  it("yields to modifiers, held keys, a consumed key, typing, menus and modals", () => {
    const keys = rowRatingKeyHandler(2);
    keys(digit(1, { ctrlKey: true }).e);
    keys(digit(1, { metaKey: true }).e);
    keys(digit(1, { altKey: true }).e);
    keys(digit(1, { repeat: true }).e);
    keys(digit(1, { defaultPrevented: true }).e);
    vi.mocked(inTextEntry).mockReturnValueOnce(true);
    keys(digit(1).e);
    vi.mocked(menuOpen).mockReturnValueOnce(true);
    keys(digit(1).e);
    vi.mocked(modalOpen).mockReturnValueOnce(true);
    keys(digit(1).e);
    expect(rateTracks).not.toHaveBeenCalled();
  });

  it("leaves Enter, Space and other keys alone", () => {
    const keys = rowRatingKeyHandler(2);
    for (const [key, code] of [["Enter", "Enter"], [" ", "Space"], ["6", "Digit6"], ["m", "KeyM"]]) {
      const { e, preventDefault } = press(key, code);
      keys(e);
      expect(preventDefault).not.toHaveBeenCalled();
    }
    expect(rateTracks).not.toHaveBeenCalled();
    expect(heartTracks).not.toHaveBeenCalled();
  });

  it("answers only L on a heart-only row", () => {
    const keys = rowRatingKeyHandler(2, { heartOnly: true });
    keys(digit(3).e);
    keys(digit(0).e);
    expect(rateTracks).not.toHaveBeenCalled();
    keys(press("L", "KeyL").e);
    expect(ids(vi.mocked(heartTracks).mock.calls[0])).toEqual([2]);
  });
});
