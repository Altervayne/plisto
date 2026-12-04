// -- Test Imports --
import { beforeEach, describe, expect, it, vi } from "vitest";
import { renderToStaticMarkup } from "react-dom/server";

// -- Unit Imports --
import { SweepToggle } from "./SweepToggle";

const h = vi.hoisted(() => ({
  karaoke: { on: true, available: true, active: true },
  sweep: true,
}));

vi.mock("../../../state/player/useKaraoke", () => ({ useKaraoke: () => h.karaoke }));
vi.mock("../../../state/preferences/store", async (orig) => ({
  ...(await orig<typeof import("../../../state/preferences/store")>()),
  useAmbientKaraokeSweep: () => h.sweep,
  useSetAmbientKaraokeSweep: () => vi.fn(),
}));

const render = () => renderToStaticMarkup(<SweepToggle trackId={7} />);

beforeEach(() => {
  h.karaoke = { on: true, available: true, active: true };
  h.sweep = true;
});

describe("SweepToggle", () => {
  it("is pressed and live while karaoke is active and the sweep is on", () => {
    const html = render();
    expect(html).toContain('aria-pressed="true"');
    expect(html).not.toContain("aria-disabled");
  });

  it("is unpressed when the sweep is off", () => {
    h.sweep = false;
    expect(render()).toContain('aria-pressed="false"');
  });

  it("is dimmed, and not pressed, without active karaoke even with the sweep remembered on", () => {
    h.karaoke = { on: false, available: true, active: false };
    const html = render();
    expect(html).toContain('aria-disabled="true"');
    expect(html).toContain('aria-pressed="false"');
  });
});
