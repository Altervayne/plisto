// -- Test Imports --
import { beforeEach, describe, expect, it, vi } from "vitest";
import { renderToStaticMarkup } from "react-dom/server";

import type { ShiftState } from "./useLyricsShift";

const h = vi.hoisted(() => ({ state: { phase: "hidden" } as ShiftState }));

vi.mock("./useLyricsShift", () => ({
  useLyricsShift: () => ({ state: h.state, shift: vi.fn(), undo: vi.fn() }),
}));
vi.mock("../../state/preferences/store", async (orig) => ({
  ...(await orig<typeof import("../../state/preferences/store")>()),
  useSetLyricsFiles: () => vi.fn(),
}));

// -- Unit Imports --
import { LyricsShiftOffer } from "./LyricsShiftOffer";

// -- i18n Imports --
import { en } from "../../i18n/en";

const render = (headSecs = 2.4) => renderToStaticMarkup(<LyricsShiftOffer trackId={7} headSecs={headSecs} />);

beforeEach(() => {
  h.state = { phase: "hidden" };
});

describe("LyricsShiftOffer", () => {
  it("shows nothing without a synced lyrics file to shift", () => {
    expect(render()).toBe("");
  });

  it("offers the shift by the trimmed head in seconds", () => {
    h.state = { phase: "offer" };
    const html = render();
    expect(html).toContain("Shift lyrics by -2.4 s");
    expect(html).toContain("The trim cut 2.4 s from the start.");
  });

  it("offers Undo shift once shifted", () => {
    h.state = { phase: "shifted", handle: "u1", reencoded: false, undoFailure: null };
    const html = render();
    expect(html).toContain(en.fileWrites.trim.shift.undo);
    expect(html).toContain("The lyrics now run 2.4 s earlier.");
    expect(html).not.toContain("Shift lyrics by");
  });

  it("says why an undo was refused and keeps Undo shift", () => {
    h.state = { phase: "shifted", handle: "u1", reencoded: false, undoFailure: "changed" };
    const html = render();
    expect(html).toContain("The shift was not undone: the lyrics file changed after it was read.");
    expect(html).toContain(en.fileWrites.trim.shift.undo);
  });

  it("says the lyrics file was written as UTF-8 when the shift converted it", () => {
    h.state = { phase: "shifted", handle: "u1", reencoded: true, undoFailure: null };
    expect(render()).toContain(en.fileWrites.trim.shift.reencoded);
    h.state = { phase: "shifted", handle: "u1", reencoded: false, undoFailure: null };
    expect(render()).not.toContain(en.fileWrites.trim.shift.reencoded);
  });

  it("shows the switch refusal with Allow and shift", () => {
    h.state = { phase: "failed", failure: "off" };
    const html = render();
    expect(html).toContain(en.fileWrites.trim.shift.off);
    expect(html).toContain(en.fileWrites.trim.shift.allow);
  });

  it("shows a refusal with its reason, and retries only a file that has not changed", () => {
    h.state = { phase: "failed", failure: "denied" };
    let html = render();
    expect(html).toContain("The lyrics were not shifted: Windows denied access to the lyrics file or its folder.");
    expect(html).toContain("Shift lyrics by -2.4 s");

    h.state = { phase: "failed", failure: "changed" };
    html = render();
    expect(html).toContain("the lyrics file changed after it was read");
    expect(html).not.toContain("Shift lyrics by");
    expect(html).toContain(en.fileWrites.trim.shift.reread);
  });
});
