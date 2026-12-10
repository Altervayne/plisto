// -- Test Imports --
import { afterEach, describe, expect, it, vi } from "vitest";

// -- Unit Imports --
import { wordsBox } from "./wordsBox";

type Box = [number, number, number, number];

/** A stand-in element with a box and an overflow, under `parent`; `marked` are the with-words controls inside it. */
function element(box: Box, overflow: string, parent: Element | null = null, marked: Element[] = []): Element {
  const [left, top, width, height] = box;
  return {
    parentElement: parent,
    overflow,
    getBoundingClientRect: () => ({ left, top, width, height, right: left + width, bottom: top + height }),
    querySelectorAll: () => marked,
  } as unknown as Element;
}

/** Stubs the DOM a measure walks: text nodes in order, each with its parent and its line boxes. */
function stubText(nodes: { parent: Element; lines: Box[] }[]): void {
  vi.stubGlobal("NodeFilter", { SHOW_TEXT: 4 });
  vi.stubGlobal("getComputedStyle", (el: Element & { overflow: string }) => ({
    overflowX: el.overflow,
    overflowY: el.overflow,
  }));
  let current: { parent: Element; lines: Box[] } | null = null;
  vi.stubGlobal("document", {
    createTreeWalker: () => {
      let i = 0;
      return { nextNode: () => (i < nodes.length ? { parentElement: nodes[i++].parent } : null) };
    },
    createRange: () => ({
      selectNodeContents: (node: { parentElement: Element }) => {
        current = nodes.find((n) => n.parent === node.parentElement) ?? null;
      },
      getClientRects: () =>
        (current?.lines ?? []).map(([left, top, width, height]) => ({
          left,
          top,
          right: left + width,
          bottom: top + height,
        })),
    }),
  });
}

afterEach(() => {
  vi.unstubAllGlobals();
});

describe("wordsBox", () => {
  it("leaves out the lines a clamped title hides", () => {
    const block = element([0, 0, 300, 93], "visible");
    // A title clamped to two lines whose words run to five: the box clips at 74 px.
    const title = element([0, 0, 300, 74], "hidden", block);
    const artist = element([0, 75, 300, 18], "visible", block);
    stubText([
      {
        parent: title,
        lines: [
          [0, 0, 239, 36],
          [0, 34, 281, 36],
          [0, 68, 288, 36],
          [0, 103, 296, 36],
          [0, 137, 117, 36],
        ],
      },
      { parent: artist, lines: [[0, 75, 36, 18]] },
    ]);
    expect(wordsBox(block as HTMLElement)).toEqual({ left: 0, top: 0, width: 288, height: 93 });
  });

  it("takes every line where nothing clips", () => {
    const block = element([0, 0, 400, 200], "visible");
    const title = element([0, 0, 400, 120], "visible", block);
    stubText([{ parent: title, lines: [[10, 0, 200, 36], [10, 36, 320, 36], [10, 72, 90, 36]] }]);
    expect(wordsBox(block as HTMLElement)).toEqual({ left: 10, top: 0, width: 320, height: 108 });
  });

  it("widens the box with a control that sits with the words", () => {
    const heart = element([210, 4, 28, 28], "visible");
    const block = element([0, 0, 400, 60], "visible", null, [heart]);
    const row = element([0, 0, 400, 36], "visible", block);
    (heart as unknown as { parentElement: Element }).parentElement = row;
    stubText([{ parent: row, lines: [[0, 0, 200, 36]] }]);
    expect(wordsBox(block as HTMLElement)).toEqual({ left: 0, top: 0, width: 238, height: 36 });
  });

  it("ignores a control with no size", () => {
    const heart = element([210, 4, 0, 0], "visible");
    const block = element([0, 0, 400, 60], "visible", null, [heart]);
    const row = element([0, 0, 400, 36], "visible", block);
    (heart as unknown as { parentElement: Element }).parentElement = row;
    stubText([{ parent: row, lines: [[0, 0, 200, 36]] }]);
    expect(wordsBox(block as HTMLElement)).toEqual({ left: 0, top: 0, width: 200, height: 36 });
  });

  it("ignores a control an overflow box clips away", () => {
    const heart = element([210, 4, 28, 28], "visible");
    const block = element([0, 0, 400, 60], "visible", null, [heart]);
    const row = element([0, 0, 200, 36], "hidden", block);
    (heart as unknown as { parentElement: Element }).parentElement = row;
    stubText([{ parent: row, lines: [[0, 0, 200, 36]] }]);
    expect(wordsBox(block as HTMLElement)).toEqual({ left: 0, top: 0, width: 200, height: 36 });
  });

  it("returns null when no words show", () => {
    const block = element([0, 0, 400, 200], "visible");
    stubText([]);
    expect(wordsBox(block as HTMLElement)).toBeNull();
  });
});
