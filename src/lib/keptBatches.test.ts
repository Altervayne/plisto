// -- Test Imports --
import { describe, expect, it } from "vitest";

// -- Unit Imports --
import { batchExpiryDays, batchLine, batchName, batchState, groupKept, putBackNotice } from "./keptBatches";
import { summarizeKept } from "./keptBackups";

// -- i18n Imports --
import { createT } from "../i18n";

// -- Type Imports --
import type { KeptBackup } from "../types";

const backup = (over: Partial<KeptBackup> = {}): KeptBackup => ({
  undoId: 1,
  kind: "stamp",
  batchId: 7,
  batchLabel: "Tags written 4 Dec",
  undoHandle: "h",
  trackId: 10,
  rootId: 3,
  title: "Song",
  relPath: "a/b.flac",
  rootLabel: "Music",
  size: 100,
  keptAt: 1000,
  expiresAt: null,
  originalDurationMs: null,
  trimmedDurationMs: null,
  state: "kept",
  canUndo: true,
  ...over,
});

const t = createT("en");

describe("groupKept", () => {
  it("folds one batch's files into a group placed at its first file, and keeps trims single", () => {
    const list = [
      backup({ undoId: 1, kind: "trim", batchId: 0, batchLabel: null }),
      backup({ undoId: 2, batchId: 7 }),
      backup({ undoId: 3, batchId: 8 }),
      backup({ undoId: 4, batchId: 7 }),
    ];
    const groups = groupKept(list);
    expect(groups.map((g) => g.kind)).toEqual(["single", "batch", "batch"]);
    const first = groups[1];
    expect(first.kind === "batch" && first.batch.backups.map((b) => b.undoId)).toEqual([2, 4]);
  });

  it("sums the size of files on disk, takes the oldest time and the earliest expiry", () => {
    const [group] = groupKept([
      backup({ undoId: 1, size: 100, keptAt: 500, expiresAt: 9000 }),
      backup({ undoId: 2, size: 40, keptAt: 300, expiresAt: 8000 }),
      backup({ undoId: 3, size: 70, state: "missing", expiresAt: null }),
    ]);
    if (group.kind !== "batch") throw new Error("expected a batch");
    expect(group.batch.size).toBe(140);
    expect(group.batch.keptAt).toBe(300);
    expect(group.batch.expiresAt).toBe(8000);
  });

  it("leaves the expiry null when no file expires", () => {
    const [group] = groupKept([backup(), backup({ undoId: 2 })]);
    expect(group.kind === "batch" && group.batch.expiresAt).toBeNull();
  });
});

describe("batchState", () => {
  const stateOf = (...states: KeptBackup["state"][]) => {
    const [group] = groupKept(states.map((state, i) => backup({ undoId: i, state })));
    if (group.kind !== "batch") throw new Error("expected a batch");
    return batchState(group.batch);
  };
  it("is ready while any file is on disk", () => {
    expect(stateOf("missing", "kept", "offline")).toBe("ready");
  });
  it("is offline when only offline and missing files remain, missing when all are gone", () => {
    expect(stateOf("missing", "offline")).toBe("offline");
    expect(stateOf("missing", "missing")).toBe("missing");
  });
});

describe("batchExpiryDays", () => {
  const day = 86_400_000;
  it("rounds up, floors at today and is null without an expiry", () => {
    const [group] = groupKept([backup({ expiresAt: 2.5 * day })]);
    if (group.kind !== "batch") throw new Error("expected a batch");
    expect(batchExpiryDays(group.batch, 0)).toBe(3);
    expect(batchExpiryDays(group.batch, 5 * day)).toBe(0);
    expect(batchExpiryDays({ ...group.batch, expiresAt: null }, 0)).toBeNull();
  });
});

describe("batchLine and batchName", () => {
  it("reads label, file count and size", () => {
    const [group] = groupKept([backup({ size: 2048 }), backup({ undoId: 2, size: 2048 })]);
    if (group.kind !== "batch") throw new Error("expected a batch");
    expect(batchLine(t, group.batch, "en")).toBe("Tags written 4 Dec - 2 files - 4.0 KB");
  });

  it("falls back to the date the batch was written when it has no label", () => {
    const [group] = groupKept([backup({ batchLabel: null, keptAt: Date.UTC(new Date().getFullYear(), 11, 4, 12) })]);
    if (group.kind !== "batch") throw new Error("expected a batch");
    expect(batchName(t, group.batch, "en")).toBe("Tags written 4 Dec");
  });
});

describe("putBackNotice", () => {
  it("names files that could not be put back now apart from changed ones", () => {
    expect(putBackNotice(t, { restored: 2, changed: 0, missing: 0, failed: 1 })).toBe(
      "2 files put back. 1 file could not be put back now. Try again later.",
    );
  });

  it("says a file was left because the player holds it", () => {
    expect(putBackNotice(t, { restored: 0, changed: 0, missing: 0, inUse: 1, failed: 0 })).toBe(
      "No file put back. 1 file is in the player, or next in the queue. Stop playback, then put it back.",
    );
  });

  it("names the files put back alone when nothing else happened", () => {
    expect(putBackNotice(t, { restored: 312, changed: 0, missing: 0 })).toBe("312 files put back.");
    expect(putBackNotice(t, { restored: 1, changed: 0, missing: 0 })).toBe("1 file put back.");
  });

  it("adds the changed and the missing files after it", () => {
    expect(putBackNotice(t, { restored: 10, changed: 2, missing: 1 })).toBe(
      "10 files put back. 2 files changed since the write and were left as they are. 1 backup was missing.",
    );
  });

  it("says so when no file went back", () => {
    expect(putBackNotice(t, { restored: 0, changed: 3, missing: 0 })).toBe(
      "No file put back. 3 files changed since the write and were left as they are.",
    );
  });
});

describe("summarizeKept over a batch", () => {
  it("counts a batch as one backup and sums every file's size", () => {
    const list = [backup({ undoId: 1, size: 100 }), backup({ undoId: 2, size: 50 }), backup({ undoId: 3, kind: "trim", size: 10 })];
    expect(summarizeKept(list)).toEqual({ count: 2, bytes: 160, missing: 0, offline: 0 });
  });
});
