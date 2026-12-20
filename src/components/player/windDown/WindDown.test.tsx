// -- Test Imports --
import { describe, expect, it } from "vitest";

// -- Library Imports --
import { renderToStaticMarkup } from "react-dom/server";

// -- Component Imports --
import { WindDownChipView } from "./WindDownChip";
import { RestMarker } from "./RestMarker";

describe("WindDownChipView", () => {
  it("is unlit with its label while off", () => {
    const html = renderToStaticMarkup(
      <WindDownChipView phase="off" label="Wind down" onToggle={() => {}} />,
    );
    expect(html).toContain("Wind down");
    expect(html).toContain('aria-pressed="false"');
  });

  it("is lit while on or easing", () => {
    for (const phase of ["on", "easing"] as const) {
      const html = renderToStaticMarkup(
        <WindDownChipView
          phase={phase}
          label="Winding down"
          onToggle={() => {}}
        />,
      );
      expect(html).toContain("Winding down");
      expect(html).toContain('aria-pressed="true"');
    }
  });

  it("draws nothing once rested", () => {
    expect(
      renderToStaticMarkup(
        <WindDownChipView phase="rested" label="x" onToggle={() => {}} />,
      ),
    ).toBe("");
  });
});

describe("RestMarker", () => {
  it("names the rest", () => {
    expect(renderToStaticMarkup(<RestMarker />)).toContain("Rest after this");
  });
});
