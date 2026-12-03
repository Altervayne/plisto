// -- Test Imports --
import { beforeEach, describe, expect, it, vi } from "vitest";

// -- Unit Imports --
import { useShellNavigation } from "./useShellNavigation";
import { useLyricsDraft } from "../../state/lyrics/draft";
import { useLyricsHold } from "../../state/lyrics/hold";
import { draftOf, editText, newDoc } from "../../lib/lyrics/draftModel";

// The hook runs as a plain function: React's hooks are stood in for, so its first state is the mode the
// test asks for and every state write is recorded.
const h = vi.hoisted(() => ({
  mode: "lyrics" as string,
  states: 0,
  writes: [] as Array<[number, unknown]>,
  routed: [] as unknown[],
  effects: [] as Array<() => unknown>,
  leave: vi.fn(),
}));

vi.mock("react", () => ({
  useState: (init: unknown) => {
    const slot = h.states++;
    const value = slot === 0 ? h.mode : typeof init === "function" ? (init as () => unknown)() : init;
    return [value, (next: unknown) => h.writes.push([slot, next])];
  },
  useRef: (current: unknown) => ({ current }),
  useCallback: (fn: unknown) => fn,
  useMemo: (fn: () => unknown) => fn(),
  useEffect: (effect: () => unknown) => {
    h.effects.push(effect);
  },
}));
vi.mock("../plugins/sidebar/usePluginZone", () => ({ usePluginZone: () => [] }));
vi.mock("../../state/collection/store", () => ({
  useRouteCollection: () => (target: unknown) => h.routed.push(target),
}));
vi.mock("../../state/player/store", () => ({ useAppMode: () => "both" }));
vi.mock("../../state/restorePoints/store", () => ({ useRestoreGeneration: () => 0 }));
vi.mock("../../state/shell/store", () => ({
  useLyricsTarget: () => null,
  useOpenTool: () => null,
  usePluginPageRequest: () => null,
  useSetFavouritesOpen: () => () => {},
  useSetPluginRoute: () => () => {},
  useSettingsRequest: () => 0,
}));
vi.mock("../../lib/ipc", () => ({ setUnsavedLyrics: () => Promise.resolve() }));
vi.mock("../../state/player/appLibraryHold", () => ({
  appLibraryHold: { enter: () => {}, leave: h.leave, captured: () => null },
}));
vi.mock("../../state/player/useLyrics", () => ({ forgetLyrics: () => {} }));

const modeWrites = () => h.writes.filter(([slot]) => slot === 0).map(([, next]) => next);

function shell() {
  h.states = 0;
  h.effects = [];
  return useShellNavigation({ standalone: false, sidebarExpanded: true, noLibrary: false });
}

beforeEach(() => {
  h.mode = "lyrics";
  h.writes = [];
  h.routed = [];
  h.leave.mockClear();
  useLyricsHold.setState({ held: null });
  useLyricsDraft.setState({ model: draftOf(newDoc()), pendingExit: null });
});

function makeDirty(): void {
  useLyricsDraft.getState().patch((m) => editText(m, 0, "unsaved", 7));
}

describe("leaving Lyrics", () => {
  it("goes at once with a clean draft", () => {
    shell().setMode("player");
    expect(modeWrites()).toEqual(["player"]);
  });

  it("asks first with a dirty draft, and goes once Discard is chosen", () => {
    makeDirty();
    shell().setMode("player");
    expect(modeWrites()).toEqual([]);
    expect(useLyricsDraft.getState().pendingExit).not.toBeNull();
    useLyricsDraft.getState().confirmExit();
    expect(modeWrites()).toEqual(["player"]);
  });

  it("holds a library jump, its route included, until Discard", () => {
    makeDirty();
    shell().navigate({ segment: "albums" });
    expect(h.routed).toEqual([]);
    useLyricsDraft.getState().confirmExit();
    expect(h.routed).toEqual([{ segment: "albums" }]);
    expect(modeWrites()).toEqual(["collection"]);
  });

  it("stays when Keep editing is chosen", () => {
    makeDirty();
    shell().setMode("settings");
    useLyricsDraft.getState().cancelExit();
    expect(modeWrites()).toEqual([]);
  });

  it("never asks off another destination", () => {
    h.mode = "player";
    makeDirty();
    shell().setMode("home");
    expect(modeWrites()).toEqual(["home"]);
  });
});

describe("a playlist target", () => {
  const playlistWrites = () => h.writes.filter(([slot]) => slot === 1).map(([, next]) => next);

  it("opens that playlist on the Playlists destination", () => {
    h.mode = "home";
    shell().navigate({ playlist: 7 });
    expect(playlistWrites()).toEqual([7]);
    expect(modeWrites()).toEqual(["playlists"]);
    expect(h.routed).toEqual([]);
  });

  it("is held with its playlist until Discard when Lyrics has unsaved edits", () => {
    makeDirty();
    shell().navigate({ playlist: 7 });
    expect(playlistWrites()).toEqual([]);
    useLyricsDraft.getState().confirmExit();
    expect(playlistWrites()).toEqual([7]);
    expect(modeWrites()).toEqual(["playlists"]);
  });

  it("is where the Player's playing-from link takes a playlist", () => {
    h.mode = "player";
    shell().onNavigate({ kind: "playlist", id: 4, label: "Late night" });
    expect(playlistWrites()).toEqual([4]);
    expect(modeWrites()).toEqual(["playlists"]);
  });
});

describe("the Lyrics hold", () => {
  const holding = () => useLyricsHold.setState({ held: { kind: "playing", trackId: 5, plugin: null, startSeq: 0 } });
  const runEffects = () => {
    for (const effect of h.effects) effect();
  };

  it("is released once the shell stands anywhere but Lyrics", () => {
    holding();
    h.mode = "albums";
    shell();
    runEffects();
    expect(h.leave).toHaveBeenCalledWith("lyrics");
    expect(useLyricsHold.getState().held).toBeNull();
  });

  it("is kept while the shell stays on Lyrics", () => {
    holding();
    shell();
    runEffects();
    expect(h.leave).not.toHaveBeenCalled();
    expect(useLyricsHold.getState().held).not.toBeNull();
  });
});
