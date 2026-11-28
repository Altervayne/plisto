// -- Test Imports --
import { describe, expect, it } from "vitest";
import { renderToStaticMarkup } from "react-dom/server";

// -- Unit Imports --
import { TextBody } from "./TextBody";
import { draftOf, newDoc, splitRow } from "../../../lib/lyrics/draftModel";

// -- Type Imports --
import type { DraftModel } from "../../../lib/lyrics/draftModel";
import type { LyricsLine } from "../../../types";

function line(text: string, stamps: number[] = []): LyricsLine {
  return { raw: text, stamps, words: [], text, tag: null, edited: false, ending: null };
}

const render = (model: DraftModel, synced: boolean, seed: { lines: number; synced: boolean } | null = null) =>
  renderToStaticMarkup(
    <TextBody
      model={model}
      offsetMs={0}
      synced={synced}
      readOnly={false}
      focusSeq={0}
      seed={seed}
      onSeed={() => {}}
      onPatch={() => {}}
    />,
  );

const SYNCED = draftOf({ ...newDoc(), lines: [line("evry light", [23100]), line("", [34200]), line("home", [79200])] });

describe("a synced draft", () => {
  it("shows each line's stamp in a gutter hidden from assistive tech", () => {
    const html = render(SYNCED, true);
    expect(html).toContain('aria-hidden="true">[00:23.10]</span>');
    expect(html).not.toMatch(/<span[^>]*tabindex/i);
  });

  it("marks a line with no time yet, and an empty timed line as a gap", () => {
    const html = render(splitRow(SYNCED, 0, 4), true);
    expect(html).toContain("--:--.--");
    expect(html).toContain('placeholder="Instrumental gap"');
  });

  it("makes one line the tab stop, each named by its place", () => {
    const html = render(SYNCED, true);
    expect(html.match(/tabindex="0"/g)).toHaveLength(1);
    expect(html.match(/tabindex="-1"/g)).toHaveLength(2);
    expect(html).toContain('aria-label="Line 3"');
    expect(html).toMatch(/<textarea[^>]*>evry light<\/textarea>/);
    expect(html).toContain('rows="1"');
  });
});

describe("plain lyrics", () => {
  it("have no gutter", () => {
    const html = render(draftOf({ ...newDoc(), lines: [line("a"), line("b")] }), false);
    expect(html).not.toContain("aria-hidden");
  });
});

describe("an empty file", () => {
  it("invites typing, and offers the tags' lyrics as a start", () => {
    const html = render(draftOf(newDoc()), false, { lines: 16, synced: false });
    expect(html).toContain('placeholder="Type or paste the lyrics, one line per line."');
    expect(html).toContain("This file&#x27;s tags hold plain lyrics (16 lines).");
    expect(html).toContain("Start from the file&#x27;s lyrics");
  });
});
