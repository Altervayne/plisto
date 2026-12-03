// -- Test Imports --
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

// -- State Imports --
import { pinsLoader, usePinsStore } from "./store";
import { announcePin, dismissPinToast } from "./pinToast";
import { addPicksToPin, addPlaylistToPin, removePinnedItems } from "./actions";

// -- IPC Imports --
import * as ipc from "../../lib/ipc";

// -- Type Imports --
import type { PinItemRow, PinRow } from "../../types";

vi.mock("../../lib/ipc", async (original) => {
  const real = await original<typeof import("../../lib/ipc")>();
  return {
    ...real,
    listPins: vi.fn(),
    removePinItems: vi.fn(),
    restorePinItems: vi.fn(),
    addPlaylistToPin: vi.fn(),
    addPinTracks: vi.fn(),
    addPinAlbums: vi.fn(),
    reorderPin: vi.fn(),
  };
});
vi.mock("../../lib/bootReadLog", () => ({ reportBootRead: vi.fn() }));

const listPins = vi.mocked(ipc.listPins);
const pin = (id: number) => ({ id, label: `Box ${id}`, mode: "player" }) as PinRow;
const item = (id: number, pin_id: number, position: number): PinItemRow => ({
  id,
  pin_id,
  track_id: id,
  album_id: null,
  position,
});

async function settle<T>(work: Promise<T>): Promise<T> {
  await vi.runAllTimersAsync();
  return work;
}

beforeEach(() => {
  vi.useFakeTimers();
  vi.stubGlobal("window", { setTimeout, clearTimeout, addEventListener: () => {}, removeEventListener: () => {} });
  pinsLoader.reset();
  usePinsStore.setState({ pins: [], items: [], ready: false, stalled: false });
  listPins.mockReset();
  vi.mocked(ipc.removePinItems).mockReset();
  vi.mocked(ipc.restorePinItems).mockReset().mockResolvedValue();
  vi.mocked(ipc.addPinTracks).mockReset();
  vi.mocked(ipc.addPinAlbums).mockReset();
});

afterEach(() => {
  dismissPinToast();
  vi.unstubAllGlobals();
  vi.useRealTimers();
});

describe("the pins read", () => {
  it("retries a rejected boot read and never reads it as no boxes", async () => {
    listPins.mockRejectedValueOnce(new Error("early")).mockResolvedValue([[pin(1)], [item(5, 1, 1)]]);
    await settle(usePinsStore.getState().load());
    const state = usePinsStore.getState();
    expect(state.ready).toBe(true);
    expect(state.pins.map((p) => p.id)).toEqual([1]);
    expect(listPins.mock.calls.length).toBeGreaterThanOrEqual(2);
  });

  it("keeps the loaded rows when a later reload fails", async () => {
    listPins.mockResolvedValueOnce([[pin(1)], []]);
    await settle(usePinsStore.getState().load());
    listPins.mockRejectedValue(new Error("down"));
    await settle(usePinsStore.getState().load());
    expect(usePinsStore.getState().pins.map((p) => p.id)).toEqual([1]);
    expect(usePinsStore.getState().ready).toBe(true);
  });

  it("refuses a write before the first read lands", async () => {
    await expect(usePinsStore.getState().rename(1, "x")).rejects.toThrow();
  });
});

describe("reorder", () => {
  it("renumbers the box's items at once, leaving other boxes alone", () => {
    usePinsStore.setState({ ready: true, items: [item(1, 1, 1), item(2, 1, 2), item(3, 2, 1)] });
    vi.mocked(ipc.reorderPin).mockResolvedValue();
    usePinsStore.getState().reorder(1, [2, 1]);
    const byId = new Map(usePinsStore.getState().items.map((r) => [r.id, r.position]));
    expect([byId.get(1), byId.get(2), byId.get(3)]).toEqual([2, 1, 1]);
    expect(ipc.reorderPin).toHaveBeenCalledWith(1, [2, 1]);
  });
});

describe("toast Undo", () => {
  beforeEach(() => {
    listPins.mockResolvedValue([[pin(1)], []]);
  });

  it("puts removed rows back through the restore command", async () => {
    await settle(usePinsStore.getState().load());
    const rows = [item(4, 1, 1)];
    vi.mocked(ipc.removePinItems).mockResolvedValue(rows);
    await removePinnedItems("Box 1", "Song", [4]);
    const { undoPin } = await import("./pinToast");
    undoPin();
    await vi.runAllTimersAsync();
    expect(ipc.restorePinItems).toHaveBeenCalledWith(rows);
  });

  it("takes a playlist add back by removing the new item ids", async () => {
    await settle(usePinsStore.getState().load());
    vi.mocked(ipc.addPlaylistToPin).mockResolvedValue({ added: [7, 8], skipped: 1 });
    vi.mocked(ipc.removePinItems).mockResolvedValue([]);
    await addPlaylistToPin(pin(1), 3, "Late night");
    const { undoPin } = await import("./pinToast");
    undoPin();
    await vi.runAllTimersAsync();
    expect(ipc.removePinItems).toHaveBeenCalledWith([7, 8]);
  });

  it("offers no Undo when everything was already in the box", async () => {
    await settle(usePinsStore.getState().load());
    vi.mocked(ipc.addPlaylistToPin).mockResolvedValue({ added: [], skipped: 2 });
    await addPlaylistToPin(pin(1), 3, "Late night");
    const { undoPin } = await import("./pinToast");
    undoPin();
    expect(ipc.removePinItems).not.toHaveBeenCalled();
  });

  it("writes nothing and offers no Undo for a pick the box already holds", async () => {
    await settle(usePinsStore.getState().load());
    usePinsStore.setState({ items: [item(10, 1, 1)] });
    await addPicksToPin(pin(1), [{ kind: "track", id: 10 }], "Song");
    expect(ipc.addPinTracks).not.toHaveBeenCalled();
    expect(ipc.addPinAlbums).not.toHaveBeenCalled();
    const { undoPin } = await import("./pinToast");
    undoPin();
    expect(ipc.removePinItems).not.toHaveBeenCalled();
  });

  it("adds only the missing picks of a mixed selection and takes them back on Undo", async () => {
    await settle(usePinsStore.getState().load());
    usePinsStore.setState({ items: [item(10, 1, 1)] });
    vi.mocked(ipc.addPinTracks).mockResolvedValue([21]);
    vi.mocked(ipc.addPinAlbums).mockResolvedValue([22]);
    vi.mocked(ipc.removePinItems).mockResolvedValue([]);
    await addPicksToPin(
      pin(1),
      [
        { kind: "track", id: 10 },
        { kind: "track", id: 11 },
        { kind: "album", id: 4 },
      ],
      "Song",
    );
    expect(ipc.addPinTracks).toHaveBeenCalledWith(1, [11]);
    expect(ipc.addPinAlbums).toHaveBeenCalledWith(1, [4]);
    const { undoPin } = await import("./pinToast");
    undoPin();
    await vi.runAllTimersAsync();
    expect(ipc.removePinItems).toHaveBeenCalledWith([21, 22]);
  });

  it("refuses to write before the boxes have loaded", async () => {
    await addPicksToPin(pin(1), [{ kind: "track", id: 11 }], "Song");
    expect(ipc.addPinTracks).not.toHaveBeenCalled();
  });

  it("a newer notice replaces the Undo of the older one", () => {
    const first = vi.fn();
    announcePin({ kind: "removed", title: "a", box: "b" }, first);
    announcePin({ kind: "already", title: "a", box: "b" });
    return import("./pinToast").then(({ undoPin }) => {
      undoPin();
      expect(first).not.toHaveBeenCalled();
    });
  });
});
