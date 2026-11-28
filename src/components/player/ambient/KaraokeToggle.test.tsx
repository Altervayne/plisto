// -- Test Imports --
import { beforeEach, describe, expect, it, vi } from "vitest";
import { renderToStaticMarkup } from "react-dom/server";

// -- Unit Imports --
import { KaraokeToggle } from "./KaraokeToggle";

const h = vi.hoisted(() => ({
  state: { on: false, available: true, active: false },
}));

vi.mock("../../../state/player/useKaraoke", () => ({ useKaraoke: () => h.state }));
vi.mock("../../../state/preferences/store", async (orig) => ({
  ...(await orig<typeof import("../../../state/preferences/store")>()),
  useSetAmbientKaraoke: () => vi.fn(),
}));

const render = () => renderToStaticMarkup(<KaraokeToggle trackId={7} />);

beforeEach(() => {
  h.state = { on: false, available: true, active: false };
});

describe("KaraokeToggle", () => {
  it("is a live, unpressed switch with synced lyrics and karaoke off", () => {
    const html = render();
    expect(html).toContain('aria-pressed="false"');
    expect(html).not.toContain("aria-disabled");
  });

  it("is pressed when karaoke is on and the lyrics are synced", () => {
    h.state = { on: true, available: true, active: true };
    expect(render()).toContain('aria-pressed="true"');
  });

  it("is dimmed, and not pressed, without synced lyrics even when remembered on", () => {
    h.state = { on: true, available: false, active: false };
    const html = render();
    expect(html).toContain('aria-disabled="true"');
    expect(html).toContain('aria-pressed="false"');
  });
});
