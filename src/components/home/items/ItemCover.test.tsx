// -- Test Imports --
import { describe, expect, it, vi } from "vitest";
import { renderToStaticMarkup } from "react-dom/server";

// -- Unit Imports --
import { ItemCover } from "./ItemCover";

// -- Type Imports --
import type { HomeItem } from "./homeItem";

const h = vi.hoisted(() => ({ track: [] as number[], album: [] as number[] }));

vi.mock("../../covers/useTrackThumb", () => ({
  useCachedCover: (id: number) => {
    h.track.push(id);
    return null;
  },
}));
vi.mock("../../albums/useAlbumCover", () => ({
  useAlbumCover: (id: number) => {
    h.album.push(id);
    return { src: null, loading: false, reload: () => {} };
  },
}));

const item = (over: Partial<HomeItem>): HomeItem => ({
  key: "t1",
  kind: "track",
  id: 1,
  title: "Cold Open",
  artist: "Marlow",
  album: null,
  year: null,
  durationSecs: 200,
  trackCount: 1,
  trackIds: [1],
  genreIds: [],
  gone: false,
  ...over,
});

const render = (over: Partial<HomeItem>, disc = true) =>
  renderToStaticMarkup(<ItemCover item={item(over)} variant="tile" disc={disc} badge="3 plays" />);

describe("the item cover", () => {
  it("draws a track's own art with no record edge", () => {
    h.track.length = 0;
    const html = render({});
    expect(h.track).toEqual([1]);
    expect(html).not.toContain("data-record");
    expect(html).toContain("3 plays");
  });

  it("draws an album's art with its record edge", () => {
    h.album.length = 0;
    const html = render({ kind: "album", id: 7 });
    expect(h.album).toEqual([7]);
    expect(html).toContain("data-record");
  });

  it("draws a single from its album row, as a sleeve with no record", () => {
    h.album.length = 0;
    const html = render({ kind: "single", id: 9 });
    expect(h.album).toEqual([9]);
    expect(html).not.toContain("data-record");
  });

  it("carries the play disc only when asked", () => {
    expect(render({})).toContain("lucide-play");
    expect(render({}, false)).not.toContain("lucide-play");
  });

  it("dims a gone item and drops its disc", () => {
    const html = render({ gone: true });
    expect(html).toContain("data-gone");
    expect(html).not.toContain("lucide-play");
  });
});
