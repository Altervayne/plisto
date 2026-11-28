// -- Test Imports --
import { beforeEach, describe, expect, it, vi } from "vitest";

const ipc = vi.hoisted(() => ({
  lyricsShift: vi.fn(),
  lyricsUndo: vi.fn(),
  setSetting: vi.fn(),
}));
vi.mock("./ipc", () => ipc);

// -- Unit Imports --
import { headMs, shiftableHash, shiftFailureOf, shiftLyrics, undoShift } from "./lyricsShift";

// -- Type Imports --
import type { LyricsKind, LyricsSourceKind, LyricsView } from "../types";

function view(over: {
  source?: LyricsSourceKind;
  kind?: LyricsKind;
  editable?: boolean;
  hash?: string | null;
}): LyricsView {
  return {
    doc: { kind: over.kind ?? "synced" } as LyricsView["doc"],
    source: { kind: over.source ?? "sidecar", name: "a.lrc", lyrics: over.kind ?? "synced", lang: null },
    others: [],
    shared_stem: false,
    editable: over.editable ?? true,
    sidecar_hash: over.hash === undefined ? "h1" : over.hash,
  };
}

beforeEach(() => {
  vi.clearAllMocks();
  ipc.setSetting.mockResolvedValue(undefined);
});

describe("headMs", () => {
  it("rounds the trimmed head to whole milliseconds and never goes below zero", () => {
    expect(headMs(2.4004)).toBe(2400);
    expect(headMs(0)).toBe(0);
    expect(headMs(-1)).toBe(0);
  });
});

describe("shiftableHash", () => {
  it("offers the hash of a synced or word-timed lyrics file", () => {
    expect(shiftableHash(view({}))).toBe("h1");
    expect(shiftableHash(view({ kind: "words" }))).toBe("h1");
  });

  it("offers nothing for plain lyrics, the tags, a read-only track or no lyrics file", () => {
    expect(shiftableHash(view({ kind: "plain" }))).toBeNull();
    expect(shiftableHash(view({ kind: "none" }))).toBeNull();
    expect(shiftableHash(view({ source: "tags" }))).toBeNull();
    expect(shiftableHash(view({ editable: false }))).toBeNull();
    expect(shiftableHash(view({ hash: null }))).toBeNull();
    expect(shiftableHash(null)).toBeNull();
  });
});

describe("shiftFailureOf", () => {
  it("reads the switch, each refusal and a busy lock", () => {
    expect(shiftFailureOf("off")).toBe("off");
    expect(shiftFailureOf("changed")).toBe("changed");
    expect(shiftFailureOf("denied")).toBe("denied");
    expect(shiftFailureOf("offline")).toBe("offline");
    expect(shiftFailureOf("missing")).toBe("missing");
    expect(shiftFailureOf("unavailable: the lyrics are not synced")).toBe("unavailable");
    expect(shiftFailureOf("a file write is running")).toBe("fileWrite");
  });
});

describe("shiftLyrics", () => {
  it("shifts back by the head on the hash it was offered on and returns the undo handle", async () => {
    ipc.lyricsShift.mockResolvedValue({ undoHandle: "u1", reencoded: false });
    expect(await shiftLyrics(7, 2400, "h1")).toEqual({ ok: true, handle: "u1", reencoded: false });
    expect(ipc.lyricsShift).toHaveBeenCalledWith(7, -2400, "h1");
    expect(ipc.setSetting).not.toHaveBeenCalled();
  });

  it("sends a 2 s head as -2000 ms, which the back end shows as a line at 10 s landing at 8 s", async () => {
    ipc.lyricsShift.mockResolvedValue({ undoHandle: "u3", reencoded: true });
    expect(await shiftLyrics(7, headMs(2.0), "h1")).toEqual({ ok: true, handle: "u3", reencoded: true });
    expect(ipc.lyricsShift).toHaveBeenCalledWith(7, -2000, "h1");
  });

  it("reports the refusal of the write", async () => {
    ipc.lyricsShift.mockRejectedValue("changed");
    expect(await shiftLyrics(7, 2400, "h1")).toEqual({ ok: false, failure: "changed" });
  });

  it("turns the switch on and stores it before the shift when allowed", async () => {
    const order: string[] = [];
    const enable = vi.fn(() => order.push("enable"));
    ipc.setSetting.mockImplementation(async () => void order.push("setting"));
    ipc.lyricsShift.mockImplementation(async () => {
      order.push("shift");
      return { undoHandle: "u2", reencoded: false };
    });
    expect(await shiftLyrics(7, 1000, "h1", enable)).toEqual({ ok: true, handle: "u2", reencoded: false });
    expect(enable).toHaveBeenCalledWith(true);
    expect(ipc.setSetting).toHaveBeenCalledWith("lyricsFiles", "1");
    expect(order).toEqual(["enable", "setting", "shift"]);
  });
});

describe("undoShift", () => {
  it("is null once the file is put back and says why when it is refused", async () => {
    ipc.lyricsUndo.mockResolvedValueOnce(undefined);
    expect(await undoShift("u1")).toBeNull();
    expect(ipc.lyricsUndo).toHaveBeenCalledWith("u1");
    ipc.lyricsUndo.mockRejectedValueOnce("changed");
    expect(await undoShift("u1")).toBe("changed");
  });
});
