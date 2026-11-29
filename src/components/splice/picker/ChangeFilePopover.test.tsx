// -- Test Imports --
import { beforeEach, describe, expect, it, vi } from "vitest";
import { renderToStaticMarkup } from "react-dom/server";
import type { ReactNode } from "react";

const h = vi.hoisted(() => ({ running: false }));

vi.mock("../../../state/trackEditor/editorGuard", () => ({
  useEditorRunning: () => h.running,
  usePendingSwitch: () => null,
}));
vi.mock("../../../state/fileWrites/store", () => ({ useFileWritesRunning: () => null }));
// The bubble portals on hover; here its label is printed beside the trigger so the markup shows it.
vi.mock("../../common/Tooltip", () => ({
  Tooltip: ({ label, children }: { label: string; children: ReactNode }) => (
    <span data-tip={label}>{children}</span>
  ),
}));

// -- Unit Imports --
import { ChangeFilePopover } from "./ChangeFilePopover";

// -- i18n Imports --
import { en } from "../../../i18n/en";

const render = () =>
  renderToStaticMarkup(
    <ChangeFilePopover session={{ verb: "split", source: { kind: "track", trackId: 1 }, seq: 1, focusLane: false }} />,
  );

beforeEach(() => {
  h.running = false;
});

describe("ChangeFilePopover", () => {
  it("offers Change file with its Ctrl+O cap and no tooltip at rest", () => {
    const html = render();
    expect(html).toContain(en.splice.picker.changeFile);
    expect(html).toContain("Ctrl+O");
    expect(html).toContain('data-tip=""');
    expect(html).not.toContain("aria-disabled");
    expect(html).toContain('aria-expanded="false"');
  });

  it("reads disabled while a write runs and says why in its tooltip", () => {
    h.running = true;
    const html = render();
    expect(html).toContain('aria-disabled="true"');
    expect(html).toContain(`data-tip="${en.splice.picker.writeRunning}"`);
    expect(html).not.toMatch(/<button[^>]*\sdisabled=/);
  });
});
