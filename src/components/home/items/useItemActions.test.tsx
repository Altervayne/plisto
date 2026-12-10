// -- Test Imports --
import { beforeEach, describe, expect, it, vi } from "vitest";
import { renderToStaticMarkup } from "react-dom/server";

// -- Unit Imports --
import { useItemActions } from "./useItemActions";

// -- Type Imports --
import type { HomeItem } from "./homeItem";
import type { ItemActions } from "./useItemActions";

const h = vi.hoisted(() => ({
  enabled: true,
  play: vi.fn(),
  go: vi.fn(),
  reveal: vi.fn(),
  facets: vi.fn(),
}));

vi.mock("../../../state/player/store", () => ({
  usePlayerEnabled: () => h.enabled,
  usePlayerActions: () => ({ play: h.play }),
}));
vi.mock("../../../state/store", () => ({
  useRevealLibraryTrack: () => h.reveal,
  useSetLibraryFacets: () => h.facets,
  useSetLibraryGone: () => () => {},
  useSetLibraryMissingMetadata: () => () => {},
  useSetLibrarySearch: () => () => {},
}));

let actions: ItemActions;
function Probe() {
  actions = useItemActions(h.go);
  return null;
}

const item = (over: Partial<HomeItem>): HomeItem => ({
  key: "x",
  kind: "track",
  id: 1,
  title: "Cold Open",
  artist: "",
  album: null,
  year: null,
  durationSecs: null,
  trackCount: 1,
  trackIds: [1],
  genreIds: [],
  gone: false,
  ...over,
});

const track = item({});
const album = item({ kind: "album", id: 7, title: "Salt Meridian", trackIds: [3, 4, 5] });
const single = item({ kind: "single", id: 9, title: "Coast", trackIds: [6] });
const HOME = { kind: "home" };

beforeEach(() => {
  vi.clearAllMocks();
});

describe("Home item clicks with the player on", () => {
  beforeEach(() => {
    h.enabled = true;
    renderToStaticMarkup(<Probe />);
  });

  it("plays a track alone", () => {
    actions.activate(track);
    expect(h.play).toHaveBeenCalledWith([1], 0, { kind: "single", id: 1, label: "Cold Open" }, undefined, HOME);
    expect(actions.plays).toBe(true);
  });

  it("plays an album as itself", () => {
    actions.activate(album);
    expect(h.play).toHaveBeenCalledWith([3, 4, 5], 0, { kind: "album", id: 7, label: "Salt Meridian" }, undefined, HOME);
  });

  it("plays a single's track", () => {
    actions.activate(single);
    expect(h.play).toHaveBeenCalledWith([6], 0, { kind: "singles" }, undefined, HOME);
  });

  it("does nothing for a gone item", () => {
    actions.activate({ ...track, gone: true });
    expect(h.play).not.toHaveBeenCalled();
  });
});

describe("Home item clicks with the player off", () => {
  beforeEach(() => {
    h.enabled = false;
    renderToStaticMarkup(<Probe />);
  });

  it("opens an album in its drawer", () => {
    actions.activate(album);
    expect(h.go).toHaveBeenCalledWith({ segment: "albums", drawer: 7 });
    expect(h.play).not.toHaveBeenCalled();
    expect(actions.plays).toBe(false);
  });

  it("opens a single in the Singles drawer", () => {
    actions.activate(single);
    expect(h.go).toHaveBeenCalledWith({ segment: "singles", drawer: 9 });
  });

  it("reveals a track in All Tracks, cleared of every narrowing", () => {
    actions.activate(track);
    expect(h.facets).toHaveBeenCalledWith([]);
    expect(h.go).toHaveBeenCalledWith({ segment: "tracks" });
    expect(h.reveal).toHaveBeenCalledWith(1);
  });

  it("does nothing for a gone item", () => {
    actions.activate({ ...album, gone: true });
    expect(h.go).not.toHaveBeenCalled();
  });
});
