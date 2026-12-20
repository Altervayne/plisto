// -- Test Imports --
import { describe, expect, it } from "vitest";

// -- Unit Imports --
import { calmKind } from "./calmKind";
import { ALL_OFFERED, buildCatalog, serializeCatalog } from "../../../state/player/visualizerCatalog";

/** A catalog with the given kinds (and families) turned off. */
function without(kinds: string[], groups: string[] = []) {
  return buildCatalog(serializeCatalog({ kinds, groups }), false);
}

describe("calmKind", () => {
  it("takes Lake first", () => {
    expect(calmKind(ALL_OFFERED, "ridge", true)).toBe("lake");
  });

  it("walks Lake, Window, Snowfall, Fireflies to the first offered", () => {
    expect(calmKind(without(["lake"]), "ridge", true)).toBe("window");
    expect(calmKind(without(["lake", "window"]), "ridge", true)).toBe("snowfall");
    expect(calmKind(without(["lake", "window", "snowfall"]), "ridge", true)).toBe("fireflies");
  });

  it("has no calm scene when none of the four is offered", () => {
    expect(calmKind(without(["lake", "window", "snowfall", "fireflies"]), "ridge", true)).toBeNull();
    expect(calmKind(without([], ["cozy"]), "ridge", true)).toBeNull();
  });

  it("has no calm scene over the pick Off", () => {
    expect(calmKind(ALL_OFFERED, "off", true)).toBeNull();
  });

  it("has no calm scene until the flash notice is acknowledged", () => {
    expect(calmKind(ALL_OFFERED, "ridge", false)).toBeNull();
  });

  it("drifts from a plugin kind like any other pick", () => {
    expect(calmKind(ALL_OFFERED, "com.example.vis/aurora-rings", true)).toBe("lake");
  });
});
