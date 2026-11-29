// -- Test Imports --
import { afterEach, describe, expect, it, vi } from "vitest";

// -- Unit Imports --
import { classifyOpenFailure, needsProbe, settleWithin } from "./openFailure";

// Windows-style roots built with a real backslash, so the path fold is exercised.
const bs = String.fromCharCode(92);
const roots = [
  { id: 1, path: `E:${bs}Music` },
  { id: 2, path: `D:${bs}Rips` },
];

const base = {
  track: { missing_at: null },
  path: `E:${bs}Music${bs}Album${bs}a.flac`,
  roots,
  offlineRootIds: [] as number[],
  filePresent: null as boolean | null,
};

describe("classifyOpenFailure", () => {
  it("reads an offline root first, with the folder", () => {
    const out = classifyOpenFailure({ ...base, offlineRootIds: [1], track: { missing_at: 5 }, filePresent: false });
    expect(out).toEqual({ kind: "offline", folder: `E:${bs}Music` });
  });

  it("folds case and separators when matching the root", () => {
    const out = classifyOpenFailure({ ...base, path: "e:/music/Album/a.flac", offlineRootIds: [1] });
    expect(out.kind).toBe("offline");
  });

  it("is gone when the scan marked the track missing", () => {
    expect(classifyOpenFailure({ ...base, track: { missing_at: 5 } }).kind).toBe("gone");
  });

  it("is gone when the file is absent, its folder still there or not", () => {
    expect(classifyOpenFailure({ ...base, filePresent: false }).kind).toBe("gone");
  });

  it("is unreadable when the file is there or was not probed", () => {
    expect(classifyOpenFailure({ ...base, filePresent: true }).kind).toBe("unreadable");
    expect(classifyOpenFailure(base).kind).toBe("unreadable");
  });

  it("never reads a file outside the library as offline", () => {
    const out = classifyOpenFailure({ ...base, track: null, offlineRootIds: [1], filePresent: true });
    expect(out.kind).toBe("unreadable");
  });

  it("asks for a probe only when the library does not already say why", () => {
    expect(needsProbe(base)).toBe(true);
    expect(needsProbe({ ...base, track: { missing_at: 5 } })).toBe(false);
    expect(needsProbe({ ...base, offlineRootIds: [1] })).toBe(false);
  });
});

describe("settleWithin", () => {
  afterEach(() => vi.useRealTimers());

  it("passes the answer through when it arrives in time", async () => {
    await expect(settleWithin(Promise.resolve(false), 3000, true)).resolves.toBe(false);
  });

  it("falls back when the promise errors", async () => {
    await expect(settleWithin(Promise.reject(new Error("x")), 3000, true)).resolves.toBe(true);
  });

  it("falls back when the promise never settles", async () => {
    vi.useFakeTimers();
    const out = settleWithin(new Promise<boolean>(() => {}), 3000, true);
    await vi.advanceTimersByTimeAsync(3000);
    await expect(out).resolves.toBe(true);
  });
});
