// -- Test Imports --
import { describe, expect, it, vi } from "vitest";
import { renderToStaticMarkup } from "react-dom/server";

// -- Unit Imports --
import { PluginSection } from "./PluginSection";

// -- Type Imports --
import type { ZoneSection } from "../../shell/navVisibility";

vi.mock("../PluginIcon", () => ({ PluginIcon: () => null }));
vi.mock("../StatusDot", () => ({ StatusDot: () => null }));
vi.mock("../PluginTag", () => ({ PluginTag: () => null }));
vi.mock("./NavRowItem", () => ({
  NavRowItem: ({ item, active }: { item: { label: string }; active: boolean }) => (
    <button data-row="" aria-current={active ? "page" : undefined}>
      {item.label}
    </button>
  ),
}));
vi.mock("../../../state/plugins/usePluginStatusView", () => ({ usePluginStatusView: () => ({}) }));
vi.mock("../../../state/plugins/sandboxStore", () => ({ useProbe: () => null }));
vi.mock("../../../state/plugins/trust", () => ({ tagKind: () => null }));
vi.mock("./usePluginCollapse", () => ({
  usePluginCollapse: (_id: string, stored: boolean) => ({ collapsed: stored, toggle: () => {} }),
}));

const section = (collapsed: boolean): ZoneSection =>
  ({
    plugin: { id: "p", tier: "ui", manifest_hash: "h", manifest: { name: "Radio" } },
    items: [{ id: "home", type: "nav", label: "Home", route: "home", icon: null }],
    collapsed,
  }) as unknown as ZoneSection;

const render = (collapsed: boolean, onPage: boolean, route: string | null) =>
  renderToStaticMarkup(<PluginSection section={section(collapsed)} onPage={onPage} route={route} onOpen={() => {}} />);

describe("PluginSection active mark", () => {
  it("marks the heading of a collapsed section whose page is open", () => {
    const html = render(true, true, "home");
    expect(html).toContain('aria-current="page"');
    expect(html).not.toContain("data-row");
  });

  it("leaves the heading unmarked when the page is not open", () => {
    expect(render(true, false, "home")).not.toContain("aria-current");
    expect(render(true, true, "other")).not.toContain("aria-current");
  });

  it("marks the item row, not the heading, while expanded", () => {
    const html = render(false, true, "home");
    expect(html.match(/aria-current="page"/g)).toHaveLength(1);
    expect(html).toContain("data-row");
  });
});
