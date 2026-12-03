// -- Test Imports --
import { describe, expect, it } from "vitest";

// -- Unit Imports --
import { pinBoxId, pinIdOf, reconcilePins } from "./reconcile";
import { parseLayout, serializeLayout } from "../homeLayout";
import { seedLayout } from "../boxCatalog";

// -- Type Imports --
import type { BoxSeed } from "../boxCatalog";

const pin = (id: number, mode: "player" | "organizer" | "both" = "player") => ({ id, mode });
const instance = (id: number, size: BoxSeed["size"] = "3x1"): BoxSeed => ({ id: pinBoxId(id), type: "pinned", size });
const base: BoxSeed[] = [{ id: "favourites", type: "favourites", size: "2x1" }];

describe("pin instance ids", () => {
  it("round-trips a row id and rejects anything else", () => {
    expect(pinIdOf(pinBoxId(12))).toBe(12);
    for (const bad of ["pinned", "pinned:", "pinned:0", "pinned:x", "pinned:1.5", "favourites"]) {
      expect(pinIdOf(bad)).toBeNull();
    }
  });
});

describe("reconcilePins", () => {
  it("appends a pin of this mode with no instance at 2x1, in id order", () => {
    const out = reconcilePins(base, [pin(5), pin(2)], true, "player");
    expect(out.map((b) => b.id)).toEqual(["favourites", "pinned:2", "pinned:5"]);
    expect(out[1]).toEqual({ id: "pinned:2", type: "pinned", size: "2x1" });
  });

  it("leaves other modes' pins out", () => {
    expect(reconcilePins(base, [pin(1, "organizer")], true, "player")).toEqual(base);
  });

  it("keeps an instance whose pin is not loaded yet and appends nothing", () => {
    const layout = [...base, instance(9)];
    expect(reconcilePins(layout, [], false, "player")).toBe(layout);
  });

  it("drops an instance with no row only once the pins have loaded", () => {
    const layout = [...base, instance(9)];
    expect(reconcilePins(layout, [], true, "player")).toEqual(base);
    expect(reconcilePins(layout, [pin(9)], true, "player")).toEqual(layout);
  });

  it("keeps a placed instance's size and never duplicates it", () => {
    const out = reconcilePins([instance(3, "3x2")], [pin(3)], true, "player");
    expect(out).toEqual([instance(3, "3x2")]);
  });

  it("returns the same layout when nothing changes", () => {
    const layout = [...base, instance(1)];
    expect(reconcilePins(layout, [pin(1)], true, "player")).toBe(layout);
  });

  it("re-adds every pin after a Reset, which writes the seed", () => {
    const reset = parseLayout(serializeLayout(seedLayout("player")), "player");
    const out = reconcilePins(reset, [pin(1), pin(2)], true, "player");
    expect(out.slice(-2).map((b) => [b.id, b.size, b.layout])).toEqual([
      ["pinned:1", "2x1", undefined],
      ["pinned:2", "2x1", undefined],
    ]);
  });
});
