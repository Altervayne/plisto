// -- Test Imports --
import { beforeEach, describe, expect, it, vi } from "vitest";
import { renderToStaticMarkup } from "react-dom/server";

// -- Framework Imports --
import { StrictMode } from "react";
import type { ReactNode } from "react";

// -- Unit Imports --
import { LyricsWorkspace } from "./LyricsWorkspace";
import { useLyricsWorkspace } from "../../state/lyrics/workspace";
import { openLyrics } from "../../state/shell/store";

// -- Type Imports --
import type { TrackRow } from "../../types";

// A server render reads a store's initial state, so the library is handed in by the hook.
const h = vi.hoisted(() => ({ tracks: [] as unknown[], collapsed: false, setCollapsed: vi.fn() }));
vi.mock("../../state/store", () => ({ useTracks: () => h.tracks }));
vi.mock("../../state/preferences/store", async (importOriginal) => ({
  ...(await importOriginal<typeof import("../../state/preferences/store")>()),
  useLyricsListCollapsed: () => h.collapsed,
  useSetLyricsListCollapsed: () => h.setCollapsed,
}));
vi.mock("./editor/LyricsEditor", () => ({ LyricsEditor: () => null }));
// The selection is read live, so a render shows the track a door landed on.
vi.mock("../../state/lyrics/workspace", async (importOriginal) => {
  const real = await importOriginal<typeof import("../../state/lyrics/workspace")>();
  return { ...real, useLyricsSelectedId: () => real.useLyricsWorkspace.getState().selectedId };
});
vi.mock("../common/Tooltip", () => ({ Tooltip: ({ children }: { children: ReactNode }) => children }));
vi.mock("../covers/useTrackThumb", () => ({ useTrackThumb: () => null }));

const track = (id: number, title: string): TrackRow =>
  ({
    id,
    filename: `${title}.flac`,
    raw_title: title,
    raw_artist: "The Glass Orchard",
    raw_album: "Salt Meridian",
    missing_at: null,
    lyrics: "plain",
    title_edit: null,
    artist_edit: null,
  }) as unknown as TrackRow;

const state = () => useLyricsWorkspace.getState();
const render = () =>
  renderToStaticMarkup(
    <StrictMode>
      <LyricsWorkspace />
    </StrictMode>,
  );

beforeEach(() => {
  h.tracks = [track(1, "Harbour Lights"), track(2, "Paper Lanterns")];
  h.collapsed = false;
  h.setCollapsed.mockReset();
  state().reset();
});

describe("the workspace under StrictMode", () => {
  it("shows the track a door asked for, selected", () => {
    openLyrics(2);
    render();
    // A server render shows a store's initial state, so the landing is read from the store: the workspace
    // must leave what the door applied alone, however many times it mounts.
    expect(state()).toMatchObject({ selectedId: 2, query: "", filter: null });
  });

  it("starts empty when no door asked", () => {
    render();
    expect(state().selectedId).toBeNull();
  });
});

describe("doors and visits", () => {
  it("a door while already on Lyrics lands again, on the new track", () => {
    openLyrics(1);
    state().select(2);
    openLyrics(1);
    expect(state().selectedId).toBe(1);
  });

  it("leaving and coming back without a door starts empty", () => {
    openLyrics(1);
    state().reset();
    render();
    expect(state().selectedId).toBeNull();
  });
});

// A collapsed list stays mounted but inert in a closed column; the expand slot opens in the header.
const listShut = (html: string) => /data-collapsed=""><div class="[^"]*" inert="">/.test(html);
const expandShown = (html: string) =>
  /data-shown=""><button[^>]*aria-label="Show the track list"/.test(html);

describe("the collapsible track list", () => {
  it("shows the list with its collapse control while open", () => {
    openLyrics(1);
    const html = render();
    expect(html).toContain('role="listbox"');
    expect(html).toContain('aria-label="Hide the track list"');
    expect(listShut(html)).toBe(false);
    expect(expandShown(html)).toBe(false);
  });

  it("gives the pane the whole width when collapsed, with the expand control in its header", () => {
    h.collapsed = true;
    openLyrics(1);
    const html = render();
    expect(listShut(html)).toBe(true);
    expect(expandShown(html)).toBe(true);
  });

  it("keeps the collapsed choice when a door lands on a track", () => {
    h.collapsed = true;
    openLyrics(1);
    render();
    openLyrics(2);
    const html = render();
    expect(state().selectedId).toBe(2);
    expect(listShut(html)).toBe(true);
    expect(h.setCollapsed).not.toHaveBeenCalled();
  });

  it("shows the list with nothing selected, where the pane has no expand control", () => {
    h.collapsed = true;
    const html = render();
    expect(html).toContain('role="listbox"');
    expect(listShut(html)).toBe(false);
    expect(html).not.toContain("Show the track list");
  });
});
