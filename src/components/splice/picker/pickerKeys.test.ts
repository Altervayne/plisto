// -- Test Imports --
import { describe, expect, it } from "vitest";

// -- Unit Imports --
import { effectiveTarget, pickerKey } from "./pickerKeys";

// -- Type Imports --
import type { PickerRow, RowState } from "./pickerModel";

function row(i: number, state: RowState = "ok"): PickerRow {
  return {
    key: `track:${i}`,
    source: { kind: "track", trackId: i },
    title: `Title ${i}`,
    meta: "",
    secs: 100,
    format: "FLAC",
    state,
    outside: false,
    folder: null,
    fields: [],
  };
}

// Rows 0 and 2 dim; 1, 3 and 4 open.
const ROWS = [row(0, "gone"), row(1), row(2, "unsupported"), row(3), row(4)];
const key = (k: string, target: number, mode: "popover" | "inline" = "popover", query = "") =>
  pickerKey(k, { rows: ROWS, target, mode, query });

describe("picker keys", () => {
  it("moves Down from no target to the first openable row", () => {
    expect(key("ArrowDown", -1)).toEqual({ kind: "move", target: 1 });
  });

  it("skips dimmed rows both ways and stays at either end", () => {
    expect(key("ArrowDown", 1)).toEqual({ kind: "move", target: 3 });
    expect(key("ArrowUp", 3)).toEqual({ kind: "move", target: 1 });
    expect(key("ArrowUp", 1)).toEqual({ kind: "move", target: 1 });
    expect(key("ArrowDown", 4)).toEqual({ kind: "move", target: 4 });
  });

  it("opens the target on Enter, and does nothing on a dimmed row or no row", () => {
    expect(key("Enter", 3)).toEqual({ kind: "open", index: 3 });
    expect(key("Enter", 2)).toEqual({ kind: "stay" });
    expect(key("Enter", -1)).toEqual({ kind: "stay" });
  });

  it("closes the popover on Escape, and clears the inline query before letting it pass", () => {
    expect(key("Escape", -1)).toEqual({ kind: "close" });
    expect(key("Escape", -1, "inline", "night")).toEqual({ kind: "clear" });
    expect(key("Escape", -1, "inline", "")).toBeNull();
  });

  it("leaves other keys alone", () => {
    expect(key("a", 1)).toBeNull();
    expect(key("Tab", 1)).toBeNull();
  });

  it("targets what the view targets until a key moves, and drops a target past the end", () => {
    expect(effectiveTarget(null, 0, 3)).toBe(0);
    expect(effectiveTarget(null, -1, 3)).toBe(-1);
    expect(effectiveTarget(2, 0, 3)).toBe(2);
    expect(effectiveTarget(4, 0, 3)).toBe(-1);
  });
});
