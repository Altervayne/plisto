// -- Test Imports --
import { beforeEach, describe, expect, it, vi } from "vitest";

// -- Unit Imports --
import { useShellNavigation } from "./useShellNavigation";
import { useLyricsDraft } from "../../state/lyrics/draft";
import { draftOf, editText, newDoc } from "../../lib/lyrics/draftModel";

// The hook runs as a plain function: React's hooks are stood in for, so its first state is the mode the
// test asks for and every state write is recorded.
const h = vi.hoisted(() => ({
  mode: "lyrics" as string,
  states: 0,
  writes: [] as Array<[number, unknown]>,
  routed: [] as unknown[],
}));

vi.mock("react", () => ({
  useState: (init: unknown) => {
    const slot = h.states++;
    const value = slot === 0 ? h.mode : typeof init === "function" ? (init as () => unknown)() : init;
    return [value, (next: unknown) => h.writes.push([slot, next])];
  },
  useRef: (current: unknown) => ({ current }),
  useCallback: (fn: unknown) => fn,
  useEffect: () => {},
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
  useSetOpenTool: () => () => {},
  useSetPluginRoute: () => () => {},
  useSettingsRequest: () => 0,
}));
vi.mock("../../lib/ipc", () => ({}));
vi.mock("../../state/player/useLyrics", () => ({ forgetLyrics: () => {} }));

const modeWrites = () => h.writes.filter(([slot]) => slot === 0).map(([, next]) => next);

function shell() {
  h.states = 0;
  return useShellNavigation({ standalone: false, sidebarExpanded: true, noLibrary: false });
}

beforeEach(() => {
  h.mode = "lyrics";
  h.writes = [];
  h.routed = [];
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
