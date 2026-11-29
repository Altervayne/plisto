// -- Test Imports --
import { beforeEach, describe, expect, it } from "vitest";

// -- Unit Imports --
import { useLyricsWorkspace } from "./workspace";

const state = () => useLyricsWorkspace.getState();

beforeEach(() => {
  useLyricsWorkspace.setState({ appliedSeq: 0 });
  state().reset();
});

describe("the chip", () => {
  it("toggles on and off, one at a time", () => {
    state().toggleFilter("plain");
    expect(state().filter).toBe("plain");
    state().toggleFilter("synced");
    expect(state().filter).toBe("synced");
    state().toggleFilter("synced");
    expect(state().filter).toBeNull();
  });
});

describe("the held saved row", () => {
  it("stays through reselecting itself", () => {
    state().select(5);
    state().holdSaved(5);
    state().select(5);
    expect(state().heldId).toBe(5);
  });

  it("is let go when another track is selected", () => {
    state().select(5);
    state().holdSaved(5);
    state().select(6);
    expect(state().heldId).toBeNull();
  });
});

describe("arriving", () => {
  it("lands a door's track with the search and chip cleared", () => {
    state().setQuery("orchard");
    state().toggleFilter("none");
    state().arrive({ trackId: 12, filter: null, seq: 1 });
    expect(state()).toMatchObject({ query: "", filter: null, selectedId: 12, heldId: null, landSeq: 1 });
  });

  it("lands a chip-only door on its chip with no track picked", () => {
    state().setQuery("orchard");
    state().arrive({ trackId: null, filter: "none", seq: 1 });
    expect(state()).toMatchObject({ query: "", filter: "none", selectedId: null, landSeq: 1 });
  });

  it("lands a repeated door request for the same track again", () => {
    state().arrive({ trackId: 12, filter: null, seq: 1 });
    state().select(30);
    state().arrive({ trackId: 12, filter: null, seq: 2 });
    expect(state().selectedId).toBe(12);
    expect(state().landSeq).toBe(2);
  });

  it("applying the same request twice keeps the selection", () => {
    state().arrive({ trackId: 12, filter: null, seq: 1 });
    state().arrive({ trackId: 12, filter: null, seq: 1 });
    expect(state()).toMatchObject({ selectedId: 12, landSeq: 1 });
  });

  it("starts empty after a reset, and the same request does not land again", () => {
    state().arrive({ trackId: 12, filter: null, seq: 1 });
    state().reset();
    state().arrive({ trackId: 12, filter: null, seq: 1 });
    expect(state()).toMatchObject({ selectedId: null, query: "", filter: null, landSeq: 0 });
  });
});
