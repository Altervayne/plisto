// -- Test Imports --
import { beforeEach, describe, expect, it, vi } from "vitest";

// -- Unit Imports --
import { retargetSpotlightPrefs, revertSpotlightPrefs } from "./spotlightPrefs";
import { PREF_KEYS, usePreferencesStore } from "../preferences/store";

vi.mock("../../lib/ipc", async (original) => ({
  ...(await original<typeof import("../../lib/ipc")>()),
  setSetting: vi.fn(() => Promise.resolve()),
}));

const MERGED = [{ twinId: 2, twinStamp: 20, keeperId: 1, keeperStamp: 10 }];

const layout = (id: number, stamp: number) =>
  JSON.stringify([{ id: "spotlight:a", type: "spotlight", size: "2x2", config: { kind: "album", id, stamp } }]);

const read = (key: string) => usePreferencesStore.getState().getPreference(key);

beforeEach(() => {
  usePreferencesStore.setState({
    values: {
      [PREF_KEYS.homeLayoutPlayer]: layout(2, 20),
      [PREF_KEYS.homeLayoutBoth]: layout(2, 20),
    },
  });
});

describe("the Spotlight rewrites of an album merge", () => {
  it("follow the keeper in every saved layout that holds one, and leave an unset layout unset", () => {
    const rewrites = retargetSpotlightPrefs(MERGED);
    expect(rewrites.map((r) => r.key)).toEqual([PREF_KEYS.homeLayoutPlayer, PREF_KEYS.homeLayoutBoth]);
    expect(read(PREF_KEYS.homeLayoutPlayer)).toBe(layout(1, 10));
    expect(read(PREF_KEYS.homeLayoutBoth)).toBe(layout(1, 10));
    expect(read(PREF_KEYS.homeLayoutOrganizer)).toBeUndefined();
  });

  it("go back on undo only in the layouts where the box still follows the keeper", () => {
    const rewrites = retargetSpotlightPrefs(MERGED);
    usePreferencesStore.getState().setPreference(PREF_KEYS.homeLayoutBoth, layout(4, 40));
    revertSpotlightPrefs(rewrites);
    expect(read(PREF_KEYS.homeLayoutPlayer)).toBe(layout(2, 20));
    expect(read(PREF_KEYS.homeLayoutBoth)).toBe(layout(4, 40));
  });
});
