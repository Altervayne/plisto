// -- Test Imports --
import { describe, expect, it, vi } from "vitest";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";

// -- Unit Imports --
import { BOX_COMPONENTS } from "./boxRegistry";
import { BOX_CATALOG, LAYOUT_KINDS } from "./boxCatalog";
import { chipCounts } from "../../state/lyrics/listModel";

// -- Type Imports --
import type { LyricsEntry } from "../../state/lyrics/listModel";
import type { ProjectionState } from "../../state/projectionStatus";
import type { BoxType, LayoutKind } from "./boxCatalog";

const h = vi.hoisted(() => ({
  status: "loading" as ProjectionState,
  held: false,
  entry: null as null | { summary: { albumCount: number } },
  favourites: [] as unknown[],
  tracks: [{ id: 1, raw_title: null, raw_artist: null, raw_album: null }] as unknown[],
  opened: [] as unknown[][],
  onClick: null as null | (() => void),
  played: [] as unknown[],
  stats: new Map<number, { playCount: number; lastPlayedAt: number }>(),
  rediscover: { rows: [] as unknown[], stats: new Map<number, { playCount: number; lastPlayedAt: number }>(), resolved: true },
  sorted: [] as unknown[],
}));

vi.mock("../../hooks/useDelayedFlag", () => ({ useDelayedFlag: (on: boolean) => on && h.held }));
vi.mock("./StatBox", () => ({
  StatBox: ({ count, calm, onClick }: { count: number | null; calm?: boolean; onClick: () => void }) => {
    h.onClick = onClick;
    return <i data-stat={count == null ? "none" : count} data-calm={calm ? "" : undefined} />;
  },
}));
vi.mock("./items/ItemsBox", () => ({
  ItemsBox: ({ items, invite, lead, layout, context, extra, badge, onSeeAll }: {
    items: unknown[];
    invite: string;
    lead?: never;
    layout: string;
    context?: (item: unknown) => string | undefined;
    extra?: (item: unknown) => string | null;
    badge?: (item: unknown) => string | null;
    onSeeAll?: () => void;
  }) => (

    <i
      data-rows={items.length}
      data-invite={invite}
      data-layout={layout}
      data-context={items[0] && context ? context(items[0]) : undefined}
      data-extra={items[0] && extra ? (extra(items[0]) ?? undefined) : undefined}
      data-badge={items[0] && badge ? (badge(items[0]) ?? undefined) : undefined}
      data-see-all={onSeeAll ? onSeeAll() ?? "" : undefined}
    >
      {lead}
    </i>
  ),
}));
vi.mock("./items/useItemActions", () => ({ useItemActions: () => ({ plays: false, activate: () => {} }) }));
vi.mock("../../state/organize/tagProposals", () => ({ useTagEntry: () => h.entry }));
vi.mock("../organize/albumsFromTags/useLibraryTagReview", () => ({
  useLibraryTagReview: () => ({ open: () => {}, sheet: null }),
}));
vi.mock("./SuggestionBox", () => ({ SuggestionBox: () => null }));
vi.mock("../../state/projectionStatus", () => ({ useOrgStatus: () => h.status }));
vi.mock("../../state/covers/store", () => ({ useNeedsCoverCount: () => 0 }));
vi.mock("../../state/organize/store", () => ({
  useUnsortedTracks: () => [{ id: 1 }, { id: 2 }, { id: 3 }],
  useUnsortedCount: () => 3,
  useAlbumIndex: () => new Map(),
  useAlbumTracks: () => [],
  useMembership: () => [],
}));
vi.mock("../../state/player/playHistory", () => ({
  useMostPlayed: () => h.played,
  useRecentlyPlayed: () => h.played,
  usePlayStats: () => h.stats,
  useRediscover: () => h.rediscover,
}));
vi.mock("../../state/player/store", () => ({
  usePlayerActions: () => ({ play: () => {} }),
  usePlayerEnabled: () => false,
}));
vi.mock("../../state/shell/store", () => ({
  openLyrics: (...args: unknown[]) => h.opened.push(args),
  useSetHistoryLens: () => () => {},
  useSetFavouritesOpen: () => () => {},
}));
vi.mock("../../state/ratings/favourites", () => ({ useFavourites: () => h.favourites }));
vi.mock("../covers/useTrackThumb", () => ({ useTrackThumb: () => null }));
vi.mock("../../state/store", () => ({
  useSetLibraryFacets: () => () => {},
  useSetLibraryMissingMetadata: () => () => {},
  useSetLibrarySort: () => (sort: unknown) => h.sorted.push(sort),
  useTracks: () => h.tracks,
}));

const render = (type: BoxType, layout?: LayoutKind) =>
  renderToStaticMarkup(
    createElement(BOX_COMPONENTS[type], {
      onNavigate: () => {},
      box: { id: type, type, size: BOX_CATALOG[type].size, ...(layout ? { layout } : {}) },
      configure: () => {},
      remove: () => {},
    }),
  );

describe("Home boxes while the albums have not loaded", () => {
  it("gives the stat boxes no count", () => {
    h.status = "loading";
    expect(render("unsortedStat")).toContain('data-stat="none"');
    expect(render("missingMetadata")).toContain('data-stat="none"');
  });

  it("lists no loose track and claims no all-clear in the preview", () => {
    h.status = "stalled";
    const html = render("unsortedPreview");
    expect(html).toContain('data-rows="0"');
    expect(html).toContain('data-invite=""');
  });

  it("says the albums are still loading once the wait is long enough to notice", () => {
    h.status = "loading";
    h.held = true;
    expect(render("unsortedPreview")).toContain('data-invite="Albums and playlists are still loading"');
    h.held = false;
  });

  it("counts and lists once ready", () => {
    h.status = "ready";
    expect(render("unsortedStat")).toContain('data-stat="3"');
    expect(render("unsortedPreview")).toContain('data-rows="3"');
  });
});

describe("The Unsorted preview's albums-from-tags line", () => {
  it("leads with the offer when proposals exist", () => {
    h.status = "ready";
    h.entry = { summary: { albumCount: 12 } };
    const html = render("unsortedPreview");
    expect(html).toContain("12 albums can be built from tags");
    expect(html).toContain("Review");
  });

  it("shows nothing when there is no entry", () => {
    h.status = "ready";
    h.entry = null;
    expect(render("unsortedPreview")).not.toContain("can be built");
  });

  it("shows nothing while the albums have not loaded", () => {
    h.status = "loading";
    h.entry = null;
    expect(render("unsortedPreview")).not.toContain("can be built");
  });
});

describe("The Favourites box", () => {
  const hearted = (id: number, title: string) => ({ id, title_edit: null, raw_title: title, raw_artist: "Artist", filename: "f.mp3" });

  it("shows the count and the latest three with no heart on their rows", () => {
    h.favourites = [hearted(1, "One"), hearted(2, "Two"), hearted(3, "Three"), hearted(4, "Four")];
    const html = render("favourites");
    expect(html).toContain("4 favourites");
    expect(html).toContain("One");
    expect(html).toContain("Three");
    expect(html).not.toContain("Four");
    expect(html).toContain("See all");
    expect(html).not.toContain("Remove from favourites");
    expect(html).not.toContain('aria-label="Favourite"');
  });

  it("says so, with its one line and no See all, when nothing is hearted", () => {
    h.favourites = [];
    const html = render("favourites");
    expect(html).toContain("No favourites yet");
    expect(html).toContain("Tap the heart on a track to keep it here.");
    expect(html).not.toContain("See all");
  });
});

describe("the lyrics missing box", () => {
  const row = (id: number, lyrics: string | null) => ({ id, lyrics });
  const stat = () => /data-stat="([^"]+)"/.exec(render("lyricsMissing"))?.[1];

  it("counts what the No lyrics chip counts", () => {
    const rows = [row(1, "none"), row(2, "plain"), row(3, "none"), row(4, "synced")];
    h.tracks = rows;
    const entries = rows.map((r) => ({ id: r.id, kind: r.lyrics }) as unknown as LyricsEntry);
    expect(stat()).toBe(String(chipCounts(entries).none));
    expect(stat()).toBe("2");
  });

  it("never reads zero before the library or the lyrics index has loaded", () => {
    h.tracks = [];
    expect(stat()).toBe("none");
    h.tracks = [row(1, "none"), row(2, null)];
    expect(stat()).toBe("none");
  });

  it("shows a true zero once every track has lyrics, and wears no pip", () => {
    h.tracks = [row(1, "plain"), row(2, "synced")];
    expect(stat()).toBe("0");
    expect(render("lyricsMissing")).toContain("data-calm");
  });

  it("opens the Lyrics workspace on the No lyrics chip", () => {
    h.tracks = [row(1, "none")];
    h.opened.length = 0;
    render("lyricsMissing");
    h.onClick?.();
    expect(h.opened).toEqual([[null, "none"]]);
  });
});

describe("the list boxes' layouts", () => {
  const LIST_BOXES: BoxType[] = ["unsortedPreview", "recentlyPlayed", "mostPlayed", "moreFromArtist", "favourites"];

  it.each(LIST_BOXES)("%s draws each of its layouts", (type) => {
    h.status = "ready";
    h.favourites = [{ id: 1, title_edit: null, raw_title: "One", raw_artist: "Artist", filename: "f.mp3", genre_ids: [] }];
    for (const kind of LAYOUT_KINDS) expect(render(type, kind)).toContain(`data-layout="${kind}"`);
  });

  it("draws Feature for a list box with no saved layout", () => {
    h.status = "ready";
    expect(render("recentlyPlayed")).toContain('data-layout="feature"');
    expect(render("unsortedPreview")).toContain('data-layout="feature"');
  });

  it("keeps the Favourites mosaic until a layout is picked", () => {
    h.favourites = [];
    const html = render("favourites");
    expect(html).not.toContain("data-layout");
    expect(html).toContain("No favourites yet");
  });
});

describe("the listening boxes' play lines", () => {
  const played = { id: 5, raw_title: "Cold Open", raw_artist: "Marlow", filename: "f.mp3", genre_ids: [] };

  it("gives Most played its play count, in the feature line and the List column", () => {
    h.played = [played];
    h.stats = new Map([[5, { playCount: 41, lastPlayedAt: 0 }]]);
    const html = render("mostPlayed", "list");
    expect(html).toContain('data-extra="41 plays"');
    expect(html).toContain('data-context="41 plays"');
  });

  it("gives Recently played how long ago it played", () => {
    h.played = [played];
    h.stats = new Map([[5, { playCount: 3, lastPlayedAt: Math.floor(Date.now() / 1000) - 12 * 60 }]]);
    const html = render("recentlyPlayed", "list");
    expect(html).toContain('data-extra="12 min ago"');
    expect(html).toContain('data-context="12 min ago"');
  });

  it("leaves the other boxes their own reading", () => {
    h.status = "ready";
    expect(render("unsortedPreview", "list")).not.toContain("data-extra");
    h.played = [];
    h.stats = new Map();
  });
});

describe("Rediscover", () => {
  const quiet = { id: 7, raw_title: "Grey Water", raw_artist: "Marlow", filename: "f.mp3", genre_ids: [], missing_at: null };
  const daysAgo = (n: number) => Math.floor(Date.now() / 1000) - n * 86400;

  it("badges the play count and words the full line with the last month", () => {
    h.rediscover = { rows: [quiet], stats: new Map([[7, { playCount: 17, lastPlayedAt: daysAgo(90) }]]), resolved: true };
    const html = render("rediscover", "list");
    expect(html).toContain('data-badge="17 plays"');
    expect(html).toMatch(/data-extra="17 plays . last played in [A-Za-z]+/);
  });

  it("shows the invite for an answered empty history and nothing while the read is pending", () => {
    h.rediscover = { rows: [], stats: new Map(), resolved: true };
    expect(render("rediscover")).toContain("Tracks you have played 3 times or more");
    h.rediscover = { rows: [], stats: new Map(), resolved: false };
    expect(render("rediscover")).toContain('data-invite=""');
  });
});

describe("Recently added", () => {
  const dated = (id: number, added_at: number | null) => ({
    id,
    raw_title: "T" + id,
    raw_artist: "A",
    raw_album: null,
    filename: "f.mp3",
    genre_ids: [],
    missing_at: null,
    added_at,
  });

  it("lists dated tracks only and invites when none is dated", () => {
    h.tracks = [dated(1, 1000), dated(2, null), dated(3, 3000)];
    expect(render("recentlyAdded")).toContain('data-rows="2"');
    h.tracks = [dated(2, null)];
    const html = render("recentlyAdded");
    expect(html).toContain('data-rows="0"');
    expect(html).toContain("New tracks you add show here.");
  });

  it("sees all on All Tracks sorted by Added, newest first", () => {
    h.tracks = [dated(1, 1000)];
    h.sorted = [];
    render("recentlyAdded");
    expect(h.sorted).toEqual([[{ id: "added_at", desc: true }]]);
  });
});
