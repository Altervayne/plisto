// -- Test Imports --
import { describe, expect, it } from "vitest";

// -- Unit Imports --
import {
  KEEP,
  noteFileLength,
  parseEditorRecents,
  pushEditorRecent,
  resolveEditorRecents,
} from "./editorRecents";

// -- Type Imports --
import type { EditorRecentRef, FileRecentRef } from "./editorRecents";
import type { TrackRow } from "../../types";

const track = (id: number, path = `C:\\Music\\t${id}.flac`) => ({ id, source_path: path }) as TrackRow;
const file = (path: string, secs: number | null = null): FileRecentRef => ({
  kind: "file",
  path,
  name: "x",
  ext: "mp3",
  secs,
});
const ids = (list: EditorRecentRef[]) => list.map((r) => (r.kind === "track" ? r.id : r.path));

describe("parseEditorRecents", () => {
  it("reads a stored list and drops malformed refs", () => {
    const raw = JSON.stringify([
      { kind: "track", id: 3 },
      { kind: "track", id: "3" },
      { kind: "file", path: "D:\\a.mp3", name: "a", ext: "mp3", secs: 12 },
      { kind: "file", path: "", name: "a", ext: "mp3", secs: null },
      { kind: "file", path: "D:\\b.mp3", name: "b", ext: "mp3" },
      "junk",
    ]);
    expect(ids(parseEditorRecents(raw))).toEqual([3, "D:\\a.mp3"]);
  });

  it("keeps the first of two refs whose paths fold alike", () => {
    const raw = JSON.stringify([file("C:/A.wav"), file("c:\\a.wav")]);
    expect(ids(parseEditorRecents(raw))).toEqual(["C:/A.wav"]);
  });

  it("gives an empty list for a missing or malformed pref", () => {
    expect(parseEditorRecents(undefined)).toEqual([]);
    expect(parseEditorRecents("{not json")).toEqual([]);
    expect(parseEditorRecents('{"kind":"track"}')).toEqual([]);
  });

  it("caps a long stored list", () => {
    const raw = JSON.stringify(Array.from({ length: 20 }, (_, id) => ({ kind: "track", id })));
    expect(parseEditorRecents(raw)).toHaveLength(KEEP);
  });
});

describe("pushEditorRecent", () => {
  it("moves a re-opened entry to the front without a duplicate", () => {
    const refs: EditorRecentRef[] = [{ kind: "track", id: 1 }, { kind: "track", id: 2 }];
    expect(ids(pushEditorRecent(refs, { kind: "track", id: 2 }))).toEqual([2, 1]);
  });

  it("matches a file by folded path", () => {
    const refs: EditorRecentRef[] = [file("D:\\Rips\\A.mp3")];
    expect(ids(pushEditorRecent(refs, file("d:/rips/a.mp3")))).toEqual(["d:/rips/a.mp3"]);
  });

  it("caps at the keep limit, newest first", () => {
    let refs: EditorRecentRef[] = [];
    for (let id = 1; id <= KEEP + 3; id += 1) refs = pushEditorRecent(refs, { kind: "track", id });
    expect(refs).toHaveLength(KEEP);
    expect(ids(refs)[0]).toBe(KEEP + 3);
  });

  it("prunes refs the caller calls stale", () => {
    const refs: EditorRecentRef[] = [{ kind: "track", id: 1 }, { kind: "track", id: 2 }];
    const next = pushEditorRecent(refs, { kind: "track", id: 3 }, (r) => r.kind === "track" && r.id === 1);
    expect(ids(next)).toEqual([3, 2]);
  });
});

describe("resolveEditorRecents", () => {
  const byId = new Map([
    [1, track(1)],
    [2, track(2, "D:\\Rips\\Show.mp3")],
  ]);
  const byPath = new Map([["d:/rips/show.mp3", byId.get(2)!]]);

  it("keeps order and drops a track ref the store no longer has", () => {
    const out = resolveEditorRecents([{ kind: "track", id: 9 }, { kind: "track", id: 1 }], byId, byPath);
    expect(out.map((r) => r.kind === "track" && r.track.id)).toEqual([1]);
  });

  it("resolves a file ref whose path now matches a library track", () => {
    const out = resolveEditorRecents([file("D:\\RIPS\\show.mp3")], byId, byPath);
    expect(out).toEqual([{ kind: "track", track: byId.get(2) }]);
  });

  it("folds two file refs with the same folded path", () => {
    const out = resolveEditorRecents([file("C:/A.wav"), file("c:\\a.wav")], byId, byPath);
    expect(out).toHaveLength(1);
  });

  it("keeps an outside file ref and folds a track met twice", () => {
    const out = resolveEditorRecents(
      [file("E:\\x.mp3"), { kind: "track", id: 2 }, file("D:\\Rips\\Show.mp3")],
      byId,
      byPath,
    );
    expect(out.map((r) => r.kind)).toEqual(["file", "track"]);
  });
});

describe("noteFileLength", () => {
  it("fills the length of the matching file only", () => {
    const refs: EditorRecentRef[] = [file("D:\\a.mp3"), file("D:\\b.mp3")];
    const next = noteFileLength(refs, "d:/a.mp3", 99);
    expect(next.map((r) => r.kind === "file" && r.secs)).toEqual([99, null]);
  });

  it("returns the same list when nothing changes", () => {
    const refs: EditorRecentRef[] = [file("D:\\a.mp3", 5)];
    expect(noteFileLength(refs, "D:\\a.mp3", 5)).toBe(refs);
    expect(noteFileLength(refs, "D:\\zzz.mp3", 5)).toBe(refs);
  });
});
