// -- Test Imports --
import { describe, expect, it } from "vitest";

// -- Unit Imports --
import { pinPanelRows } from "./pinMenuModel";

// -- Type Imports --
import type { PinItemRow, PinRow } from "../../../types";

const pin = (id: number, label: string): PinRow => ({ id, label, mode: "player", created_at: 0, updated_at: 0 });
const row = (id: number, pin_id: number, track_id: number | null, album_id: number | null): PinItemRow => ({
  id,
  pin_id,
  track_id,
  album_id,
  position: id,
});

describe("pinPanelRows", () => {
  const picks = [{ kind: "track" as const, id: 10 }];

  it("is empty with no box, so the panel holds only New pinned box", () => {
    expect(pinPanelRows([], [], picks)).toEqual([]);
  });

  it("lists every box with its count and no check when it lacks the pick", () => {
    const rows = pinPanelRows([pin(1, "Car"), pin(2, "Sunday")], [row(1, 1, 11, null), row(2, 1, null, 4)], picks);
    expect(rows).toEqual([
      { id: 1, label: "Car", count: 2, hold: "none" },
      { id: 2, label: "Sunday", count: 0, hold: "none" },
    ]);
  });

  it("checks the box that already holds the pick", () => {
    const rows = pinPanelRows([pin(1, "Car"), pin(2, "Sunday")], [row(1, 1, 10, null)], picks);
    expect(rows.map((r) => r.hold)).toEqual(["all", "none"]);
  });

  it("marks a box holding part of a selection", () => {
    const many = [
      { kind: "track" as const, id: 10 },
      { kind: "album" as const, id: 4 },
    ];
    const items = [row(1, 1, 10, null), row(2, 2, 10, null), row(3, 2, null, 4)];
    expect(pinPanelRows([pin(1, "Car"), pin(2, "Sunday")], items, many).map((r) => r.hold)).toEqual(["some", "all"]);
  });
});
