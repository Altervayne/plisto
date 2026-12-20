// -- Test Imports --
import { beforeEach, describe, expect, it, vi } from "vitest";

// -- Unit Imports --
import { loadAlbumNote, saveAlbumNote, useAlbumNotes } from "./albumNotes";

// -- IPC Imports --
import { getAlbumNote, setAlbumNote } from "../../lib/ipc";

vi.mock("../../lib/ipc", () => ({
  getAlbumNote: vi.fn(),
  setAlbumNote: vi.fn(),
}));

const note = (body: string) => ({ album_id: 1, body, updated_at: 10 });
const read = () => useAlbumNotes.getState().reads[1];

beforeEach(() => {
  useAlbumNotes.setState({ reads: {} });
  vi.mocked(getAlbumNote).mockReset();
  vi.mocked(setAlbumNote).mockReset();
});

describe("loadAlbumNote", () => {
  it("is pending until the read answers, then holds the note", async () => {
    vi.mocked(getAlbumNote).mockResolvedValue(note("ferry"));
    const pending = loadAlbumNote(1);
    expect(read()).toEqual({ state: "pending" });
    await pending;
    expect(read()).toEqual({ state: "ready", note: note("ferry") });
  });

  it("holds no note as ready, not as failed", async () => {
    vi.mocked(getAlbumNote).mockResolvedValue(null);
    await loadAlbumNote(1);
    expect(read()).toEqual({ state: "ready", note: null });
  });

  it("never reads a failed read as no note", async () => {
    vi.mocked(getAlbumNote).mockRejectedValue(new Error("db busy"));
    await loadAlbumNote(1);
    expect(read()).toEqual({ state: "failed" });
  });

  it("keeps a known note when a later read fails", async () => {
    vi.mocked(getAlbumNote).mockResolvedValueOnce(note("ferry")).mockRejectedValueOnce(new Error("db busy"));
    await loadAlbumNote(1);
    await loadAlbumNote(1);
    expect(read()).toEqual({ state: "ready", note: note("ferry") });
  });

  it("recovers from a failure on retry", async () => {
    vi.mocked(getAlbumNote).mockRejectedValueOnce(new Error("db busy")).mockResolvedValueOnce(note("ferry"));
    await loadAlbumNote(1);
    await loadAlbumNote(1);
    expect(read()).toEqual({ state: "ready", note: note("ferry") });
  });

  it("drops a read that lands after a save", async () => {
    let answer: (value: ReturnType<typeof note> | null) => void = () => {};
    vi.mocked(getAlbumNote).mockReturnValue(new Promise((resolve) => (answer = resolve)));
    vi.mocked(setAlbumNote).mockResolvedValue(note("new"));
    const stale = loadAlbumNote(1);
    await saveAlbumNote(1, "new");
    answer(note("old"));
    await stale;
    expect(read()).toEqual({ state: "ready", note: note("new") });
  });
});

describe("saveAlbumNote", () => {
  it("stores the note the backend returns", async () => {
    vi.mocked(setAlbumNote).mockResolvedValue(note("kept"));
    expect(await saveAlbumNote(1, "kept")).toBe(true);
    expect(setAlbumNote).toHaveBeenCalledWith(1, "kept");
    expect(read()).toEqual({ state: "ready", note: note("kept") });
  });

  it("clears the note on a blank save", async () => {
    vi.mocked(setAlbumNote).mockResolvedValue(null);
    expect(await saveAlbumNote(1, null)).toBe(true);
    expect(read()).toEqual({ state: "ready", note: null });
  });

  it("reports a failed save and leaves the stored note", async () => {
    useAlbumNotes.setState({ reads: { 1: { state: "ready", note: note("kept") } } });
    vi.mocked(setAlbumNote).mockRejectedValue(new Error("too long"));
    expect(await saveAlbumNote(1, "x")).toBe(false);
    expect(read()).toEqual({ state: "ready", note: note("kept") });
  });
});
