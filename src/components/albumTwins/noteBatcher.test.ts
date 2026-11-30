// -- Test Imports --
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

// -- Unit Imports --
import { exportNoteKey, NOTE_DEBOUNCE_MS, NOTE_RETRY_MS, NoteBatcher } from "./noteBatcher";

// -- Type Imports --
import type { AlbumMergeExportLine, AlbumMergeExportNote, AlbumMergeRequest } from "../../types";

const line = (destination: string): AlbumMergeExportLine => ({
  destination,
  moved_exported: true,
  moved: 1,
  leftover_dirs: [],
  keeper_reexports: false,
  keeper_reason: null,
  shifted: [],
});

// Answers every request with one line named after its keeper.
const answer = (requests: AlbumMergeRequest[]): AlbumMergeExportNote[] =>
  requests.map((r) => ({ keeper_id: r.keeper_id, lines: [line(`k${r.keeper_id}`)] }));

const req = (keeper: number, ...twins: number[]): AlbumMergeRequest => ({ keeper_id: keeper, twin_ids: twins });

// A send whose calls settle only when the test says so.
function heldSend() {
  const calls: { requests: AlbumMergeRequest[]; resolve: () => void; reject: () => void }[] = [];
  const send = vi.fn(
    (requests: AlbumMergeRequest[]) =>
      new Promise<AlbumMergeExportNote[]>((resolve, reject) => {
        calls.push({ requests, resolve: () => resolve(answer(requests)), reject: () => reject(new Error("x")) });
      }),
  );
  return { send, calls };
}

beforeEach(() => {
  vi.useFakeTimers();
});

afterEach(() => {
  vi.useRealTimers();
});

describe("exportNoteKey", () => {
  it("stays the same whatever the twin order, and changes with the keeper or the albums", () => {
    const base = exportNoteKey(req(61, 188, 405));
    expect(exportNoteKey(req(61, 405, 188))).toBe(base);
    expect(exportNoteKey(req(188, 61, 405))).not.toBe(base);
    expect(exportNoteKey(req(61, 188))).not.toBe(base);
  });
});

describe("NoteBatcher", () => {
  it("gathers the groups that come into view into one call after the debounce", async () => {
    const { send, calls } = heldSend();
    const notes = new NoteBatcher(send);
    notes.want("a", req(1, 2));
    await vi.advanceTimersByTimeAsync(NOTE_DEBOUNCE_MS - 1);
    notes.want("b", req(3, 4));
    await vi.advanceTimersByTimeAsync(NOTE_DEBOUNCE_MS - 1);
    expect(send).not.toHaveBeenCalled();
    await vi.advanceTimersByTimeAsync(1);
    expect(send).toHaveBeenCalledOnce();
    expect(calls[0].requests).toEqual([req(1, 2), req(3, 4)]);
    calls[0].resolve();
    await vi.advanceTimersByTimeAsync(0);
    expect(notes.linesFor("a")[0].destination).toBe("k1");
    expect(notes.linesFor("b")[0].destination).toBe("k3");
  });

  it("asks again only when a group's key changes", async () => {
    const { send, calls } = heldSend();
    const notes = new NoteBatcher(send);
    notes.want("a", req(1, 2));
    await vi.advanceTimersByTimeAsync(NOTE_DEBOUNCE_MS);
    calls[0].resolve();
    await vi.advanceTimersByTimeAsync(0);
    notes.want("a", { keeper_id: 1, twin_ids: [2] });
    await vi.advanceTimersByTimeAsync(NOTE_DEBOUNCE_MS);
    expect(send).toHaveBeenCalledOnce();
    notes.want("a", req(2, 1));
    await vi.advanceTimersByTimeAsync(NOTE_DEBOUNCE_MS);
    expect(send).toHaveBeenCalledTimes(2);
  });

  it("holds the next batch while a call is in flight, then sends what queued", async () => {
    const { send, calls } = heldSend();
    const notes = new NoteBatcher(send);
    notes.want("a", req(1, 2));
    await vi.advanceTimersByTimeAsync(NOTE_DEBOUNCE_MS);
    notes.want("b", req(3, 4));
    notes.want("c", req(5, 6));
    await vi.advanceTimersByTimeAsync(NOTE_DEBOUNCE_MS * 4);
    expect(send).toHaveBeenCalledOnce();
    calls[0].resolve();
    await vi.advanceTimersByTimeAsync(NOTE_DEBOUNCE_MS);
    expect(send).toHaveBeenCalledTimes(2);
    expect(calls[1].requests).toEqual([req(3, 4), req(5, 6)]);
  });

  it("drops a result whose key went stale, and sends the new key next", async () => {
    const { send, calls } = heldSend();
    const notes = new NoteBatcher(send);
    notes.want("a", req(1, 2));
    await vi.advanceTimersByTimeAsync(NOTE_DEBOUNCE_MS);
    notes.want("a", req(2, 1));
    calls[0].resolve();
    await vi.advanceTimersByTimeAsync(0);
    expect(notes.linesFor("a")).toEqual([]);
    await vi.advanceTimersByTimeAsync(NOTE_DEBOUNCE_MS);
    expect(calls[1].requests).toEqual([req(2, 1)]);
    calls[1].resolve();
    await vi.advanceTimersByTimeAsync(0);
    expect(notes.linesFor("a")[0].destination).toBe("k2");
  });

  it("drops a result for a released group, and stays empty and quiet on a failed call", async () => {
    const { send, calls } = heldSend();
    const notes = new NoteBatcher(send);
    notes.want("a", req(1, 2));
    notes.want("b", req(3, 4));
    await vi.advanceTimersByTimeAsync(NOTE_DEBOUNCE_MS);
    notes.release("a");
    calls[0].reject();
    await vi.advanceTimersByTimeAsync(0);
    expect(notes.linesFor("a")).toEqual([]);
    expect(notes.linesFor("b")).toEqual([]);
    notes.want("c", req(5, 6));
    await vi.advanceTimersByTimeAsync(NOTE_DEBOUNCE_MS);
    expect(send).toHaveBeenCalledTimes(2);
    expect(calls[1].requests).toEqual([req(5, 6)]);
  });

  it("retries a failed read once after the backoff, then stays quietly empty", async () => {
    const { send, calls } = heldSend();
    const notes = new NoteBatcher(send);
    notes.want("a", req(1, 2));
    await vi.advanceTimersByTimeAsync(NOTE_DEBOUNCE_MS);
    calls[0].reject();
    await vi.advanceTimersByTimeAsync(NOTE_RETRY_MS - 1);
    expect(send).toHaveBeenCalledOnce();
    await vi.advanceTimersByTimeAsync(1 + NOTE_DEBOUNCE_MS);
    expect(send).toHaveBeenCalledTimes(2);
    expect(calls[1].requests).toEqual([req(1, 2)]);
    calls[1].reject();
    await vi.advanceTimersByTimeAsync(NOTE_RETRY_MS * 3);
    expect(send).toHaveBeenCalledTimes(2);
    expect(notes.linesFor("a")).toEqual([]);
  });

  it("lands a retry that succeeds", async () => {
    const { send, calls } = heldSend();
    const notes = new NoteBatcher(send);
    notes.want("a", req(1, 2));
    await vi.advanceTimersByTimeAsync(NOTE_DEBOUNCE_MS);
    calls[0].reject();
    await vi.advanceTimersByTimeAsync(NOTE_RETRY_MS + NOTE_DEBOUNCE_MS);
    calls[1].resolve();
    await vi.advanceTimersByTimeAsync(0);
    expect(notes.linesFor("a")[0].destination).toBe("k1");
  });

  it("does not retry a group whose key changed since the failure", async () => {
    const { send, calls } = heldSend();
    const notes = new NoteBatcher(send);
    notes.want("a", req(1, 2));
    await vi.advanceTimersByTimeAsync(NOTE_DEBOUNCE_MS);
    notes.release("a");
    calls[0].reject();
    await vi.advanceTimersByTimeAsync(NOTE_RETRY_MS + NOTE_DEBOUNCE_MS);
    expect(send).toHaveBeenCalledOnce();
  });

  it("sends nothing after dispose, and ignores a read in flight", async () => {
    const { send, calls } = heldSend();
    const notes = new NoteBatcher(send);
    const heard = vi.fn();
    notes.subscribe(heard);
    notes.want("a", req(1, 2));
    notes.dispose();
    await vi.advanceTimersByTimeAsync(NOTE_DEBOUNCE_MS);
    expect(send).not.toHaveBeenCalled();

    const live = new NoteBatcher(send);
    live.subscribe(heard);
    live.want("b", req(3, 4));
    await vi.advanceTimersByTimeAsync(NOTE_DEBOUNCE_MS);
    live.dispose();
    calls[0].resolve();
    await vi.advanceTimersByTimeAsync(0);
    expect(live.linesFor("b")).toEqual([]);
    expect(heard).not.toHaveBeenCalled();
  });

  it("drops a pending retry on dispose", async () => {
    const { send, calls } = heldSend();
    const notes = new NoteBatcher(send);
    notes.want("a", req(1, 2));
    await vi.advanceTimersByTimeAsync(NOTE_DEBOUNCE_MS);
    calls[0].reject();
    await vi.advanceTimersByTimeAsync(0);
    notes.dispose();
    await vi.advanceTimersByTimeAsync(NOTE_RETRY_MS + NOTE_DEBOUNCE_MS);
    expect(send).toHaveBeenCalledOnce();
  });

  it("tells subscribers when notes land", async () => {
    const notes = new NoteBatcher(async (requests) => answer(requests));
    const heard = vi.fn();
    notes.subscribe(heard);
    notes.want("a", req(1, 2));
    await vi.advanceTimersByTimeAsync(NOTE_DEBOUNCE_MS);
    expect(heard).toHaveBeenCalled();
  });
});
