// -- Test Imports --
import { describe, expect, it } from "vitest";

// -- Unit Imports --
import { editOutcome } from "./editReorder";
import { createT } from "../../../i18n";

const t = createT("en");
const titles: Record<number, string> = { 1: "Alpha", 2: "Beta", 3: "Gamma", 4: "Delta" };
const titleOf = (id: number) => titles[id];
const say = (kind: "lifted" | "moved" | "dropped" | "cancelled", vars: { title: string; position: number; total: number }) =>
  t((d) => d.home.pinned[kind], vars);

// Stands in for the keyboard sensor: an arrow lands on the neighbour that way, or stays at an end.
const arrowTarget = (ids: readonly number[], from: number, key: string): number => {
  const index = ids.indexOf(from) + (key === "ArrowRight" ? 1 : key === "ArrowLeft" ? -1 : 0);
  return ids[Math.min(ids.length - 1, Math.max(0, index))] ?? from;
};

describe("keyboard reorder", () => {
  const ids = [1, 2, 3, 4];

  // Replays what the keyboard sensor reports: Space lifts, an arrow moves over a neighbour, Space drops.
  it("lifts, moves right twice and drops: the order and each line", () => {
    const lift = editOutcome(ids, titleOf, { kind: "lifted", activeId: 1, overId: null });
    expect(say("lifted", lift.vars)).toBe(
      "Alpha lifted, position 1 of 4. Arrows to move, Space to drop, Escape to cancel.",
    );
    const over1 = arrowTarget(ids, 1, "ArrowRight");
    expect(over1).toBe(2);
    const over2 = arrowTarget(ids, over1, "ArrowRight");
    const moved = editOutcome(ids, titleOf, { kind: "moved", activeId: 1, overId: over2 });
    expect(say("moved", moved.vars)).toBe("Alpha, position 3 of 4.");
    expect(moved.order).toBeNull();
    const drop = editOutcome(ids, titleOf, { kind: "dropped", activeId: 1, overId: over2 });
    expect(drop.order).toEqual([2, 3, 1, 4]);
    expect(say("dropped", drop.vars)).toBe("Alpha dropped at position 3 of 4.");
  });


  it("cancels back to the starting position with no new order", () => {
    const cancel = editOutcome(ids, titleOf, { kind: "cancelled", activeId: 3, overId: 1 });
    expect(cancel.order).toBeNull();
    expect(say("cancelled", cancel.vars)).toBe("Move cancelled. Gamma is back at position 3 of 4.");
  });

  it("a drop where it started changes nothing", () => {
    expect(editOutcome(ids, titleOf, { kind: "dropped", activeId: 2, overId: 2 }).order).toBeNull();
    expect(editOutcome(ids, titleOf, { kind: "dropped", activeId: 2, overId: null }).order).toBeNull();
  });
});
