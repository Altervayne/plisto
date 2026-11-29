// -- Test Imports --
import { beforeEach, describe, expect, it, vi } from "vitest";
import { renderToStaticMarkup } from "react-dom/server";

import type { TrackRow } from "../../../types";
import type { ToolSession } from "../../../state/shell/store";
import type { PickerModel } from "./usePickerModel";
import type { PickerRow } from "./pickerModel";

const h = vi.hoisted(() => ({
  tracks: [] as TrackRow[],
  path: null as string | null,
  openInEditor: vi.fn(),
}));

vi.mock("../../../state/store", () => ({ useTracks: () => h.tracks }));
vi.mock("../../../state/organize/store", () => ({ useAlbumIndex: () => new Map() }));
vi.mock("../../../state/fileWrites/store", () => ({ useFileWritesRunning: () => null }));
vi.mock("../../../state/trackEditor/editorGuard", () => ({
  openInEditor: h.openInEditor,
  useEditorRunning: () => false,
}));
vi.mock("../../../state/trackEditor/recentsPref", () => ({
  useEditorRecentRefs: () => [],
  useLastOpenAs: () => null,
}));
vi.mock("../../../lib/ipc", () => ({ destinationPresent: () => Promise.resolve(true) }));
vi.mock("../../../lib/dialog", () => ({ pickAudioFile: () => Promise.resolve(h.path) }));

// -- Unit Imports --
import { usePickerModel } from "./usePickerModel";

const SESSION: ToolSession = { verb: "split", source: { kind: "track", trackId: 1 }, seq: 3, focusLane: false };

// Runs the hook once through a static render and hands back what it returned.
function modelFor(session: ToolSession | null, onLeave = vi.fn()): PickerModel {
  let model: PickerModel | null = null;
  function Probe() {
    model = usePickerModel(session, onLeave);
    return null;
  }
  renderToStaticMarkup(<Probe />);
  return model!;
}

const flush = () => new Promise((resolve) => setTimeout(resolve, 0));

const row = (source: PickerRow["source"], key: string): PickerRow => ({
  key,
  source,
  title: "t",
  meta: "",
  secs: 100,
  format: "FLAC",
  state: "ok",
  outside: false,
  folder: null,
  fields: [],
});

beforeEach(() => {
  h.tracks = [];
  h.path = null;
  h.openInEditor.mockReset();
});

describe("usePickerModel pick", () => {
  it("asks the guard for the open file again, so a failed open can reopen", () => {
    const onLeave = vi.fn();
    modelFor(SESSION, onLeave).pick(row({ kind: "track", trackId: 1 }, "track:1"));
    expect(onLeave).toHaveBeenCalledOnce();
    expect(h.openInEditor).toHaveBeenCalledWith("split", { kind: "track", trackId: 1 }, { focusLane: true });
  });
});

describe("usePickerModel browse", () => {
  it("refuses a file the cutter cannot take, even one in the library", async () => {
    h.tracks = [{ id: 8, source_path: "C:\\Music\\side B.wma" } as TrackRow];
    h.path = "c:\\music\\side b.wma";
    modelFor(SESSION).browse();
    await flush();
    expect(h.openInEditor).not.toHaveBeenCalled();
  });

  it("opens a library path as its track, and any other path as an outside file", async () => {
    h.tracks = [{ id: 5, source_path: "C:\\Music\\set.flac" } as TrackRow];
    h.path = "c:\\music\\SET.flac";
    modelFor(SESSION).browse();
    await flush();
    expect(h.openInEditor).toHaveBeenLastCalledWith("split", { kind: "track", trackId: 5 }, { focusLane: true });

    h.path = "D:\\Rips\\show.mp3";
    modelFor(null).browse();
    await flush();
    expect(h.openInEditor).toHaveBeenLastCalledWith("split", { kind: "file", path: "D:\\Rips\\show.mp3" }, { focusLane: true });
  });
});
