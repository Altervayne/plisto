// -- Test Imports --
import { beforeEach, describe, expect, it, vi } from "vitest";
import { renderToStaticMarkup } from "react-dom/server";
import { createElement } from "react";

// -- Unit Imports --
import { useKaraoke } from "./useKaraoke";

// -- Type Imports --
import type { LyricsShape } from "./useLyrics";

const h = vi.hoisted(() => ({ on: false, shape: "synced" as LyricsShape }));

vi.mock("../preferences/store", () => ({ useAmbientKaraoke: () => h.on }));
vi.mock("./useLyrics", () => ({ useLyrics: () => ({ shape: h.shape, view: null, doc: null }) }));

function read(): ReturnType<typeof useKaraoke> {
  let out!: ReturnType<typeof useKaraoke>;
  const Probe = () => {
    out = useKaraoke(7);
    return null;
  };
  renderToStaticMarkup(createElement(Probe));
  return out;
}

beforeEach(() => {
  h.on = false;
  h.shape = "synced";
});

describe("useKaraoke", () => {
  it("is active only with the switch on and synced lyrics", () => {
    expect(read()).toEqual({ on: false, available: true, active: false });
    h.on = true;
    expect(read().active).toBe(true);
    for (const shape of ["plain", "none", "loading"] as const) {
      h.shape = shape;
      expect(read()).toMatchObject({ on: true, available: false, active: false });
    }
  });
});
