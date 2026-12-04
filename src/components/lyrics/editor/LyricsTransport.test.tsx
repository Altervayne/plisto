// -- Test Imports --
import { afterEach, describe, expect, it, vi } from "vitest";
import { renderToStaticMarkup } from "react-dom/server";

// -- Unit Imports --
import { LyricsTransport } from "./LyricsTransport";
import { WordTransport } from "./WordTransport";
import { inLyricsTiming } from "../../../lib/keyScope";

// -- Type Imports --
import type { LyricsTransport as Transport } from "./useLyricsTransport";

const transport: Transport = {
  source: "preview",
  sounding: false,
  shownSecs: 42,
  durationSecs: 185,
  positionMs: () => 42_000,
  toggle: () => {},
  stopPreview: () => false,
  moveTo: () => {},
  seekTo: () => {},
  playRange: () => 0,
  cancelRange: () => {},
  halt: () => {},
  isSounding: () => false,
  seekMark: () => "0",
};

// The attributes of the element that opens with `role`, read from the markup.
function attrsOf(html: string, role: string): Map<string, string> {
  const tag = new RegExp(`<[a-z]+[^>]*role="${role}"[^>]*>`).exec(html)?.[0] ?? "";
  return new Map(Array.from(tag.matchAll(/([a-z-]+)="([^"]*)"/g), (m) => [m[1], m[2]] as [string, string]));
}

// Enough of an element for the key scope to read.
class Element {
  constructor(private readonly attrs: Map<string, string>) {}
  hasAttribute(name: string): boolean {
    return this.attrs.has(name);
  }
}

afterEach(() => {
  vi.unstubAllGlobals();
});

describe("the transport's seek bar", () => {
  it("is a slider with the play head and the length", () => {
    const html = renderToStaticMarkup(<LyricsTransport transport={transport} />);
    const slider = attrsOf(html, "slider");
    expect(slider.get("aria-valuenow")).toBe("42");
    expect(slider.get("aria-valuemax")).toBe("185");
    expect(slider.get("tabindex")).toBe("0");
  });

  it("keeps its keys out of the timing scope in both passes", () => {
    vi.stubGlobal("HTMLElement", Element);
    const lines = renderToStaticMarkup(<LyricsTransport transport={transport} />);
    const words = renderToStaticMarkup(
      <WordTransport transport={transport} loop={{ fromMs: 17_200, toMs: 23_500 }} onToggle={() => {}} onPointerSeek={() => {}} />,
    );
    for (const html of [lines, words]) {
      const slider = attrsOf(html, "slider");
      expect(slider.size).toBeGreaterThan(0);
      expect(inLyricsTiming(new Element(slider) as unknown as HTMLElement)).toBe(false);
    }
    expect(inLyricsTiming(new Element(new Map([["data-timing-scope", ""]])) as unknown as HTMLElement)).toBe(true);
  });

  it("shades the looped line's span in the Words pass", () => {
    const html = renderToStaticMarkup(
      <WordTransport transport={transport} loop={{ fromMs: 37_000, toMs: 55_500 }} onToggle={() => {}} onPointerSeek={() => {}} />,
    );
    expect(html).toMatch(/left:20%;width:10%/);
  });
});
