// -- Test Imports --
import { beforeEach, describe, expect, it, vi } from "vitest";
import { renderToStaticMarkup } from "react-dom/server";

// -- Unit Imports --
import { MergeAlbumsVerb } from "./MergeAlbumsVerb";

const h = vi.hoisted(() => ({ blocked: false, tip: undefined as string | undefined }));

vi.mock("./useMergeGate", () => ({ useMergeGate: () => ({ blocked: h.blocked, tip: h.tip }) }));
// Shows the tooltip label in the markup, which the real bubble only mounts on hover.
vi.mock("../common/Tooltip", () => ({
  Tooltip: (p: { label?: string; children: unknown }) => <span data-tip={p.label}>{p.children as never}</span>,
}));

beforeEach(() => {
  h.blocked = false;
  h.tip = undefined;
});

describe("MergeAlbumsVerb", () => {
  it("is hidden with one pick", () => {
    expect(renderToStaticMarkup(<MergeAlbumsVerb albumIds={[1]} single={false} />)).toBe("");
  });

  it("is hidden on the singles wall", () => {
    expect(renderToStaticMarkup(<MergeAlbumsVerb albumIds={[1, 2]} single />)).toBe("");
  });

  it("shows enabled with two picks", () => {
    const html = renderToStaticMarkup(<MergeAlbumsVerb albumIds={[1, 2]} single={false} />);
    expect(html).toContain("Merge albums");
    expect(html).not.toContain("disabled");
    expect(html).not.toContain("data-tip");
  });

  it("disables with its reason in a focusable wrapper while blocked", () => {
    h.blocked = true;
    h.tip = "A scan is running. Merging waits until it finishes.";
    const html = renderToStaticMarkup(<MergeAlbumsVerb albumIds={[1, 2]} single={false} />);
    expect(html).toContain("disabled");
    expect(html).toContain('data-tip="A scan is running. Merging waits until it finishes."');
    expect(html).toContain('tabindex="0"');
  });
});
