// -- Test Imports --
import { beforeEach, describe, expect, it, vi } from "vitest";
import { renderToStaticMarkup } from "react-dom/server";

// -- Unit Imports --
import { NowPlayingWidget } from "./NowPlayingWidget";
import { streamNowFixture } from "../../state/player/streamFixtures";

// -- Type Imports --
import type { StreamNow, TrackRating } from "../../types";

const h = vi.hoisted(() => ({
  now: null as StreamNow | null,
  id: -41 as number | null,
  read: null as TrackRating | null,
  toggle: vi.fn(),
}));

vi.mock("../../state/player/store", () => ({
  useCurrentTrackId: () => h.id,
  usePlayerActions: () => ({ seek: () => {}, setRepeat: () => {} }),
  usePlayerStatus: () => ({ position_secs: 90, duration_secs: 0, repeat: "off", volume: 1 }),
  usePlayerSync: () => {},
  useSeatedStream: () => h.now,
}));
vi.mock("../../state/player/spectrum", () => ({ useSpectrumSync: () => {} }));
vi.mock("../../state/preferences/store", async (importOriginal) => ({
  ...(await importOriginal<typeof import("../../state/preferences/store")>()),
  useLoadPreferences: () => () => Promise.resolve(),
}));
vi.mock("../../lib/ipc", () => ({
  hideNowPlayingWidget: () => {},
  settleNowPlayingWidget: () => {},
  RATINGS_EVENT: "library:ratings",
  getTrackRating: () => Promise.resolve(null),
  setTrackFavourite: () => Promise.resolve([]),
  setTrackStars: () => Promise.resolve([]),
}));
// The widget reads its track through its own hook; a server render never runs its effects.
vi.mock("./useWidgetFavourite", () => ({ useWidgetFavourite: () => ({ read: h.read, toggle: h.toggle }) }));
// A fixed English translator, so the disabled reasons read as text.
vi.mock("../../i18n", async (orig) => {
  const real = await orig<typeof import("../../i18n")>();
  return { ...real, useT: () => real.createT("en") };
});
// The tooltip label is the only place the disabled reason surfaces; expose it as text.
vi.mock("../common/Tooltip/Tooltip", () => ({
  Tooltip: ({ label, children }: { label: string; children: React.ReactNode }) => (
    <>
      <i data-tip={label} />
      {children}
    </>
  ),
}));
vi.mock("../../lib/appWindow", () => ({ onWindowMoved: () => Promise.resolve(() => {}) }));
vi.mock("../tracks/useTrackCover", () => ({ useTrackCover: () => ({ cover: null }) }));
vi.mock("./useTrackDisplay", () => ({ useTrackDisplay: () => ({ title: null, artist: null }) }));
vi.mock("../common/Cover/Cover", () => ({ Cover: () => <i data-cover="" /> }));
vi.mock("./CoverBackdrop", () => ({ CoverBackdrop: () => null }));
vi.mock("./SpectrumRidge", () => ({ SpectrumRidge: () => null }));
vi.mock("./Transport", () => ({ Transport: () => null }));
vi.mock("./Volume", () => ({ Volume: () => null }));

const render = () => renderToStaticMarkup(<NowPlayingWidget />);

beforeEach(() => {
  h.now = streamNowFixture();
  h.id = -41;
  h.read = null;
});

describe("NowPlayingWidget with a stream seated", () => {
  it.each(["connecting", "buffering", "playing", "paused", "reconnecting"] as const)(
    "names the plugin and the stream in %s",
    (state) => {
      h.now = streamNowFixture({ state });
      const html = render();
      expect(html).toContain("Night Radio");
      expect(html).toContain("Marlo Fenn - Slow Harbor");
    },
  );

  it("shows the listened time in place of a scrubber, and the waiting word", () => {
    expect(render()).toContain("1:30 listened");
    h.now = streamNowFixture({ state: "buffering" });
    expect(render()).toContain("Buffering");
  });

  it("renders no Live text", () => {
    for (const live of [true, false]) {
      h.now = streamNowFixture({ live });
      expect(render()).not.toMatch(/\blive\b/i);
    }
  });
});

const rating = (over: Partial<TrackRating> = {}): TrackRating => ({
  track_id: 7,
  stars: 0,
  from_file: false,
  favourite: false,
  unratable: null,
  ...over,
});

const heartTag = (html: string) => /<button[^>]*aria-label="(Favourite|Remove from favourites)"[^>]*>/.exec(html)?.[0] ?? "";

describe("NowPlayingWidget favourite heart", () => {
  beforeEach(() => {
    h.now = null;
    h.id = 7;
  });

  it("shows the heart after the title for a library track", () => {
    h.read = rating();
    const html = render();
    expect(html.indexOf("Untitled")).toBeLessThan(html.indexOf('aria-label="Favourite"'));
    expect(heartTag(html)).not.toContain("aria-disabled");
  });

  it("keeps the heart neutral and inert until the first read lands", () => {
    const tag = heartTag(render());
    expect(tag).toContain('aria-disabled="true"');
    expect(tag).not.toContain("data-on");
  });

  it("reflects the read: filled for a favourite, outline otherwise", () => {
    h.read = rating({ favourite: true });
    expect(heartTag(render())).toContain("data-on");
    h.read = rating();
    expect(heartTag(render())).not.toContain("data-on");
  });

  it("disables the heart for a file that is gone, a stream and an opened file", () => {
    h.read = rating({ unratable: "missing" });
    expect(heartTag(render())).toContain('aria-disabled="true"');
    h.read = null;
    h.id = -41;
    expect(heartTag(render())).toContain('aria-disabled="true"');
    h.now = streamNowFixture();
    h.id = 7;
    expect(heartTag(render())).toContain('aria-disabled="true"');
  });

  it("says the source file is missing for a gone track and not in the library for a deleted one", () => {
    h.read = rating({ unratable: "missing" });
    expect(render()).toContain('data-tip="Source file is missing"');
    h.read = rating({ unratable: "not_in_library" });
    const html = render();
    expect(html).toContain('data-tip="Not in your library"');
    expect(html).not.toContain("Source file is missing");
  });

  it("shows no heart when nothing is playing", () => {
    h.id = null;
    const html = render();
    expect(html).toContain("Nothing playing");
    expect(html).not.toContain("Favourite");
  });
});
