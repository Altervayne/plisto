// -- Test Imports --
import { beforeEach, describe, expect, it, vi } from "vitest";

// -- Unit Imports --
import { baseOf, convertibleOf, guardModeChange, selectGuarded, useLyricsDraft } from "./draft";
import { useLyricsWorkspace } from "./workspace";
import { lyricsTarget, openLyrics } from "../shell/store";
import { editText, newDoc, rowLines } from "../../lib/lyrics/draftModel";

// -- Type Imports --
import type { LyricsDoc, LyricsLine, LyricsView } from "../../types";

const ipc = vi.hoisted(() => ({
  lyricsForTrack: vi.fn(),
  lyricsSave: vi.fn(),
  lyricsUndo: vi.fn(),
  setSetting: vi.fn(),
  setUnsavedLyrics: vi.fn(),
  forgetLyrics: vi.fn(),
}));
vi.mock("../../lib/ipc", () => ({
  lyricsForTrack: ipc.lyricsForTrack,
  lyricsSave: ipc.lyricsSave,
  lyricsUndo: ipc.lyricsUndo,
  setSetting: ipc.setSetting,
  setUnsavedLyrics: ipc.setUnsavedLyrics,
}));
vi.mock("../player/useLyrics", () => ({ forgetLyrics: ipc.forgetLyrics }));

function line(text: string, stamps: number[] = []): LyricsLine {
  return { raw: text, stamps, words: [], text, tag: null, edited: false, ending: null };
}

function sidecarView(lines: LyricsLine[], hash: string, encoding = "UTF-8"): LyricsView {
  const doc: LyricsDoc = { ...newDoc(), lines, encoding, kind: "plain" };
  return {
    doc,
    source: { kind: "sidecar", name: "Harbour Lights.lrc", lyrics: "plain", lang: null },
    others: [],
    shared_stem: false,
    editable: true,
    sidecar_hash: hash,
  };
}

const TAGS_ONLY: LyricsView = {
  doc: { ...newDoc(), lines: [line("from the tags")], kind: "plain" },
  source: { kind: "tags", name: null, lyrics: "plain", lang: "eng" },
  others: [],
  shared_stem: false,
  editable: true,
  sidecar_hash: null,
};

const draft = () => useLyricsDraft.getState();
const texts = () => rowLines(draft().model!).map((l) => l.text);

/** Types into the first row, so the draft is dirty. */
function dirty(): void {
  draft().patch((m) => editText(m, 0, "Harbour lights are coming on!", 29));
}

beforeEach(async () => {
  vi.clearAllMocks();
  ipc.lyricsForTrack.mockResolvedValue(sidecarView([line("Harbour lights are coming on")], "h1"));
  ipc.setSetting.mockResolvedValue(undefined);
  ipc.setUnsavedLyrics.mockResolvedValue(undefined);
  useLyricsWorkspace.getState().reset();
  draft().reset();
  await draft().begin(7);
});

describe("begin", () => {
  it("reads the track and starts a clean draft on its lyrics file", () => {
    expect(ipc.lyricsForTrack).toHaveBeenCalledWith(7, undefined);
    expect(draft()).toMatchObject({ trackId: 7, phase: "ready", outcome: null });
    expect(texts()).toEqual(["Harbour lights are coming on"]);
  });

  it("starts empty when the lyrics come from the tags, and offers them as a start", async () => {
    ipc.lyricsForTrack.mockResolvedValue(TAGS_ONLY);
    await draft().begin(8);
    expect(texts()).toEqual([]);
    draft().startFromTags();
    expect(texts()).toEqual(["from the tags"]);
    expect(draft().model!.base.lines).toEqual([]);
  });

  it("re-reads under a picked encoding", async () => {
    await draft().begin(7, "windows-1252");
    expect(ipc.lyricsForTrack).toHaveBeenLastCalledWith(7, "windows-1252");
    expect(draft().encoding).toBe("windows-1252");
  });

  it("drops an answer for a track already left", async () => {
    let answer!: (v: LyricsView) => void;
    ipc.lyricsForTrack.mockReturnValueOnce(new Promise((r) => (answer = r)));
    const slow = draft().begin(9);
    await draft().begin(7);
    answer(sidecarView([line("stale")], "x"));
    await slow;
    expect(draft().trackId).toBe(7);
    expect(texts()).toEqual(["Harbour lights are coming on"]);
  });

  it("reads as failed when the read rejects", async () => {
    ipc.lyricsForTrack.mockRejectedValueOnce("boom");
    await draft().begin(7);
    expect(draft().phase).toBe("failed");
  });
});

describe("patch", () => {
  it("applies an edit and leaves the draft dirty", () => {
    dirty();
    expect(texts()).toEqual(["Harbour lights are coming on!"]);
  });

  it("is refused while a save runs", () => {
    useLyricsDraft.setState({ busy: true });
    dirty();
    expect(texts()).toEqual(["Harbour lights are coming on"]);
  });
});

describe("save", () => {
  it("hands the doc and the hashes it began from, then reads the file again", async () => {
    ipc.lyricsSave.mockResolvedValue({ undoHandle: "u1", reencoded: false });
    dirty();
    ipc.lyricsForTrack.mockResolvedValue(sidecarView([line("Harbour lights are coming on!")], "h2"));
    await draft().save();
    const [id, doc, expectHashes] = ipc.lyricsSave.mock.calls[0];
    expect([id, expectHashes]).toEqual([7, { sidecarHash: "h1", tagHash: null }]);
    expect(doc.lines[0]).toMatchObject({ text: "Harbour lights are coming on!", edited: true });
    expect(ipc.forgetLyrics).toHaveBeenCalledWith(7);
    expect(draft().outcome).toEqual({
      kind: "saved",
      undoHandle: "u1",
      reencoded: false,
      wrote: ["sidecar"],
      undoFailure: null,
    });
    expect(draft().view!.sidecar_hash).toBe("h2");
    expect(draft().busy).toBe(false);
  });

  it("hands the tag source's hash with the lyrics file's", async () => {
    ipc.lyricsForTrack.mockResolvedValue({ ...sidecarView([line("a")], "h1"), tag_hash: "t1" });
    ipc.lyricsSave.mockResolvedValue({ undoHandle: "u1", reencoded: false });
    await draft().begin(7);
    dirty();
    await draft().save();
    expect(ipc.lyricsSave.mock.calls[0][2]).toEqual({ sidecarHash: "h1", tagHash: "t1" });
  });

  it("keeps where the save landed", async () => {
    ipc.lyricsSave.mockResolvedValue({ undoHandle: "u1", reencoded: false, wrote: ["sidecar", "tags"] });
    dirty();
    await draft().save();
    expect(draft().outcome).toMatchObject({ kind: "saved", wrote: ["sidecar", "tags"] });
  });

  it("announces a conversion to UTF-8", async () => {
    ipc.lyricsSave.mockResolvedValue({ undoHandle: "u1", reencoded: true });
    dirty();
    await draft().save();
    expect(draft().outcome).toMatchObject({ kind: "saved", reencoded: true });
  });

  it("holds the row when the save moves the track out of the active chip", async () => {
    ipc.lyricsSave.mockResolvedValue({ undoHandle: "u1", reencoded: false });
    useLyricsWorkspace.setState({ filter: "none", selectedId: 7 });
    dirty();
    await draft().save();
    expect(useLyricsWorkspace.getState().heldId).toBe(7);
  });

  it("does not hold a row still under its chip", async () => {
    ipc.lyricsSave.mockResolvedValue({ undoHandle: "u1", reencoded: false });
    useLyricsWorkspace.setState({ filter: "plain", selectedId: 7 });
    dirty();
    await draft().save();
    expect(useLyricsWorkspace.getState().heldId).toBeNull();
  });

  it.each([
    ["offline", "offline"],
    ["denied", "denied"],
    ["missing", "missing"],
    ["changed", "changed"],
    ["unavailable: not a library track", "unavailable"],
    ["format", "format"],
    ["refused: payload change", "refused"],
    ["a file write is running", "fileWrite"],
  ])("keeps the draft when refused with %s", async (rejection, kind) => {
    ipc.lyricsSave.mockRejectedValue(rejection);
    dirty();
    await draft().save();
    expect(draft().outcome).toEqual({ kind: "refused", failure: { kind, code: null } });
    expect(texts()).toEqual(["Harbour lights are coming on!"]);
    expect(ipc.forgetLyrics).not.toHaveBeenCalled();
    expect(draft().busy).toBe(false);
  });

  it("retries the read back, then marks the draft as needing a reload rather than keep the old hash", async () => {
    ipc.lyricsSave.mockResolvedValue({ undoHandle: "u1", reencoded: false });
    dirty();
    ipc.lyricsForTrack.mockRejectedValue("gone");
    await draft().save();
    expect(ipc.lyricsForTrack.mock.calls.length).toBeGreaterThan(2);
    expect(draft().needsReload).toBe(true);
    ipc.lyricsSave.mockClear();
    await draft().save();
    expect(ipc.lyricsSave).not.toHaveBeenCalled();
    ipc.lyricsForTrack.mockResolvedValue(sidecarView([line("Harbour lights are coming on!")], "h2"));
    await draft().reload();
    expect(draft()).toMatchObject({ needsReload: false, outcome: { kind: "saved" } });
    expect(draft().view!.sidecar_hash).toBe("h2");
  });

  it("takes a read back that answers on a retry", async () => {
    ipc.lyricsSave.mockResolvedValue({ undoHandle: "u1", reencoded: false });
    dirty();
    ipc.lyricsForTrack.mockRejectedValueOnce("busy").mockResolvedValueOnce(sidecarView([line("x")], "h2"));
    await draft().save();
    expect(draft()).toMatchObject({ needsReload: false });
    expect(draft().view!.sidecar_hash).toBe("h2");
  });

  it("edits a lyrics file holding only tag lines, keeping them when it starts from the tags", async () => {
    const title: LyricsLine = { ...line("[ti:Harbour Lights]"), tag: { key: "ti", value: "Harbour Lights" } };
    const sidecar_doc: LyricsDoc = { ...newDoc(), lines: [title], kind: "none" };
    ipc.lyricsForTrack.mockResolvedValue({ ...TAGS_ONLY, sidecar_doc, sidecar_hash: "tags-only" });
    ipc.lyricsSave.mockResolvedValue({ undoHandle: "u1", reencoded: false });
    await draft().begin(8);
    draft().startFromTags();
    await draft().save();
    expect(ipc.lyricsSave).toHaveBeenCalledTimes(1);
    const [, doc, expectHashes] = ipc.lyricsSave.mock.calls[0];
    expect(expectHashes.sidecarHash).toBe("tags-only");
    expect(doc.lines[0]).toBe(title);
    expect(doc.lines.slice(1).map((l: LyricsLine) => l.text)).toEqual(["from the tags"]);
  });

  it("asks to allow lyrics files when the switch is off", async () => {
    ipc.lyricsSave.mockRejectedValue("off");
    dirty();
    await draft().save();
    expect(draft().outcome).toEqual({ kind: "optIn" });
  });
});

describe("baseOf", () => {
  it("edits the shown lyrics file, else the hidden one, else a new file", () => {
    const shown = sidecarView([line("a")], "h1");
    expect(baseOf(shown)).toBe(shown.doc);
    const hidden: LyricsDoc = { ...newDoc(), lines: [{ ...line("[ar:Someone]"), tag: { key: "ar", value: "Someone" } }] };
    expect(baseOf({ ...TAGS_ONLY, sidecar_doc: hidden })).toBe(hidden);
    expect(baseOf(TAGS_ONLY)).toEqual(newDoc());
  });
});

describe("convertibleOf", () => {
  it("converts a shown legacy lyrics file unchanged, never a hidden one", () => {
    const legacy = sidecarView([line("a")], "h1", "windows-1252");
    expect(convertibleOf(legacy)).toBe(true);
    expect(convertibleOf(sidecarView([line("a")], "h1"))).toBe(false);
    const hidden: LyricsDoc = { ...newDoc(), encoding: "windows-1252", kind: "none" };
    expect(convertibleOf({ ...TAGS_ONLY, sidecar_doc: hidden, sidecar_hash: "h" })).toBe(false);
  });
});

describe("seeding over a lyrics file with its own offset", () => {
  const title: LyricsLine = { ...line("[ti:Harbour Lights]"), tag: { key: "ti", value: "Harbour Lights" } };
  const sidecar_doc: LyricsDoc = { ...newDoc(), lines: [title], offset_ms: 120, kind: "none" };

  async function seedAndSave(tags: LyricsDoc): Promise<LyricsDoc> {
    ipc.lyricsForTrack.mockResolvedValue({ ...TAGS_ONLY, doc: tags, sidecar_doc, sidecar_hash: "tags-only" });
    ipc.lyricsSave.mockResolvedValue({ undoHandle: "u1", reencoded: false });
    await draft().begin(8);
    draft().startFromTags();
    await draft().save();
    return ipc.lyricsSave.mock.calls[0][1];
  }

  it("keeps the file's offset under untimed tags", async () => {
    const doc = await seedAndSave({ ...newDoc(), lines: [line("from the tags")], kind: "plain" });
    expect(doc.offset_ms).toBe(120);
    expect(doc.lines[0]).toBe(title);
  });

  it("takes the tags' offset under timed tags", async () => {
    const doc = await seedAndSave({ ...newDoc(), lines: [line("timed", [1000])], kind: "synced" });
    expect(doc.offset_ms).toBe(0);
    expect(doc.lines[0]).toBe(title);
  });
});

describe("the quit guard", () => {
  it("is cleared by a reset", () => {
    dirty();
    ipc.setUnsavedLyrics.mockClear();
    draft().reset();
    expect(ipc.setUnsavedLyrics).toHaveBeenCalledWith(false);
  });

  it("is cleared once a save lands, even when the file cannot be read back", async () => {
    dirty();
    ipc.setUnsavedLyrics.mockClear();
    ipc.lyricsSave.mockResolvedValue({ undoHandle: "u1", reencoded: false });
    ipc.lyricsForTrack.mockRejectedValue("busy");
    await draft().save();
    expect(draft().needsReload).toBe(true);
    expect(ipc.setUnsavedLyrics).toHaveBeenLastCalledWith(false);
  });

  it("is told when the draft gains unsaved edits, and when a save clears them", async () => {
    ipc.setUnsavedLyrics.mockClear();
    dirty();
    expect(ipc.setUnsavedLyrics).toHaveBeenLastCalledWith(true);
    dirty();
    expect(ipc.setUnsavedLyrics).toHaveBeenCalledTimes(1);
    ipc.lyricsSave.mockResolvedValue({ undoHandle: "u1", reencoded: false });
    ipc.lyricsForTrack.mockResolvedValue(sidecarView([line("Harbour lights are coming on!")], "h2"));
    await draft().save();
    expect(ipc.setUnsavedLyrics).toHaveBeenLastCalledWith(false);
  });

  it("is cleared by a discard and by another track", async () => {
    dirty();
    ipc.setUnsavedLyrics.mockClear();
    draft().discard();
    expect(ipc.setUnsavedLyrics).toHaveBeenLastCalledWith(false);
    dirty();
    ipc.setUnsavedLyrics.mockClear();
    await draft().begin(8);
    expect(ipc.setUnsavedLyrics).toHaveBeenCalledWith(false);
  });
});

describe("allow and save", () => {
  it("turns the switch on, waits for the setting to land, then saves", async () => {
    const order: string[] = [];
    const enable = vi.fn(() => order.push("enable"));
    ipc.setSetting.mockImplementation(async () => {
      order.push("setting");
    });
    ipc.lyricsSave.mockImplementation(async () => {
      order.push("save");
      return { undoHandle: "u1", reencoded: false };
    });
    dirty();
    await draft().allowAndSave(enable);
    expect(enable).toHaveBeenCalledWith(true);
    expect(ipc.setSetting).toHaveBeenCalledWith("lyricsFiles", "1");
    expect(order).toEqual(["enable", "setting", "save"]);
    expect(draft().outcome).toMatchObject({ kind: "saved" });
  });
});

describe("undo of a save", () => {
  beforeEach(async () => {
    ipc.lyricsSave.mockResolvedValue({ undoHandle: "u1", reencoded: false });
    dirty();
    await draft().save();
  });

  it("asks with the save's handle, then reads the file again", async () => {
    ipc.lyricsUndo.mockResolvedValue(undefined);
    ipc.lyricsForTrack.mockResolvedValue(sidecarView([line("Harbour lights are coming on")], "h3"));
    await draft().undoSave();
    expect(ipc.lyricsUndo).toHaveBeenCalledWith("u1");
    expect(draft().outcome).toEqual({ kind: "undone" });
    expect(draft().view!.sidecar_hash).toBe("h3");
    expect(texts()).toEqual(["Harbour lights are coming on"]);
  });

  it("is one step: the handle is gone after it", async () => {
    ipc.lyricsUndo.mockResolvedValue(undefined);
    await draft().undoSave();
    await draft().undoSave();
    expect(ipc.lyricsUndo).toHaveBeenCalledTimes(1);
  });

  it("drops the handle when the file changed since the save", async () => {
    ipc.lyricsUndo.mockRejectedValue("changed");
    await draft().undoSave();
    expect(draft().outcome).toEqual({ kind: "undoRefused", failure: { kind: "changed", code: null } });
  });

  it.each([
    ["a file write is running", "fileWrite"],
    ["locked", "locked"],
    ["offline", "offline"],
  ])("keeps the handle when refused with %s, which may pass", async (rejection, kind) => {
    ipc.lyricsUndo.mockRejectedValueOnce(rejection).mockResolvedValueOnce(undefined);
    await draft().undoSave();
    expect(draft().outcome).toMatchObject({ kind: "saved", undoHandle: "u1", undoFailure: { kind } });
    await draft().undoSave();
    expect(ipc.lyricsUndo).toHaveBeenLastCalledWith("u1");
    expect(draft().outcome).toEqual({ kind: "undone" });
  });
});

describe("discard", () => {
  it("puts the draft back to the file as read", () => {
    dirty();
    draft().discard();
    expect(texts()).toEqual(["Harbour lights are coming on"]);
  });
});

describe("the discard guard", () => {
  it("lets a clean draft go at once", () => {
    const proceed = vi.fn();
    draft().requestExit(proceed);
    expect(proceed).toHaveBeenCalledTimes(1);
    expect(draft().pendingExit).toBeNull();
  });

  it("holds a dirty draft's exit until Discard, which drops the edits first", () => {
    const proceed = vi.fn(() => expect(texts()).toEqual(["Harbour lights are coming on"]));
    dirty();
    draft().requestExit(proceed);
    expect(proceed).not.toHaveBeenCalled();
    draft().confirmExit();
    expect(proceed).toHaveBeenCalledTimes(1);
    expect(draft().pendingExit).toBeNull();
  });

  it("keeps editing on Keep editing", () => {
    const proceed = vi.fn();
    dirty();
    draft().requestExit(proceed);
    draft().cancelExit();
    expect(proceed).not.toHaveBeenCalled();
    expect(texts()).toEqual(["Harbour lights are coming on!"]);
  });

  it("guards a row click, Next and Previous", () => {
    useLyricsWorkspace.getState().select(7);
    dirty();
    selectGuarded(8);
    expect(useLyricsWorkspace.getState().selectedId).toBe(7);
    draft().confirmExit();
    expect(useLyricsWorkspace.getState().selectedId).toBe(8);
  });

  it("guards Escape, which only drops the edits", () => {
    dirty();
    draft().requestExit(() => {});
    expect(draft().pendingExit).not.toBeNull();
    draft().confirmExit();
    expect(texts()).toEqual(["Harbour lights are coming on"]);
  });

  it("guards leaving Lyrics, not moves elsewhere", () => {
    const apply = vi.fn();
    dirty();
    guardModeChange("lyrics", "lyrics", apply);
    expect(apply).toHaveBeenCalledTimes(1);
    guardModeChange("lyrics", "player", apply);
    expect(apply).toHaveBeenCalledTimes(1);
    draft().confirmExit();
    expect(apply).toHaveBeenCalledTimes(2);
  });

  it("guards a door to another track", () => {
    dirty();
    const before = lyricsTarget();
    openLyrics(9);
    expect(lyricsTarget()).toBe(before);
    draft().confirmExit();
    expect(lyricsTarget()?.trackId).toBe(9);
  });
});
