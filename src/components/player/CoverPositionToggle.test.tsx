// -- Test Imports --
import { describe, expect, it, vi } from "vitest";
import { renderToStaticMarkup } from "react-dom/server";

// -- Unit Imports --
import { CoverPositionToggle } from "./CoverPositionToggle";

// The tooltip's label is rendered inline, so the markup shows which one the switch carries.
vi.mock("../common/Tooltip", () => ({
  Tooltip: ({ label, children }: { label: string; children: unknown }) => (
    <span data-tip={label}>{children as never}</span>
  ),
}));

const noop = () => {};

describe("CoverPositionToggle", () => {
  it("is unpressed when centered", () => {
    const html = renderToStaticMarkup(<CoverPositionToggle corner={false} onChange={noop} />);
    expect(html).toContain('aria-pressed="false"');
    expect(html).toContain('aria-label="Cover in the corner"');
    expect(html).not.toContain("aria-disabled");
  });

  it("is pressed in the corner, under the same label", () => {
    const html = renderToStaticMarkup(<CoverPositionToggle corner onChange={noop} />);
    expect(html).toContain('aria-pressed="true"');
    expect(html).toContain('aria-label="Cover in the corner"');
    expect(html).toContain('data-tip="Cover in the corner"');
  });

  it("reads locked with its reason as the tooltip", () => {
    const html = renderToStaticMarkup(
      <CoverPositionToggle corner onChange={noop} lockedReason="Karaoke needs the corner" />,
    );
    expect(html).toContain('aria-pressed="true"');
    expect(html).toContain('aria-disabled="true"');
    expect(html).toContain('data-tip="Karaoke needs the corner"');
    expect(html).toContain('aria-label="Cover in the corner"');
  });
});
