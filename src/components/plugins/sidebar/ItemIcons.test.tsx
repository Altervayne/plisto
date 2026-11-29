// -- Test Imports --
import { beforeEach, describe, expect, it, vi } from "vitest";
import { renderToStaticMarkup } from "react-dom/server";

// -- Unit Imports --
import { ActionItem } from "./ActionItem";
import { ToggleItem } from "./ToggleItem";

// -- Type Imports --
import type { PluginSidebarItem } from "../../../types";
import type { ItemView } from "../../../state/plugins/sidebarModel";

let view: ItemView = { kind: "rest" };
vi.mock("./useItemView", () => ({ useItemView: () => view }));

const item = (type: "toggle" | "action", icon: string | null): PluginSidebarItem => ({
  id: "x",
  type,
  label: "Thing",
  route: null,
  icon,
});

const toggle = (icon: string | null) =>
  renderToStaticMarkup(<ToggleItem pluginId="p" pluginName="P" item={item("toggle", icon)} />);
const action = (icon: string | null) =>
  renderToStaticMarkup(<ActionItem pluginId="p" pluginName="P" item={item("action", icon)} />);

describe("toggle and action item icons", () => {
  beforeEach(() => {
    view = { kind: "rest" };
  });

  it("draws the declared icon at rest and live", () => {
    expect(toggle("heart")).toContain("lucide-heart");
    expect(action("heart")).toContain("lucide-heart");
    view = { kind: "toggle", on: false, enabled: true, pending: false };
    expect(toggle("heart")).toContain("lucide-heart");
    view = { kind: "action", label: "Thing", enabled: true };
    expect(action("heart")).toContain("lucide-heart");
  });

  it("falls back to the neutral dot with no icon or an unknown one", () => {
    expect(toggle(null)).toContain("lucide-dot");
    expect(action("not-an-icon")).toContain("lucide-dot");
  });
});
