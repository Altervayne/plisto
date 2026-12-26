// -- Test Imports --
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

// -- Unit Imports --
import { clearSavedResume, startResumeWriter } from "./useResumeWriter";
import { usePlayerStore } from "./store";
import { streamStatusFixture } from "./streamFixtures";

// -- IPC Imports --
import * as ipc from "../../lib/ipc";

vi.mock("../../lib/ipc", () => ({ setSetting: vi.fn(async () => {}) }));

const mocked = vi.mocked(ipc);
let stop: () => void;

/** The statuses the engine emits with a stream seated over a parked track. */
const withStream = (over: Parameters<typeof streamStatusFixture>[0], position = 0) => ({
  ...usePlayerStore.getState().status,
  track_id: -41,
  position_secs: position,
  stream: streamStatusFixture(over),
});

const written = (): Record<string, unknown>[] =>
  mocked.setSetting.mock.calls.map(([, json]) => JSON.parse(json as string));

beforeEach(() => {
  vi.useFakeTimers();
  vi.clearAllMocks();
  usePlayerStore.setState({
    status: { ...usePlayerStore.getState().status, track_id: null, playing: false, stream: null },
    queue: [3, 5, 8],
  });
  stop = startResumeWriter();
});

afterEach(() => {
  stop();
  vi.useRealTimers();
});

describe("resume writer with a stream seated", () => {
  it("writes at once when the stream takes the seat over a parked track", () => {
    usePlayerStore.setState({ status: withStream({ parked: { track_id: 5, secs: 12 } }) });
    expect(written()).toEqual([
      expect.objectContaining({ ids: [3, 5, 8], current_id: 5, secs: 12 }),
    ]);
  });

  it("writes at once when the parked track changes", () => {
    usePlayerStore.setState({ status: withStream({ parked: { track_id: 5, secs: 12 } }) });
    usePlayerStore.setState({ status: withStream({ parked: { track_id: 8, secs: 0 } }) });
    expect(written().map((b) => b.current_id)).toEqual([5, 8]);
  });

  it("writes nothing new on a stream position tick, even after the timer", () => {
    usePlayerStore.setState({ status: withStream({ parked: { track_id: 5, secs: 12 } }) });
    usePlayerStore.setState({ status: withStream({ parked: { track_id: 5, secs: 12 } }, 30) });
    usePlayerStore.setState({ status: withStream({ parked: { track_id: 5, secs: 12 } }, 31) });
    vi.advanceTimersByTime(5000);
    expect(mocked.setSetting).toHaveBeenCalledTimes(1);
  });

  it("writes the cleared blob at once on Clear queue", () => {
    usePlayerStore.setState({ status: withStream({ parked: { track_id: 5, secs: 12 } }) });
    usePlayerStore.setState({ status: withStream({ parked: null, parked_cleared: true }) });
    expect(written()[1]).toEqual(expect.objectContaining({ ids: [], current_id: 0 }));
  });

  it("writes nothing while nothing is parked and nothing is cleared", () => {
    usePlayerStore.setState({ status: withStream({ parked: null, parked_cleared: false }) });
    vi.advanceTimersByTime(5000);
    expect(mocked.setSetting).not.toHaveBeenCalled();
  });

  it("never writes the stream's ad-hoc id as the current track", () => {
    usePlayerStore.setState({ queue: [3, 5, 8, -41], status: withStream({ parked: { track_id: 5, secs: 1 } }) });
    vi.advanceTimersByTime(5000);
    for (const blob of written()) {
      expect(blob.current_id).toBe(5);
      expect(blob.ids).not.toContain(-41);
    }
  });
});

describe("clearSavedResume", () => {
  const playing = (id: number, position = 0) => ({
    ...usePlayerStore.getState().status,
    track_id: id,
    playing: true,
    position_secs: position,
  });

  it("writes an empty blob at once", () => {
    usePlayerStore.setState({ status: playing(5, 12) });
    clearSavedResume();
    expect(written()[written().length - 1]).toEqual(expect.objectContaining({ ids: [], current_id: 0 }));
  });

  it("drops the pending delayed write and holds off writes until the stop lands", () => {
    usePlayerStore.setState({ status: playing(5, 12) });
    usePlayerStore.setState({ status: playing(5, 13) });
    clearSavedResume();
    const calls = mocked.setSetting.mock.calls.length;
    usePlayerStore.setState({ status: playing(5, 14) });
    vi.advanceTimersByTime(5000);
    expect(mocked.setSetting).toHaveBeenCalledTimes(calls);
    expect(written()[written().length - 1]).toEqual(expect.objectContaining({ ids: [] }));
  });

  it("writes again once a new track plays", () => {
    usePlayerStore.setState({ status: playing(5, 12) });
    clearSavedResume();
    usePlayerStore.setState({ status: { ...playing(5), track_id: null, playing: false } });
    usePlayerStore.setState({ status: playing(8, 0) });
    expect(written()[written().length - 1]).toEqual(expect.objectContaining({ current_id: 8 }));
  });
});

describe("resume writer on an emptied queue", () => {
  const playing = { track_id: 5, playing: true, stream: null };

  it("empties the blob when a stop empties the queue, and keeps it empty", () => {
    usePlayerStore.setState({ status: { ...usePlayerStore.getState().status, ...playing } });
    usePlayerStore.setState({ queue: [] });
    usePlayerStore.setState({ status: { ...usePlayerStore.getState().status, track_id: null, playing: false } });
    vi.advanceTimersByTime(5000);
    expect(written()[written().length - 1]).toEqual(expect.objectContaining({ ids: [], current_id: 0 }));
  });

  it("keeps the blob when the queue plays out", () => {
    usePlayerStore.setState({ status: { ...usePlayerStore.getState().status, ...playing } });
    usePlayerStore.setState({ status: { ...usePlayerStore.getState().status, track_id: null, playing: false } });
    vi.advanceTimersByTime(5000);
    for (const blob of written()) expect(blob.ids).toEqual([3, 5, 8]);
  });
});
