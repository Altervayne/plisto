// -- Test Imports --
import { beforeEach, describe, expect, it } from "vitest";

// -- Unit Imports --
import { settleSweeps, useDustSweepStore } from "./dustSweep";

beforeEach(() => {
  useDustSweepStore.setState({ swept: new Set() });
});

describe("settleSweeps", () => {
  it("keeps the wipe of the record still loaded in the player", () => {
    expect([...settleSweeps(new Set([3, 7]), 7)]).toEqual([7]);
  });

  it("drops every other wipe, so a play stopped before it counted gets its dust back", () => {
    expect(settleSweeps(new Set([3, 7]), null).size).toBe(0);
    expect(settleSweeps(new Set([3, 7]), 9).size).toBe(0);
  });
});

describe("useDustSweepStore", () => {
  it("holds a wipe until the next visit settles it", () => {
    const { wipe, settle } = useDustSweepStore.getState();
    wipe(5);
    wipe(6);
    expect(useDustSweepStore.getState().swept.has(5)).toBe(true);
    settle(6);
    expect([...useDustSweepStore.getState().swept]).toEqual([6]);
  });

  it("leaves the set alone when the record is already wiped", () => {
    const { wipe } = useDustSweepStore.getState();
    wipe(5);
    const before = useDustSweepStore.getState().swept;
    wipe(5);
    expect(useDustSweepStore.getState().swept).toBe(before);
  });
});
