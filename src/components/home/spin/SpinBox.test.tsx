// -- Test Imports --
import { beforeEach, describe, expect, it, vi } from "vitest";
import { renderToStaticMarkup } from "react-dom/server";

// -- Unit Imports --
import { SpinBox } from "./SpinBox";
import { useSpinSession } from "../../../state/home/spinSession";

// -- Type Imports --
import type { BoxConfig } from "../boxCatalog";
import type { SpinItem, SpinPools } from "./spinPool";

const item = (key: string, kind: SpinItem["kind"], title: string): SpinItem => ({
  key,
  kind,
  id: Number(key.slice(1)),
  title,
  artist: "The Glass Orchard",
  year: 2019,
  trackCount: 11,
  durationSecs: 2820,
  trackIds: [1],
  art: { kind: "album", id: 1 },
});

const FULL: SpinPools = {
  album: [item("a1", "album", "Salt Meridian"), item("a2", "album", "Small Hours")],
  single: [item("s3", "single", "Cold Open")],
  playlist: [item("p4", "playlist", "Late night")],
};

const h = vi.hoisted(() => ({
  pools: null as unknown as SpinPools,
  loaded: true,
}));

vi.mock("./useSpinPool", () => ({ useSpinPool: () => ({ pools: h.pools, loaded: h.loaded }) }));
vi.mock("../items/useItemActions", () => ({ useItemActions: () => ({ plays: true, activate: () => {} }) }));
vi.mock("../../playlists/usePlayPlaylist", () => ({ usePlayPlaylist: () => ({ play: () => {} }) }));
vi.mock("../../../state/player/playHistory", () => ({ useRecentlyPlayedRead: () => ({ rows: [], resolved: true }) }));
// A server render reads a store's initial state, so the held pick is read straight from the store.
vi.mock("../../../state/home/spinSession", async (load) => {
  const actual = await load<typeof import("../../../state/home/spinSession")>();
  return { ...actual, useSpinPick: (id: string) => actual.useSpinSession.getState().picks[id] ?? null };
});

const render = (config?: BoxConfig) =>
  renderToStaticMarkup(
    <SpinBox
      onNavigate={() => {}}
      box={{ id: "spin", type: "spin", size: "2x2", ...(config ? { config } : {}) }}
      configure={() => {}}
      remove={() => {}}
    />,
  );

/** A toggle's pressed state, read off the button whose text ends in its label. */
const pressed = (html: string, label: string) =>
  html
    .split("</button>")
    .find((chunk) => chunk.endsWith(`>${label}`))
    ?.match(/aria-pressed="(true|false)"/)?.[1];

describe("the Spin box", () => {
  beforeEach(() => {
    h.pools = FULL;
    h.loaded = true;
    useSpinSession.setState({ picks: { spin: "a1" } });
  });

  it("captions the held pick with Play and Spin ready and no reason", () => {
    const html = render();
    expect(html).toContain("Salt Meridian");
    expect(html).toContain("The Glass Orchard \u00b7 2019 \u00b7 11 tracks");
    expect(html).not.toContain("Turn on");
    expect(html).not.toMatch(/<button[^>]*disabled=""[^>]*>.*?Spin</);
  });

  it("keeps the held pick across a remount", () => {
    expect(render()).toContain("Salt Meridian");
    expect(render()).toContain("Salt Meridian");
    expect(useSpinSession.getState().picks.spin).toBe("a1");
  });

  it("starts with every kind on and reads the saved toggles", () => {
    expect(pressed(render(), "Albums")).toBe("true");
    const html = render({ single: false });
    expect(pressed(html, "Singles")).toBe("false");
    expect(pressed(html, "Playlists")).toBe("true");
  });

  it("says to turn a kind on when all are off, the held pick still playable", () => {
    const html = render({ album: false, single: false, playlist: false });
    expect(html).toContain("Turn on Albums, Singles or Playlists to spin.");
    expect(html).toContain("Salt Meridian");
    expect(html).toMatch(/<button[^>]*disabled=""[^>]*>.*?Spin</);
    expect(html).not.toMatch(/<button[^>]*disabled=""[^>]*>.*?Play</);
  });

  it("disables a kind the library has none of and never reads it as on", () => {
    h.pools = { ...FULL, playlist: [] };
    const html = render();
    expect(html).toMatch(/aria-pressed="false" aria-disabled="true"[^>]*>.*?Playlists</);
    expect(pressed(html, "Albums")).toBe("true");
  });

  it("says there is nothing to spin, a different line from all off, with no pick and no Play", () => {
    h.pools = { album: [], single: [], playlist: [] };
    useSpinSession.setState({ picks: { spin: null } });
    const html = render();
    expect(html).toContain("Nothing to spin yet.");
    expect(html).toContain("File an album, keep a single or make a playlist.");
    expect(html).not.toContain("Turn on");
    expect(html).toMatch(/<button[^>]*disabled=""[^>]*>.*?Play</);
    expect(html.match(/aria-disabled="true"/g)).toHaveLength(3);
  });

  it("claims nothing while the library loads", () => {
    h.loaded = false;
    h.pools = { album: [], single: [], playlist: [] };
    const html = render();
    expect(html).not.toContain("Nothing to spin yet");
    expect(html).not.toContain("Turn on");
  });
});
