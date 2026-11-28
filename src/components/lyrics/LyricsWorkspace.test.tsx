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
const h = vi.hoisted(() => ({ tracks: [] as unknown[] }));
vi.mock("../../state/store", () => ({ useTracks: () => h.tracks }));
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
