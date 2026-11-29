// -- Test Imports --
import { describe, expect, it } from "vitest";

// -- Framework Imports --
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";

// -- Component Imports --
import { Cover } from "./Cover";

const TINT = "linear-gradient(150deg, red, blue)";

describe("Cover tint", () => {
  it("paints the tint on the placeholder", () => {
    const html = renderToStaticMarkup(createElement(Cover, { src: null, tint: TINT }));
    expect(html).toContain("linear-gradient");
  });

  it("leaves a cover with art unchanged", () => {
    const html = renderToStaticMarkup(createElement(Cover, { src: "a.png", tint: TINT }));
    expect(html).toContain("<img");
    expect(html).not.toContain("linear-gradient");
  });
});
