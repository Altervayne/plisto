// -- Test Imports --
import { describe, expect, it, vi } from "vitest";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";

// -- Unit Imports --
import { BOX_COMPONENTS } from "./boxRegistry";

// -- Type Imports --
import type { ProjectionState } from "../../state/projectionStatus";

const h = vi.hoisted(() => ({
  status: "loading" as ProjectionState,
  held: false,
  entry: null as null | { summary: { albumCount: number } },
  favourites: [] as unknown[],
}));

vi.mock("../../hooks/useDelayedFlag", () => ({ useDelayedFlag: (on: boolean) => on && h.held }));
vi.mock("./StatBox", () => ({
  StatBox: ({ count }: { count: number | null }) => <i data-stat={count == null ? "none" : count} />,
}));
vi.mock("./PreviewBox", () => ({
  PreviewBox: ({ rows, invite, lead }: { rows: unknown[]; invite: string; lead?: never }) => (
    <i data-rows={rows.length} data-invite={invite}>
      {lead}
    </i>
  ),
}));
vi.mock("../../state/organize/tagProposals", () => ({ useTagEntry: () => h.entry }));
vi.mock("../organize/albumsFromTags/useLibraryTagReview", () => ({
  useLibraryTagReview: () => ({ open: () => {}, sheet: null }),
}));
vi.mock("./SuggestionBox", () => ({ SuggestionBox: () => null }));
vi.mock("../../state/projectionStatus", () => ({ useOrgStatus: () => h.status }));
vi.mock("../../state/covers/store", () => ({ useNeedsCoverCount: () => 0 }));
vi.mock("../../state/organize/store", () => ({
  useUnsortedTracks: () => [{ id: 1 }, { id: 2 }, { id: 3 }],
  useAlbumIndex: () => new Map(),
  useAlbumTracks: () => [],
  useMembership: () => [],
}));
vi.mock("../../state/player/playHistory", () => ({
  useMostPlayed: () => [],
  useRecentlyPlayed: () => [],
}));
vi.mock("../../state/player/store", () => ({
  usePlayerActions: () => ({ play: () => {} }),
  usePlayerEnabled: () => false,
}));
vi.mock("../../state/shell/store", () => ({
  useSetHistoryLens: () => () => {},
  useSetFavouritesOpen: () => () => {},
}));
vi.mock("../../state/ratings/favourites", () => ({ useFavourites: () => h.favourites }));
vi.mock("../covers/useTrackThumb", () => ({ useTrackThumb: () => null }));
vi.mock("../../state/store", () => ({
  useSetLibraryFacets: () => () => {},
  useSetLibraryMissingMetadata: () => () => {},
  useTracks: () => [{ id: 1, raw_title: null, raw_artist: null, raw_album: null }],
}));

const render = (type: "unsortedStat" | "unsortedPreview" | "missingMetadata" | "favourites") =>
  renderToStaticMarkup(createElement(BOX_COMPONENTS[type], { onNavigate: () => {} }));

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
