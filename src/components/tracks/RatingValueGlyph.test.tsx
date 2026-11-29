// -- Test Imports --
import { describe, expect, it } from "vitest";
import { renderToStaticMarkup } from "react-dom/server";

// -- Unit Imports --
import { RatingValueGlyph } from "./RatingValueGlyph";

const count = (html: string, tag: string) => html.split(`<${tag}`).length - 1;
const filled = (html: string) => html.split('fill="currentColor"').length - 1;

describe("RatingValueGlyph", () => {
  it("draws five aria-hidden star slots with the counted ones filled", () => {
    for (const [value, n] of [
      ["5", 5],
      ["4+", 4],
      ["3+", 3],
    ] as const) {
      const html = renderToStaticMarkup(<RatingValueGlyph value={value} />);
      expect(html).toContain('aria-hidden="true"');
      expect(count(html, "svg")).toBe(5);
      expect(filled(html)).toBe(n);
    }
  });

  it("draws one aria-hidden heart for favourites", () => {
    const html = renderToStaticMarkup(<RatingValueGlyph value="favourite" />);
    expect(html).toContain('aria-hidden="true"');
    expect(count(html, "svg")).toBe(1);
  });

  it("draws nothing for unrated", () => {
    expect(renderToStaticMarkup(<RatingValueGlyph value="unrated" />)).toBe("");
  });
});
