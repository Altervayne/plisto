// -- Test Imports --
import { beforeEach, describe, expect, it, vi } from "vitest";

// -- Unit Imports --
import { applyClear, applyLibrary, applyOwnArt } from "./coverApply";
import { commandToIpc, invertCommand } from "../organize/orgCommands";
import type { SetCover } from "../organize/orgCommands";

// -- IPC Imports --
import * as ipc from "../../lib/ipc";

// -- Utils Imports --
import { LIBRARY_COVERS } from "../../components/covers/library/registry";

// -- Type Imports --
import type { CoverState } from "../../types";

const recorded: SetCover[] = [];

vi.mock("../../lib/ipc", () => ({
  coverState: vi.fn(),
  importLibraryCover: vi.fn(async () => ({ cover_id: 90 })),
  setCoverBinding: vi.fn(async () => {}),
}));

vi.mock("../organize/store", () => ({
  useOrganizeStore: { getState: () => ({ recordCover: (e: SetCover) => recorded.push(e) }) },
}));

vi.mock("./coverRefresh", () => ({ refreshCoverSlots: vi.fn() }));
vi.mock("./coverToast", () => ({ announceCover: vi.fn() }));
vi.mock("../home/spotlightPrefs", () => ({ retargetSpotlightPrefs: vi.fn(), revertSpotlightPrefs: vi.fn() }));
vi.mock("../../components/covers/library/coverRenderer", () => ({
  FULL_QUALITY: 1,
  TIER_QUALITY: 0,
  renderLibraryCover: vi.fn(async () => new Blob([new Uint8Array([1])])),
}));

const target = { kind: "tracks" as const, ids: [7, 8] };
const LIBRARY_ID = LIBRARY_COVERS[0].id;

function state(coverId: number | null, keptArtId: number | null, source: "library" | "file"): CoverState {
  return { cover_id: coverId, kept_art_id: keptArtId, source, own_art: false } as unknown as CoverState;
}

// Track 7 wears a Plisto cover over a kept image, track 8 an image of its own.
function readTwoTracks(): void {
  vi.mocked(ipc.coverState).mockImplementation(async (t) =>
    t.kind === "tracks" && t.ids[0] === 7 ? state(50, 40, "library") : state(41, null, "file"),
  );
}

// Undoing the one recorded step writes each track back to the binding it was read with.
async function expectOneStepUndo(): Promise<void> {
  expect(recorded).toHaveLength(1);
  vi.mocked(ipc.setCoverBinding).mockClear();
  await commandToIpc(invertCommand(recorded[0]));
  expect(vi.mocked(ipc.setCoverBinding).mock.calls).toEqual([
    [{ kind: "tracks", ids: [7] }, 50, 40],
    [{ kind: "tracks", ids: [8] }, 41, null],
  ]);
}

describe("cover apply flows", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    recorded.length = 0;
    readTwoTracks();
  });

  it("clear undoes in one step", async () => {
    await applyClear(target);
    await expectOneStepUndo();
  });

  it("show your art undoes in one step", async () => {
    await applyOwnArt(target);
    await expectOneStepUndo();
  });

  it("keep it undoes in one step", async () => {
    await applyLibrary(target, LIBRARY_ID, { seed: "s", title: "T" }, "track");
    await expectOneStepUndo();
  });
});
