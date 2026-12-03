// -- Test Imports --
import { describe, expect, it } from "vitest";

// -- Unit Imports --
import { parseSpinConfig, spinKinds, toggledConfig } from "./spinKinds";
import { configureBox, parseLayout, serializeLayout } from "../homeLayout";

describe("spin kinds in the box config", () => {
  it("reads every kind on when the config is absent or invalid", () => {
    const all = { album: true, single: true, playlist: true };
    expect(spinKinds(undefined)).toEqual(all);
    expect(spinKinds({ album: "no" })).toEqual(all);
    expect(parseSpinConfig("on")).toBeUndefined();
    expect(parseSpinConfig({ other: true })).toBeUndefined();
  });

  it("keeps only the boolean kind fields", () => {
    expect(parseSpinConfig({ album: false, single: 1, playlist: true, x: false })).toEqual({ album: false, playlist: true });
  });

  it("writes only the kind that was flipped", () => {
    expect(toggledConfig(undefined, "playlist")).toEqual({ playlist: false });
    expect(toggledConfig({ playlist: false }, "playlist")).toEqual({ playlist: true });
    expect(toggledConfig({ album: false }, "single")).toEqual({ album: false, single: false });
  });

  it("persists a toggle through the saved layout", () => {
    const placed = [{ id: "spin", type: "spin" as const, size: "2x2" as const }];
    const written = configureBox(placed, "spin", toggledConfig(undefined, "album"));
    expect(written[0].config).toEqual({ album: false });
    const reread = parseLayout(serializeLayout(written), "player");
    expect(spinKinds(reread[0].config)).toEqual({ album: false, single: true, playlist: true });
  });
});
