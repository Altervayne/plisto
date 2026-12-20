// -- Test Imports --
import { beforeEach, describe, expect, it, vi } from "vitest";
import { renderToStaticMarkup } from "react-dom/server";

// -- Unit Imports --
import { PlayerHero } from "./PlayerHero";
import { streamNowFixture } from "../../state/player/streamFixtures";

// -- Type Imports --
import type { PlayerStatus, StreamNow } from "../../types";

const h = vi.hoisted(() => ({
  seated: true,
  now: null as StreamNow | null,
  position: 2538,
  duration: 0,
  requestPage: vi.fn(),
  stop: vi.fn(),
  folded: false,
  // Plain-function calls of PlayerHero run outside a render, where the store hook cannot.
  plain: false,
  // A server render reads a store's initial state, so the library track and its heart are served from here.
  track: null as { id: number; missing_at: number | null } | null,
  favourite: false,
  heartOne: vi.fn(),
}));

type Found = { type: unknown; props: Record<string, unknown> };

/** Finds the first element in an unrendered tree that satisfies `match`. */
function findElement(node: unknown, match: (el: Found) => boolean): Found | null {
  if (Array.isArray(node)) {
    for (const child of node) {
      const hit = findElement(child, match);
      if (hit) return hit;
    }
    return null;
  }
  if (node == null || typeof node !== "object") return null;
  const el = node as Found;
  if (match(el)) return el;
  return findElement(el.props?.children, match);
}

vi.mock("../../state/player/store", () => ({
  useSeatedStream: () => (h.seated ? h.now : null),
  usePlayerActions: () => ({ seek: () => {}, stop: h.stop }),
  usePlayerStatus: () =>
    ({ position_secs: h.position, duration_secs: h.duration, volume: 1 }) as PlayerStatus,
  usePlayingFrom: () => ({ kind: "album", id: 1, label: "Salt Flats at Dusk" }),
}));
vi.mock("../../state/player/windDown", () => ({
  useWindDownPhase: () => "off",
  useWindDownEase: () => 0,
}));
vi.mock("./windDown/WindDownButton", () => ({ WindDownButton: () => null }));
vi.mock("./windDown/RestedEnd", () => ({ RestedEnd: () => null }));
vi.mock("../../state/shell/store", () => ({ useRequestPluginPage: () => h.requestPage }));
vi.mock("../../state/preferences/store", async (orig) => ({
  ...(await orig<typeof import("../../state/preferences/store")>()),
  useSetPlayerCoverPosition: () => () => {},
}));
// Plain-function calls run outside a render, where React's own ref hook cannot.
vi.mock("react", async (orig) => {
  const real = await orig<typeof import("react")>();
  return { ...real, useRef: (value: unknown) => (h.plain ? { current: value } : real.useRef(value)) };
});
// A fixed English translator, so the component can also be called as a plain function.
vi.mock("../../i18n", async (orig) => {
  const real = await orig<typeof import("../../i18n")>();
  return { ...real, useT: () => real.createT("en") };
});
vi.mock("../tracks/useTrackCover", () => ({ useTrackCover: () => ({ cover: null }) }));
vi.mock("./useTrackDisplay", () => ({
  useTrackDisplay: () => ({ title: "Harbor Lights", artist: "Ines Varga" }),
}));
vi.mock("../common/Cover/Cover", () => ({ Cover: () => <i data-cover="" /> }));
vi.mock("../sound/SoundMenu", () => ({ SoundMenu: () => null }));
vi.mock("./ambient/AmbientButton", () => ({ AmbientButton: () => null }));
vi.mock("./Volume", () => ({ Volume: () => null }));
vi.mock("./Transport", () => ({ Transport: () => <i data-transport="" /> }));
vi.mock("./SequenceToggle", () => ({ SequenceToggle: ({ kind }: { kind: string }) => <i data-seq={kind} /> }));
vi.mock("./VisualizerButton", () => ({ VisualizerButton: () => <i data-viz="" /> }));
vi.mock("./CoverPositionToggle", () => ({ CoverPositionToggle: () => <i data-cover-toggle="" /> }));
// The real hook needs a render, which the plain-function calls in this file do not have.
vi.mock("./useCoverFlip", () => ({
  useCoverFlip: () => ({ capture: () => {}, tileRef: undefined }),
}));
vi.mock("./useFoldedRow", async (orig) => ({
  ...(await orig<typeof import("./useFoldedRow")>()),
  useFoldedRow: () => [{ current: null }, h.folded],
}));
vi.mock("../../state/ratings/useRatable", async (orig) => {
  const real = await orig<typeof import("../../state/ratings/useRatable")>();
  return {
    ...real,
    useRatableReason: (id: number | null) =>
      h.plain ? undefined : real.useReasonText()(real.ratableReason(id, h.seated ? h.now : null, h.track)),
  };
});
vi.mock("../../state/ratings/actions", () => ({ heartOne: h.heartOne }));
vi.mock("../../state/ratings/useTrackRating", () => ({
  useTrackRating: () => ({ stars: 0, fromFile: false, favourite: h.favourite }),
}));
vi.mock("../common/Tooltip", () => ({ Tooltip: ({ children }: { children: unknown }) => children as never }));

const render = () => renderToStaticMarkup(<PlayerHero trackId={-41} onNavigate={() => {}} />);

beforeEach(() => {
  h.seated = true;
  h.now = streamNowFixture();
  h.position = 2538;
  h.duration = 0;
  h.folded = false;
  h.plain = false;
  h.track = null;
  h.favourite = false;
});

describe("PlayerHero with a stream seated", () => {
  it("names the plugin in the source line, as a link, under the Streaming from label", () => {
    const html = render();
    expect(html).toContain("Streaming from");
    expect(html).toMatch(/<button[^>]*>Night Radio<\/button>/);
    expect(html).not.toContain("Salt Flats at Dusk");
    expect(html).not.toContain("Playing from");
  });

  it("leads with the now line and puts the title beneath it", () => {
    const html = render();
    expect(html.indexOf("Marlo Fenn - Slow Harbor")).toBeLessThan(html.indexOf("Lowlight Jazz"));
    expect(html).not.toContain("Harbor Lights");
  });

  it("leads with the title over the artist when there is no now line", () => {
    h.now = streamNowFixture({ now: null, title: "Glass Orchard", artist: "Mira Okonkwo" });
    const html = render();
    expect(html.indexOf("Glass Orchard")).toBeLessThan(html.indexOf("Mira Okonkwo"));
  });

  it("keeps an empty second line when the plugin gives no artist, so the block holds its height", () => {
    h.now = streamNowFixture({ now: null, artist: null });
    const html = render();
    expect(html).not.toContain("Unknown Artist");
    expect(html).toMatch(/<p class="[^"]*artist[^"]*"> <\/p>/);
  });

  it("shows the wait word in the scrubbable item's times for connecting and reconnecting too", () => {
    h.duration = 2900;
    for (const [state, word] of [
      ["connecting", "Connecting"],
      ["reconnecting", "Reconnecting"],
    ] as const) {
      h.now = streamNowFixture({ live: false, seekable: true, state });
      const html = render();
      expect(html).toContain('role="slider"');
      expect(html).toContain(word);
    }
  });

  it("requests the plugin's page from the source link", () => {
    h.plain = true;
    const tree = PlayerHero({ trackId: -41, onNavigate: () => {} });
    const line = findElement(tree, (el) => (el.type as { name?: string }).name === "StreamSourceLine");
    const source = (line?.type as (p: unknown) => unknown)(line?.props);
    const link = findElement(source, (el) => el.type === "button");
    (link?.props.onClick as () => void)();
    expect(h.requestPage).toHaveBeenCalledWith("night-radio", null);
  });

  it("shows no scrubber for a stream with no known length, only the time listened", () => {
    const html = render();
    expect(html).not.toContain('role="slider"');
    expect(html).toContain("42:18 listened");
  });

  it("shows no scrubber for a known length that is not seekable", () => {
    h.duration = 2900;
    h.now = streamNowFixture({ live: false, seekable: false });
    const html = render();
    expect(html).not.toContain('role="slider"');
    expect(html).toContain("42:18 listened");
  });

  it("keeps the scrubber and both times for a seekable item of known length", () => {
    h.duration = 2900;
    h.position = 761;
    h.now = streamNowFixture({ live: false, seekable: true, now: null });
    const html = render();
    expect(html).toContain('role="slider"');
    expect(html).toContain("12:41");
    expect(html).toContain("48:20");
  });

  it.each([
    ["connecting", "Connecting"],
    ["buffering", "Buffering"],
    ["reconnecting", "Reconnecting"],
  ] as const)("shows the word %s in the listened slot", (state, word) => {
    h.now = streamNowFixture({ state });
    const html = render();
    expect(html).toContain(word);
    expect(html).not.toContain(" listened");
  });

  it("shows Buffering between the times of a seek that waits on the download", () => {
    h.duration = 2900;
    h.position = 1798;
    h.now = streamNowFixture({ live: false, seekable: true, state: "buffering" });
    const html = render();
    expect(html).toContain('role="slider"');
    expect(html.indexOf("29:58")).toBeLessThan(html.indexOf("Buffering"));
    expect(html.indexOf("Buffering")).toBeLessThan(html.indexOf("48:20"));
  });

  it("leads the trailing group with Stop, which stops the stream", () => {
    const html = render();
    expect(html.indexOf('data-transport=""')).toBeLessThan(html.indexOf('aria-label="Stop"'));
    h.plain = true;
    const tree = PlayerHero({ trackId: -41, onNavigate: () => {} });
    const stop = findElement(tree, (el) => el.props?.["aria-label"] === "Stop");
    (stop?.props.onClick as () => void)();
    expect(h.stop).toHaveBeenCalledTimes(1);
  });

  it("renders no Live text for a live item", () => {
    h.now = streamNowFixture({ live: true });
    expect(render()).not.toMatch(/\blive\b/i);
  });

  it("puts no animation class on the phase word", () => {
    h.now = streamNowFixture({ state: "reconnecting" });
    expect(render()).not.toMatch(/class="[^"]*(anim|pulse|blink|fade|spin|shimmer|flash)/i);
  });
});

describe("PlayerHero transport row", () => {
  it.each([true, false])("flanks the cluster with shuffle then repeat and leads with the visualizer (stream %s)", (seated) => {
    h.seated = seated;
    h.now = seated ? streamNowFixture() : null;
    const html = render();
    const order = [html.indexOf("data-viz"), html.indexOf('data-seq="shuffle"'), html.indexOf("data-transport"), html.indexOf('data-seq="repeat"')];
    expect(order.every((at) => at > -1)).toBe(true);
    expect([...order].sort((a, b) => a - b)).toEqual(order);
  });

  it("has no Stop outside a stream", () => {
    h.seated = false;
    h.now = null;
    expect(render()).not.toContain('aria-label="Stop"');
  });
});

describe("PlayerHero with no stream", () => {
  it("is the library hero: the playing-from line, the track and its artist", () => {
    h.seated = false;
    h.now = null;
    h.duration = 266;
    h.position = 72;
    const html = render();
    expect(html).toContain("Playing from");
    expect(html).toContain("Salt Flats at Dusk");
    expect(html).toContain("Harbor Lights");
    expect(html).toContain("Ines Varga");
    expect(html).toContain('role="slider"');
  });
});

describe("PlayerHero transport row order", () => {
  it("keeps Sound and Visualizer before the transport at normal width", () => {
    const html = render();
    expect(html.indexOf("data-viz")).toBeLessThan(html.indexOf("data-transport"));
  });

  it("puts the transport before Sound and Visualizer when the row is folded", () => {
    h.folded = true;
    const html = render();
    expect(html.indexOf("data-transport")).toBeLessThan(html.indexOf("data-viz"));
    expect(html.indexOf("data-viz")).toBeLessThan(html.indexOf('aria-label="Stop"'));
  });
});

// The heart button carries aria-disabled only when it cannot act.
const HEART_DISABLED = /aria-label="(Favourite|Remove from favourites)"[^>]*aria-disabled="true"/;

describe("PlayerHero favourite heart", () => {
  const library = (over: { missing_at?: number | null; favourite?: boolean } = {}) => {
    h.track = { id: 7, missing_at: over.missing_at ?? null };
    h.favourite = over.favourite ?? false;
  };
  const renderTrack = () => renderToStaticMarkup(<PlayerHero trackId={7} onNavigate={() => {}} />);

  beforeEach(() => {
    h.seated = false;
    h.now = null;
    library();
  });

  it("puts the heart in the title row, after the title, with no stars", () => {
    const html = renderTrack();
    expect(html).toContain('aria-label="Favourite"');
    expect(html.indexOf("Harbor Lights")).toBeLessThan(html.indexOf('aria-label="Favourite"'));
    expect(html).not.toContain("Rate 1 star");
  });

  it("is enabled for a present library track and fills for a favourite", () => {
    expect(renderTrack()).not.toMatch(HEART_DISABLED);
    library({ favourite: true });
    const html = renderTrack();
    expect(html).toContain('aria-label="Remove from favourites"');
    expect(html).toContain("data-on");
  });

  it("is disabled for a gone track, an opened file and a plugin stream", () => {
    library({ missing_at: 1700000000 });
    expect(renderTrack()).toMatch(HEART_DISABLED);
    expect(render()).toMatch(HEART_DISABLED);
    h.seated = true;
    h.now = streamNowFixture();
    expect(renderTrack()).toMatch(HEART_DISABLED);
  });


  it("hearts the playing track on click, and un-hearts a favourite", () => {
    h.plain = true;
    const tree = PlayerHero({ trackId: 7, onNavigate: () => {} });
    const heart = findElement(tree, (el) => (el.type as { name?: string }).name === "HeartButton");
    const press = () => {
      const button = findElement(
        (heart?.type as (p: unknown) => unknown)(heart?.props),
        (el) => el.type === "button",
      );
      (button?.props.onClick as (e: unknown) => void)({ stopPropagation: () => {} });
    };
    press();
    expect(h.heartOne).toHaveBeenLastCalledWith(7, true);
    h.favourite = true;
    press();
    expect(h.heartOne).toHaveBeenLastCalledWith(7, false);
  });
});

describe("PlayerHero cover position", () => {
  const renderAt = (corner: boolean) =>
    renderToStaticMarkup(<PlayerHero trackId={7} onNavigate={() => {}} corner={corner} />);

  beforeEach(() => {
    h.seated = false;
    h.now = null;
    h.track = { id: 7, missing_at: null };
  });

  it("has no anchor and no corner mark when centered", () => {
    const html = renderAt(false);
    expect(html).not.toContain("data-cover-anchor");
    expect(html).not.toContain('data-cover="corner"');
  });

  it("marks the column and adds one hidden anchor in the corner", () => {
    const html = renderAt(true);
    expect(html).toContain('data-cover="corner"');
    expect(html.match(/data-cover-anchor/g)).toHaveLength(1);
    expect(html).toMatch(/<span[^>]*aria-hidden="true"[^>]*data-cover-anchor=""/);
  });

  it("keeps the source, title, heart and artist in order in the corner", () => {
    const html = renderAt(true);
    const order = [
      html.indexOf("Salt Flats at Dusk"),
      html.indexOf("Harbor Lights"),
      html.indexOf('aria-label="Favourite"'),
      html.indexOf("Ines Varga"),
    ];
    expect(order.every((at) => at > -1)).toBe(true);
    expect([...order].sort((a, b) => a - b)).toEqual(order);
  });

  it("puts the toggle after the visualizer and before shuffle, and after the transport when folded", () => {
    const html = renderAt(false);
    expect(html.indexOf("data-viz")).toBeLessThan(html.indexOf("data-cover-toggle"));
    expect(html.indexOf("data-cover-toggle")).toBeLessThan(html.indexOf('data-seq="shuffle"'));
    h.folded = true;
    const folded = renderAt(false);
    expect(folded.indexOf("data-transport")).toBeLessThan(folded.indexOf("data-cover-toggle"));
  });

  it("still names the plugin in the source line for a stream in the corner", () => {
    h.seated = true;
    h.now = streamNowFixture();
    const html = renderAt(true);
    expect(html).toMatch(/<button[^>]*>Night Radio<\/button>/);
    expect(html).toContain('data-cover="corner"');
  });
});

describe("PlayerHero cover tile mode", () => {
  type Mode = "show" | "drawn" | "none";
  const renderMode = (tile: Mode, corner = false, edge: "ring" | "gloss" = "ring") =>
    renderToStaticMarkup(<PlayerHero trackId={7} onNavigate={() => {}} corner={corner} tile={tile} edge={edge} />);

  beforeEach(() => {
    h.seated = false;
    h.now = null;
    h.track = { id: 7, missing_at: null };
  });

  it("leaves the art alone and draws no tile for show", () => {
    const html = renderMode("show");
    expect(html).not.toContain("data-tile");
    expect(html).not.toContain("data-edge");
  });

  it("fades the art and lays one drawn tile with the kind's edge for drawn", () => {
    const html = renderMode("drawn");
    expect(html).toContain('data-tile="drawn"');
    expect(html.match(/data-edge="ring"/g)).toHaveLength(1);
    expect(renderMode("drawn", false, "gloss")).toContain('data-edge="gloss"');
  });

  it("fades the art and draws no tile for none", () => {
    const html = renderMode("none");
    expect(html).toContain('data-tile="none"');
    expect(html).not.toContain("data-edge");
  });

  it.each(["show", "drawn", "none"] as const)("keeps the source, title, heart and artist in order in the corner (%s)", (tile) => {
    const html = renderMode(tile, true);
    const order = [
      html.indexOf("Salt Flats at Dusk"),
      html.indexOf("Harbor Lights"),
      html.indexOf('aria-label="Favourite"'),
      html.indexOf("Ines Varga"),
    ];
    expect(order.every((at) => at > -1)).toBe(true);
    expect([...order].sort((a, b) => a - b)).toEqual(order);
  });
});
