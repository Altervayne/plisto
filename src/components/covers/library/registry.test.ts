// -- Library Imports --
import { describe, expect, it } from "vitest";

// -- Local Imports --
import catalog from "./catalog.json";
import { CATALOG, DRAWN_TYPES, LIBRARY_COVERS, drawLibraryCover, libraryCover } from "./registry";

// -- Type Imports --
import type { Ctx } from "./kit";

describe("cover library registry", () => {
  it("lists the whole catalog: 17 types, 239 covers, unique ids under their type", () => {
    expect(CATALOG).toHaveLength(17);
    expect(LIBRARY_COVERS).toHaveLength(239);
    expect(new Set(LIBRARY_COVERS.map((c) => c.id)).size).toBe(239);
    expect(new Set(CATALOG.map((t) => t.id)).size).toBe(17);
    for (const type of CATALOG) {
      expect(Number.isInteger(type.v) && type.v >= 1).toBe(true);
      for (const cover of type.covers) expect(cover.id.startsWith(type.id + "-")).toBe(true);
    }
  });

  it("matches every drawn type to its catalog entry, cover for cover and in order", () => {
    for (const type of DRAWN_TYPES) {
      const entry = catalog.types.find((t) => t.id === type.id);
      expect(entry, type.id).toBeDefined();
      expect(type.covers.map((c) => [c.id, c.name])).toEqual(entry!.covers.map((c) => [c.id, c.name]));
    }
  });

  it("keeps the drawn types in catalog order", () => {
    const order = CATALOG.map((t) => t.id);
    const drawn = DRAWN_TYPES.map((t) => order.indexOf(t.id));
    expect(drawn).toEqual([...drawn].sort((a, b) => a - b));
  });

  it("gives a draw to exactly the covers of drawn types", () => {
    const drawn = new Set(DRAWN_TYPES.map((t) => t.id));
    for (const cover of LIBRARY_COVERS) expect(cover.draw !== null, cover.id).toBe(drawn.has(cover.typeId));
  });

  it("refuses an unknown id and a cover not drawn yet", () => {
    const ctx = {} as Ctx;
    expect(drawLibraryCover(ctx, "nope-nothing", 64)).toBe(false);
    const stub = LIBRARY_COVERS.find((c) => c.draw === null);
    if (stub) expect(drawLibraryCover(ctx, stub.id, 64)).toBe(false);
    expect(libraryCover("session-spotlight")?.typeId).toBe("session");
  });
});
