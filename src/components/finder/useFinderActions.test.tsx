// -- Test Imports --
import { beforeEach, describe, expect, it, vi } from "vitest";
import { renderToStaticMarkup } from "react-dom/server";

// -- Unit Imports --
import { destinationEntries } from "./finderIndex";
import { useFinderActions } from "./useFinderActions";
import type { FinderActions } from "./useFinderActions";

const h = vi.hoisted(() => {
  const none = () => () => {};
  return {
    none,
    openAlbumTwins: vi.fn(),
    openDuplicates: vi.fn(),
    go: vi.fn(),
  };
});

vi.mock("../../state/store", () => ({
  useRevealLibraryTrack: h.none,
  useSetLibraryFacets: h.none,
  useSetLibraryGone: h.none,
  useSetLibraryMissingMetadata: h.none,
  useSetLibrarySearch: h.none,
}));
vi.mock("../../state/player/store", () => ({
  usePlayerActions: () => ({ play: h.none(), addToQueue: h.none(), playNext: h.none() }),
}));
vi.mock("../../state/player/queueToast", () => ({ announceAfterBlock: h.none() }));
vi.mock("../../state/shell/store", () => ({
  openLyrics: h.none(),
  openPluginHub: h.none(),
  useOpenAlbumTwins: () => h.openAlbumTwins,
  useOpenDuplicates: () => h.openDuplicates,
  useOpenSettings: h.none,
}));

const nav = { go: h.go, openAlbum: h.none(), openSingle: h.none(), openPlaylist: h.none(), openPlugin: h.none() };

let actions: FinderActions;
function Probe() {
  actions = useFinderActions(nav);
  return null;
}

const destination = (id: "albumTwins" | "duplicates") => destinationEntries([{ mode: id, label: id }])[0];

beforeEach(() => {
  vi.clearAllMocks();
  renderToStaticMarkup(<Probe />);
});

describe("finder destination rows", () => {
  it("opens the same-named albums sheet over the current view", () => {
    actions.open(destination("albumTwins"));
    expect(h.openAlbumTwins).toHaveBeenCalledTimes(1);
    expect(h.openDuplicates).not.toHaveBeenCalled();
    expect(h.go).not.toHaveBeenCalled();
  });

  it("still opens the duplicates sheet from its own row", () => {
    actions.open(destination("duplicates"));
    expect(h.openDuplicates).toHaveBeenCalledTimes(1);
    expect(h.openAlbumTwins).not.toHaveBeenCalled();
  });
});
