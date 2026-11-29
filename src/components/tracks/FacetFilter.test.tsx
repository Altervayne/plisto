// -- Test Imports --
import { describe, expect, it } from "vitest";
import { renderToStaticMarkup } from "react-dom/server";

// -- Unit Imports --
import { FacetFilter } from "./FacetFilter";
import { filterByFacets } from "./trackFacets";

// -- Type Imports --
import type { GridFacet } from "./trackFacets";

describe("FacetFilter with no matching rows", () => {
  const facets: GridFacet[] = [
    { facet: "rating", value: "5" },
    { facet: "genre", value: "Ambient" },
  ];

  it("matches nothing yet keeps every chip visible", () => {
    expect(filterByFacets([], facets, new Map())).toEqual([]);
    const html = renderToStaticMarkup(
      <FacetFilter
        tracks={[]}
        genreNameById={new Map()}
        facets={facets}
        onChange={() => {}}
        missingMetadata={false}
        onMissingMetadataChange={() => {}}
        gone={false}
        onGoneChange={() => {}}
      />,
    );
    expect(html).toContain("Rating: 5 stars");
    expect(html).toContain("Genre: Ambient");
  });
});
