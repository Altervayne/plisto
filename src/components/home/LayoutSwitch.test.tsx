// -- Test Imports --
import { describe, expect, it, vi } from "vitest";
import { renderToStaticMarkup } from "react-dom/server";
import type { ReactNode } from "react";

// -- Unit Imports --
import { LayoutSwitch } from "./LayoutSwitch";
import { LAYOUT_KINDS } from "./boxCatalog";

// The tooltip's label rides an attribute here, so the test can read what the bubble would say.
vi.mock("../common/Tooltip/Tooltip", () => ({
  Tooltip: ({ label, children }: { label: ReactNode; children: ReactNode }) => (
    <span data-tip={String(label)}>{children}</span>
  ),
}));

const render = (on: "feature" | "cards" | "list" | null, oneRow: boolean) =>
  renderToStaticMarkup(<LayoutSwitch offered={LAYOUT_KINDS} on={on} oneRow={oneRow} onSwitch={() => {}} />);

const SHORT = "Feature needs 2 rows. At one row it shows the strip.";

describe("the layout switch", () => {
  it("is a radiogroup of the three layouts with the drawn one checked", () => {
    const html = render("cards", false);
    expect(html).toContain('role="radiogroup"');
    expect(html.match(/role="radio"/g)).toHaveLength(3);
    expect(html.match(/aria-checked="true"/g)).toHaveLength(1);
    expect(html).toMatch(/aria-checked="true"[^>]*aria-label="Cards"/);
  });

  it("names each segment through the Tooltip, never a native title", () => {
    const html = render("feature", false);
    expect(html).toContain('data-tip="Feature"');
    expect(html).toContain('data-tip="Cards"');
    expect(html).toContain('data-tip="List"');
    expect(html).not.toContain(" title=");
  });

  it("reads Feature short at a one-row size and says why", () => {
    const html = render("feature", true);
    expect(html).toContain(`data-tip="${SHORT}"`);
    expect(html).toContain(`aria-label="${SHORT}"`);
    expect(html.match(/data-short/g)).toHaveLength(1);
    expect(render("feature", false)).not.toContain("data-short");
  });

  it("presses no segment while a box shows its own look", () => {
    const html = render(null, false);
    expect(html).not.toContain('aria-checked="true"');
    expect(html.match(/tabindex="0"/g)).toHaveLength(1);
  });
});
