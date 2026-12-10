// -- Test Imports --
import { describe, expect, it, vi } from "vitest";

vi.mock("../../lib/ipc", () => ({ playerSetScreen: vi.fn(async () => {}) }));

// -- Unit Imports --
import { claimOf, createScreenReporter, screenShown } from "./screenReport";

describe("screenShown", () => {
  it("prefers ambient mode over the Player and shows nothing while hidden", () => {
    const player = { kind: "ridge", karaoke: false };
    const ambient = { kind: "orrery", karaoke: true };
    expect(screenShown({ player }, true)).toEqual(player);
    expect(screenShown({ player, ambient }, true)).toEqual(ambient);
    expect(screenShown({ player, ambient }, false)).toEqual({ kind: null, karaoke: false });
    expect(screenShown({}, true)).toEqual({ kind: null, karaoke: false });
  });

  it("reads Off as no visualizer", () => {
    expect(claimOf("off", true)).toEqual({ kind: null, karaoke: true });
    expect(claimOf("ridge", false)).toEqual({ kind: "ridge", karaoke: false });
  });
});

describe("createScreenReporter", () => {
  it("sends only when the shown screen changes", () => {
    const sent: unknown[] = [];
    const report = createScreenReporter((shown) => sent.push(shown));

    report.claim("player", { kind: "ridge", karaoke: false });
    report.claim("player", { kind: "ridge", karaoke: false });
    expect(sent).toEqual([{ kind: "ridge", karaoke: false }]);

    report.claim("ambient", { kind: "ridge", karaoke: true });
    report.setVisible(false);
    report.setVisible(false);
    report.setVisible(true);
    report.claim("ambient", null);
    report.claim("player", null);
    expect(sent).toEqual([
      { kind: "ridge", karaoke: false },
      { kind: "ridge", karaoke: true },
      { kind: null, karaoke: false },
      { kind: "ridge", karaoke: true },
      { kind: "ridge", karaoke: false },
      { kind: null, karaoke: false },
    ]);
  });

  it("sends nothing for a claim of nothing at the start", () => {
    const send = vi.fn();
    const report = createScreenReporter(send);
    report.claim("player", { kind: null, karaoke: false });
    expect(send).not.toHaveBeenCalled();
  });
});
