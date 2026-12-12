// -- Test Imports --
import { describe, expect, it } from "vitest";

// -- Unit Imports --
import { provenanceActions, provenanceView } from "./provenanceModel";

// -- Type Imports --
import type { CoverRef, CoverState } from "../../types";

const ref = (source: CoverRef["source"], library_id?: string): CoverRef => ({
  path: "c.jpg",
  width: 1,
  height: 1,
  source,
  library_id,
});

const state = (over: Partial<CoverState>): CoverState => ({
  cover_id: null,
  source: null,
  library_id: null,
  kept_art_id: null,
  kept_art: null,
  own_art: false,
  ...over,
});

describe("provenanceView", () => {
  it("is null for an item with no cover", () => {
    expect(provenanceView(null, state({}))).toBeNull();
  });

  it("offers Keep it on an automatic cover only while it knows the Plisto cover", () => {
    const view = provenanceView(ref("automatic", "quiet-01"), null)!;
    expect(view.kind).toBe("automatic");
    expect(provenanceActions(view)).toEqual(["keep"]);
    expect(provenanceActions(provenanceView(ref("automatic"), null)!)).toEqual([]);
  });

  it("calls a bound Plisto cover picked, with Change and Clear", () => {
    const view = provenanceView(ref("library", "quiet-01"), state({ cover_id: 4, source: "library" }))!;
    expect(view).toMatchObject({ kind: "picked", libraryId: "quiet-01" });
    expect(provenanceActions(view)).toEqual(["change", "clear"]);
  });

  it("calls a Plisto cover over kept or file art over art, with Show your art", () => {
    const kept = provenanceView(ref("library", "quiet-01"), state({ kept_art_id: 9 }))!;
    expect(kept).toMatchObject({ kind: "overArt", keptArtId: 9 });
    const inFiles = provenanceView(ref("library", "quiet-01"), state({ own_art: true }))!;
    expect(inFiles.kind).toBe("overArt");
    expect(provenanceActions(inFiles)).toEqual(["showArt"]);
  });

  it("leaves file sources without actions", () => {
    for (const source of ["embedded", "adjacent", "imported"] as const) {
      expect(provenanceActions(provenanceView(ref(source), null)!)).toEqual([]);
    }
  });
});
