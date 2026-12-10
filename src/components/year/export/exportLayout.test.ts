// -- Test Imports --
import { describe, expect, it } from "vitest";

// -- Unit Imports --
import { monthColors } from "./exportColors";
import { exportContent } from "./exportContent";
import { composeExport, heroOf } from "./exportLayout";
import type { ExportItem } from "./exportChoices";
import type { ContentContext } from "./exportContent";
import type { Op, TextOp } from "./exportLayout";

// -- State Imports --
import { reviewPage } from "../../../state/year/reviewModel";
import { at, review } from "../../../state/year/reviewFixtures";

// -- i18n Imports --
import { createT } from "../../../i18n";

const full = review({ decades: [{ decade: 1990, plays: 600 }, { decade: 2000, plays: 300 }] });
const page = reviewPage(full, at(2027, 12, 10));
const ctx: ContentContext = {
  t: createT("en"),
  locale: "en",
  album: () => undefined,
  track: () => undefined,
  trackAlbumId: () => null,
  visualizerName: (kind) => kind,
  visualizerFamilyName: () => null,
  monthColors: monthColors(page.months, new Map()),
  labelColor: null,
};
const content = exportContent(full, page, ctx);

const texts = (ops: Op[]): TextOp[] => ops.filter((op): op is TextOp => op.op === "text");
const kinds = (ops: Op[], kind: Op["op"]) => ops.filter((op) => op.op === kind);

/** Every op's box lies inside the image. */
function allInside(ops: Op[], width: number, height: number): boolean {
  return ops.every((op) => {
    if (op.op === "chart") return op.box.x >= 0 && op.box.y >= 0 && op.box.x + op.box.w <= width && op.box.y + op.box.h <= height;
    if (op.op === "tile") return op.x >= 0 && op.y >= 0 && op.x + op.w <= width && op.y + op.h <= height;
    if (op.op === "cover" || op.op === "sleeve") return op.x >= 0 && op.y + op.size <= height;
    if (op.op === "logo") return op.y + op.h <= height;
    return op.y > 0 && op.y <= height;
  });
}

describe("exportContent", () => {
  it("titles the image in the first person and signs it", () => {
    expect(content.title).toBe("My 2027");
    expect(content.summary).toBe("1,102 plays, about 71 hours");
    expect(content.subLine).toBe("in Plisto \u00b7 1,102 plays");
    expect(content.foot).toBe("Counted on my own PC");
  });

  it("words a list item the way the page's liner notes do", () => {
    expect(content.entries.topAlbum).toMatchObject({ label: "Most played album", right: "315", albumId: 1 });
    expect(content.entries.longestNight?.figure).toBe("5:15");
    expect(content.entries.clock?.what).toBe("My hour was 21:00");
    expect(content.entries.library?.what).toBe("164 of 212 albums played");
    expect(content.entries.heartsStars?.sub).toBe("new hearts, 5 five-star ratings");
  });
});

describe("composeExport", () => {
  it("sizes the image by its shape", () => {
    expect(composeExport("grid", "square", [], content)).toMatchObject({ width: 1080, height: 1080 });
    expect(composeExport("liner", "tall", [], content)).toMatchObject({ width: 1080, height: 1350 });
  });

  it("draws Liner notes as the sleeve and one row an item, up to six", () => {
    const items: ExportItem[] = ["months", "topAlbum", "onRepeat", "longestNight", "firstAdded", "rediscovered"];
    for (const shape of ["tall", "square"] as const) {
      const { ops, width, height } = composeExport("liner", shape, items, content);
      expect(kinds(ops, "sleeve")).toHaveLength(1);
      expect(texts(ops).filter((op) => op.caps).map((op) => op.text)).toEqual(items.map((item) => content.entries[item]?.label));
      expect(allInside(ops, width, height)).toBe(true);
    }
  });

  it("makes the first chart picked the One chart hero, with up to three lines under it", () => {
    const items: ExportItem[] = ["clock", "decades", "topAlbum", "onRepeat"];
    expect(heroOf(items, content)).toBe("clock");
    const { ops, width, height } = composeExport("chart", "tall", items, content);
    expect(kinds(ops, "chart")).toMatchObject([{ item: "clock" }]);
    expect(texts(ops).filter((op) => op.caps)).toHaveLength(3);
    expect(allInside(ops, width, height)).toBe(true);
  });

  it("falls back to Plays per month as the hero when no chart is picked", () => {
    const items: ExportItem[] = ["topAlbum", "onRepeat", "longestNight", "firstAdded"];
    expect(heroOf(items, content)).toBe("months");
    const { ops } = composeExport("chart", "square", items, content);
    expect(kinds(ops, "chart")).toMatchObject([{ item: "months" }]);
    expect(texts(ops).filter((op) => op.caps).map((op) => op.text)).toEqual([
      "Most played album",
      "On repeat",
      "The longest night",
    ]);
  });

  it("has no hero when the year has no months to chart", () => {
    const thin = exportContent(full, page, ctx);
    delete thin.entries.months;
    expect(heroOf(["topAlbum"], thin)).toBeNull();
  });

  it("draws Grid as four tiles: charts, covers for albums, figures for the rest", () => {
    const items: ExportItem[] = ["months", "topAlbum", "heartsStars", "library"];
    const { ops, width, height } = composeExport("grid", "square", items, content);
    expect(kinds(ops, "tile")).toHaveLength(4);
    expect(kinds(ops, "chart")).toMatchObject([{ item: "months" }, { item: "library" }]);
    expect(kinds(ops, "cover")).toMatchObject([{ albumId: 1 }]);
    expect(texts(ops).some((op) => op.text === "40" && op.fit)).toBe(true);
    expect(allInside(ops, width, height)).toBe(true);
  });

  it("sets the grid's sub line just after its title", () => {
    const { ops } = composeExport("grid", "square", ["months"], content);
    const [title, sub] = texts(ops);
    expect(title.text).toBe("My 2027");
    expect(sub.follow).toBeGreaterThan(0);
    expect(sub.y).toBe(title.y);
  });
});
