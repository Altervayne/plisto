// -- Test Imports --
import { beforeEach, describe, expect, it, vi } from "vitest";
import { renderToStaticMarkup } from "react-dom/server";

// -- Unit Imports --
import { AmbientText } from "./AmbientText";
import { streamNowFixture } from "../../../state/player/streamFixtures";

// -- Type Imports --
import type { StreamNow } from "../../../types";

const h = vi.hoisted(() => ({
  now: null as StreamNow | null,
  from: null as { kind: "album"; id: number; label: string } | null,
}));

vi.mock("../../../state/player/store", () => ({
  usePlayingFrom: () => h.from,
  useSeatedStream: () => h.now,
}));
vi.mock("../../../state/organize/store", () => ({ useAlbum: () => ({ year: 2021 }) }));
vi.mock("../useTrackDisplay", () => ({ useTrackDisplay: () => ({ title: "Paper Lanterns", artist: "Harbor Lights" }) }));

const render = (faded = false) => renderToStaticMarkup(<AmbientText trackId={-41} faded={faded} />);

beforeEach(() => {
  h.now = streamNowFixture();
  h.from = null;
});

describe("AmbientText for a track from an album", () => {
  beforeEach(() => {
    h.now = null;
    h.from = { kind: "album", id: 7, label: "Low Tide" };
  });

  it("shows the source, the title, the artist and the album with its year", () => {
    const html = render();
    expect(html).toContain("Paper Lanterns");
    expect(html).toContain("Harbor Lights");
    expect(html).toContain("Low Tide \u00b7 2021");
  });

  it("fades the source and album lines with the chrome, and keeps the title and artist", () => {
    expect(render()).not.toContain("data-faded");
    const faded = render(true);
    expect(faded.match(/data-faded/g)).toHaveLength(2);
    expect(faded).toMatch(/<h1[^>]*>Paper Lanterns<\/h1>/);
    expect(faded).not.toMatch(/<h1[^>]*data-faded/);
  });
});

describe("AmbientText with a stream seated", () => {
  it("shows the stream's lines and the plugin name", () => {
    const html = render();
    expect(html).toContain("Marlo Fenn - Slow Harbor");
    expect(html).toContain("Lowlight Jazz");
    expect(html).toContain("Streaming from Night Radio");
  });

  it("keeps the plugin name out of the fading lines, so it stays when the chrome fades", () => {
    expect(render(true)).not.toContain("data-faded");
    expect(render(true)).toContain("Night Radio");
  });

  it("renders no Live text", () => {
    for (const live of [true, false]) {
      h.now = streamNowFixture({ live });
      expect(render()).not.toMatch(/\blive\b/i);
    }
  });
});
