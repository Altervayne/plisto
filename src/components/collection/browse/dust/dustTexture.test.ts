// -- Test Imports --
import { describe, expect, it } from "vitest";

// -- Unit Imports --
import { DUST_VARIANTS, HEAVY_SPECKS, LIGHT_SPECKS, dustVariant } from "./dustTexture";

describe("dust textures", () => {
  it("builds one light and one heavy layer per variant, each different", () => {
    expect(LIGHT_SPECKS).toHaveLength(DUST_VARIANTS);
    expect(HEAVY_SPECKS).toHaveLength(DUST_VARIANTS);
    expect(new Set(LIGHT_SPECKS).size).toBe(DUST_VARIANTS);
    expect(LIGHT_SPECKS[0].startsWith('url("data:image/svg+xml,')).toBe(true);
  });

  it("gives a record the same look every time and its neighbour another", () => {
    expect(dustVariant(42)).toEqual(dustVariant(42));
    expect(dustVariant(42)).not.toEqual(dustVariant(43));
    for (let id = 0; id < 40; id++) expect(dustVariant(id).index).toBeLessThan(DUST_VARIANTS);
  });
});
