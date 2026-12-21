// -- Test Imports --
import { expect, it, vi } from "vitest";

const core = vi.hoisted(() => ({ invoke: vi.fn() }));
vi.mock("@tauri-apps/api/core", () => ({ invoke: core.invoke, Channel: class {} }));

// -- Unit Imports --
import { lyricsSave } from "./ipc";

// -- Type Imports --
import type { LyricsDoc } from "../types";

it("sends the expected hashes in both shapes", async () => {
  core.invoke.mockResolvedValue({ undoHandle: "u", reencoded: false });
  const doc = {} as LyricsDoc;
  await lyricsSave(3, doc, { sidecarHash: "s1", tagHash: "t1" });
  expect(core.invoke).toHaveBeenCalledWith("lyrics_save", {
    trackId: 3,
    doc,
    expect: { sidecarHash: "s1", tagHash: "t1" },
    expectedHash: "s1",
  });
});
