// -- Test Imports --
import { beforeEach, describe, expect, it, vi } from "vitest";
import { renderToStaticMarkup } from "react-dom/server";

// -- Unit Imports --
import { ItemsBox } from "./ItemsBox";

// -- Type Imports --
import type { HomeItem } from "./homeItem";
import type { ItemFit } from "./itemFit";

const h = vi.hoisted(() => ({
  plays: true,
  fit: null as null | ItemFit,
}));

// The body is never measured without a DOM, so the fit is set per case.
vi.mock("./itemFit", async (load) => ({
  ...(await load<typeof import("./itemFit")>()),
  fitItems: () => h.fit,
}));
vi.mock("./useItemActions", () => ({ useItemActions: () => ({ plays: h.plays, activate: () => {} }) }));
vi.mock("../../covers/useTrackThumb", () => ({ useCachedCover: () => null }));
vi.mock("../../albums/useAlbumCover", () => ({ useAlbumCover: () => ({ src: null, loading: false }) }));
vi.mock("../../../state/organize/store", () => ({ useGenres: () => [], useLoadGenres: () => async () => {} }));

const item = (id: number, over: Partial<HomeItem> = {}): HomeItem => ({
  key: `t${id}`,
  kind: "track",
  id,
  title: `Track ${id}`,
  artist: "Marlow",
  album: "Salt Meridian",
  year: 2019,
  durationSecs: 200,
  trackCount: 1,
  trackIds: [id],
  genreIds: [],
  gone: false,
  ...over,
});

const items = Array.from({ length: 10 }, (_, i) => item(i + 1));
const base: ItemFit = { lead: false, shape: "strip", count: 0, cardSize: 88, wide: false };

const render = (list: HomeItem[], layout: "feature" | "cards" | "list" = "feature") =>
  renderToStaticMarkup(
    <ItemsBox
      label="Recently played"
      items={list}
      layout={layout}
      size="2x2"
      invite="Play something"
      seeAllLabel="See all"
      onSeeAll={() => {}}
      onNavigate={() => {}}
    />,
  );

const count = (html: string, text: string) => html.split(text).length - 1;

beforeEach(() => {
  h.plays = true;
});

describe("a list box", () => {
  it("leads with a feature over the strip in Feature", () => {
    h.fit = { ...base, lead: true, count: 5 };
    const html = render(items);
    expect(html).toContain('data-layout="feature"');
    expect(html).toContain("aria-label=\"Track 1, track\"");
    expect(html).toContain("aria-label=\"Track 6, track\"");
    expect(html).not.toContain("Track 7");
  });

  it("draws large cards at the fitted edge in Cards", () => {
    h.fit = { ...base, shape: "cards", count: 3, cardSize: 240 };
    const html = render(items, "cards");
    expect(html).toContain("width:240px");
    expect(html).toContain("Track 3");
    expect(html).not.toContain("Track 4");
  });

  it("draws rows with the extra column and the length in List", () => {
    h.fit = { ...base, shape: "list", count: 2 };
    const html = render(items, "list");
    expect(html).toContain("From Salt Meridian");
    expect(html).toContain("3:20");
    expect(html).not.toContain("Track 3");
  });

  it("adds the album column to a wide list", () => {
    h.fit = { ...base, shape: "list", count: 1, wide: true };
    expect(count(render(items, "list"), "Salt Meridian")).toBe(2);
  });

  it("shows the invite and no See all when empty", () => {
    h.fit = base;
    const html = render([]);
    expect(html).toContain("Play something");
    expect(html).not.toContain("See all");
  });

  it("draws no play disc with the player off", () => {
    h.fit = { ...base, count: 2 };
    expect(render(items)).toContain("lucide-play");
    h.plays = false;
    expect(render(items)).not.toContain("lucide-play");
  });

  it("marks a gone item and gives it no click", () => {
    h.fit = { ...base, shape: "list", count: 1 };
    const html = render([item(1, { gone: true })], "list");
    expect(html).toContain("Gone");
    expect(html).toContain('aria-disabled="true"');
    expect(html).toContain("Track 1, gone from disk");
  });
});
