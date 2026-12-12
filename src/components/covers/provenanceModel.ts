/*
 * What a cover's provenance line says and offers, from the cover an item shows and the binding behind
 * it. Pure: the strings and the clicks belong to the component.
 */

// -- Type Imports --
import type { CoverRef, CoverState } from "../../types";

/** Where the shown cover comes from. `overArt` is a Plisto cover bound over the user's own art. */
export type ProvenanceKind = "embedded" | "adjacent" | "imported" | "automatic" | "picked" | "overArt";

/** One action a provenance line offers. */
export type ProvenanceAction = "keep" | "change" | "clear" | "showArt";

export interface ProvenanceView {
  kind: ProvenanceKind;
  /** The Plisto cover behind a picked, over-art or automatic cover. */
  libraryId: string | null;
  /** The user's own cover a Plisto cover replaced, when one is kept. */
  keptArtId: number | null;
}

/** The provenance of the cover an item shows, or null when it shows none. */
export function provenanceView(shown: CoverRef | null, state: CoverState | null): ProvenanceView | null {
  if (!shown) return null;
  if (shown.source === "library") {
    const over = state != null && (state.kept_art_id != null || state.own_art);
    return {
      kind: over ? "overArt" : "picked",
      libraryId: shown.library_id ?? state?.library_id ?? null,
      keptArtId: state?.kept_art_id ?? null,
    };
  }
  return {
    kind: shown.source,
    libraryId: shown.source === "automatic" ? (shown.library_id ?? null) : null,
    keptArtId: null,
  };
}

/** The actions of a line. A playlist is never filled automatically, so it has nothing to keep. */
export function provenanceActions(view: ProvenanceView): ProvenanceAction[] {
  switch (view.kind) {
    case "automatic":
      return view.libraryId ? ["keep"] : [];
    case "picked":
      return ["change", "clear"];
    case "overArt":
      return ["showArt"];
    default:
      return [];
  }
}
