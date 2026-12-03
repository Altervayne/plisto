// -- Test Imports --
import { describe, expect, it, vi } from "vitest";

// -- Unit Imports --
import { selectionFoldActions } from "./selectionFoldActions";

// -- i18n Imports --
import { createT } from "../../i18n";

// -- Type Imports --
import type { SelectionFoldHandlers, SelectionFoldState } from "./selectionFoldActions";

const t = createT("en");
const open = { blocked: false, tip: undefined };

const handlers = (): SelectionFoldHandlers => ({
  playNext: vi.fn(),
  addToQueue: vi.fn(),
  create: vi.fn(),
  makeSingles: vi.fn(),
  openAlbumPicker: vi.fn(),
  openPlaylistPicker: vi.fn(),
  openPinPicker: vi.fn(),
  openExtract: vi.fn(),
  openBulkEdit: vi.fn(),
  openCleanTitles: vi.fn(),
  openWriteTags: vi.fn(),
});

const state = (over: Partial<SelectionFoldState> = {}): SelectionFoldState => ({
  count: 3,
  playerEnabled: true,
  stampFiles: true,
  busy: false,
  albumsGate: open,
  playlistsGate: open,
  pinGate: open,
  ...over,
});

describe("selectionFoldActions", () => {
  it("lists every action in display order with its keep rank and group", () => {
    const actions = selectionFoldActions(t, state(), handlers());
    expect(actions.map((a) => [a.id, a.keep, a.group])).toEqual([
      ["next", 2, 1],
      ["queue", 5, 1],
      ["create", 1, 2],
      ["single", 8, 2],
      ["album", 7, 2],
      ["playlist", 9, 3],
      ["pin", 13, 3],
      ["extract", 10, 4],
      ["tags", 6, 4],
      ["clean", 11, 4],
      ["stamp", 12, 5],
    ]);
  });

  it("drops the player actions while the player is off and Write tags without stamping", () => {
    const ids = selectionFoldActions(t, state({ playerEnabled: false, stampFiles: false }), handlers()).map((a) => a.id);
    expect(ids).not.toContain("next");
    expect(ids).not.toContain("queue");
    expect(ids).not.toContain("stamp");
  });

  it("disables create and single while busy, leaving add to album open", () => {
    const actions = selectionFoldActions(t, state({ busy: true }), handlers());
    const disabled = (id: string) => actions.find((a) => a.id === id)?.disabled;
    expect([disabled("create"), disabled("single"), disabled("album")]).toEqual([true, true, false]);
  });

  it("carries Add to pinned box, disabled with its reason until the boxes load", () => {
    const blocked = { blocked: true, tip: "Available once pinned boxes have loaded" };
    const pin = selectionFoldActions(t, state({ pinGate: blocked }), handlers()).find((a) => a.id === "pin");
    expect(pin?.label).toBe("Add to pinned box...");
    expect(pin?.disabled).toBe(true);
    const ready = selectionFoldActions(t, state(), handlers()).find((a) => a.id === "pin");
    expect(ready?.disabled).toBe(false);
  });

  it("routes each action to its handler", () => {
    const on = handlers();
    for (const action of selectionFoldActions(t, state(), on)) void action.onSelect();
    for (const fn of Object.values(on)) expect(fn).toHaveBeenCalledTimes(1);
  });
});
