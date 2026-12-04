// -- Test Imports --
import { describe, expect, it } from "vitest";

// -- Unit Imports --
import { SETTLE_PX, commitTarget, followOver } from "./arrangePreview";
import { reorderLayout } from "./homeLayout";

// -- Type Imports --
import type { BoxSeed, BoxType } from "./boxCatalog";

const box = (type: BoxType): BoxSeed => ({ id: type, type, size: "1x1" });
const layout = [box("recentlyPlayed"), box("favourites"), box("mostPlayed"), box("spin")];
const ids = (order: BoxSeed[]) => order.map((seed) => seed.id);
const origin = { x: 0, y: 0 };

describe("followOver", () => {
  it("previews the reorder the drop would make", () => {
    const step = followOver(layout, "recentlyPlayed", "mostPlayed", origin, null);
    expect(ids(step!.order)).toEqual(ids(reorderLayout(layout, "recentlyPlayed", "mostPlayed")));
    expect(step!.anchor).toEqual(origin);
  });

  it("holds with no target or over the dragged box itself", () => {
    expect(followOver(layout, "recentlyPlayed", null, origin, null)).toBeNull();
    expect(followOver(layout, "recentlyPlayed", "recentlyPlayed", origin, null)).toBeNull();
  });

  it("holds within the settle distance of the last step, then follows", () => {
    const near = { x: SETTLE_PX - 1, y: 0 };
    const far = { x: SETTLE_PX, y: 0 };
    expect(followOver(layout, "recentlyPlayed", "favourites", near, origin)).toBeNull();
    expect(followOver(layout, "recentlyPlayed", "favourites", far, origin)).not.toBeNull();
  });
});

describe("commitTarget", () => {
  it("rebuilds any chain of preview steps with one move", () => {
    let order = layout;
    for (const over of ["spin", "favourites", "mostPlayed"]) {
      order = followOver(order, "recentlyPlayed", over, origin, null)?.order ?? order;
    }
    const target = commitTarget(layout, order, "recentlyPlayed");
    expect(ids(reorderLayout(layout, "recentlyPlayed", target!))).toEqual(ids(order));
  });

  it("is null when the box ends where it started", () => {
    expect(commitTarget(layout, layout, "mostPlayed")).toBeNull();
  });

  it("moves a box backward", () => {
    const order = followOver(layout, "spin", "recentlyPlayed", origin, null)!.order;
    expect(ids(reorderLayout(layout, "spin", commitTarget(layout, order, "spin")!))).toEqual(ids(order));
  });
});
