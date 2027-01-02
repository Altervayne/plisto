// -- Test Imports --
import { expect, it, vi } from "vitest";

// -- Unit Imports --
import { logged } from "./coverFailure";

// -- IPC Imports --
import { logCoverFailure } from "../../lib/ipc";

vi.mock("../../lib/ipc", () => ({ logCoverFailure: vi.fn(async () => {}) }));

const target = { kind: "playlist" as const, id: 3 };

it("logs a failed change and passes the same error on", async () => {
  const error = new Error("no room");
  await expect(logged(target, "library", () => Promise.reject(error))).rejects.toBe(error);
  expect(logCoverFailure).toHaveBeenCalledWith("playlist", "library", "Error: no room");
});

it("a log that fails too changes nothing", async () => {
  vi.mocked(logCoverFailure).mockRejectedValueOnce(new Error("down"));
  await expect(logged(target, "file", () => Promise.reject("gone"))).rejects.toBe("gone");
});

it("a change that lands logs nothing", async () => {
  vi.mocked(logCoverFailure).mockClear();
  expect(await logged(target, "clear", async () => 5)).toBe(5);
  expect(logCoverFailure).not.toHaveBeenCalled();
});
