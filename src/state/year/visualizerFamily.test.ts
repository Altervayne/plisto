// -- Test Imports --
import { describe, expect, it } from "vitest";

// -- Unit Imports --
import { visualizerFamily } from "./visualizerFamily";

// -- State Imports --
import { VISUALIZER_DESCRIPTORS } from "../player/visualizerRegistry";

describe("visualizerFamily", () => {
  it("maps every built-in kind to its registry family", () => {
    for (const d of VISUALIZER_DESCRIPTORS) expect(visualizerFamily(d.id)).toBe(d.group);
  });

  it("has none for Off, a plugin kind that is not installed, or an unknown kind", () => {
    expect(visualizerFamily("off")).toBeNull();
    expect(visualizerFamily("plugin:com.example.gone/scene")).toBeNull();
    expect(visualizerFamily("nonsense")).toBeNull();
  });
});
