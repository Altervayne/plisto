// -- Test Imports --
import { beforeEach, describe, expect, it, vi } from "vitest";
import { renderToStaticMarkup } from "react-dom/server";

// -- Unit Imports --
import { CoverPositionToggle } from "./CoverPositionToggle";

// -- State Imports --
import { PREF_KEYS, usePreferencesStore } from "../../state/preferences/store";

// A static render reads a store's initial state; hooks read the live state instead.
vi.mock("zustand", async (orig) => {
  const real = await orig<typeof import("zustand")>();
  const create = ((init: never) => {
    const store = real.create(init);
    const hook = (select: (s: unknown) => unknown = (s) => s) => select(store.getState());
    return Object.assign(hook, store);
  }) as unknown as typeof real.create;
  return { ...real, create };
});
vi.mock("../../lib/ipc", async (orig) => ({
  ...(await orig<typeof import("../../lib/ipc")>()),
  setSetting: vi.fn(() => Promise.resolve()),
}));
vi.mock("../common/Tooltip", () => ({ Tooltip: ({ children }: { children: unknown }) => children as never }));

beforeEach(() => {
  usePreferencesStore.setState({ values: {}, failedKeys: new Set(), loaded: true });
});

describe("CoverPositionToggle", () => {
  it("is unpressed when no position is stored", () => {
    const html = renderToStaticMarkup(<CoverPositionToggle />);
    expect(html).toContain('aria-pressed="false"');
    expect(html).toContain('aria-label="Cover in the corner"');
  });

  it("is pressed in the corner, under the same label", () => {
    usePreferencesStore.setState({ values: { [PREF_KEYS.playerCoverPosition]: "corner" } });
    const html = renderToStaticMarkup(<CoverPositionToggle />);
    expect(html).toContain('aria-pressed="true"');
    expect(html).toContain('aria-label="Cover in the corner"');
  });
});
