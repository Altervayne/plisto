// -- Test Imports --
import { describe, expect, it, vi } from "vitest";
import { renderToStaticMarkup } from "react-dom/server";

// -- Unit Imports --
import { StagedBox } from "./PreviewStage";
import { PickerList } from "./PickerList";
import { PickerPreview } from "./PickerPreview";
import { pickerGroups, pickerRow } from "./pickerModel";
import { previewScale } from "./previewScale";
import { BOX_LABEL } from "../boxLabels";
import { en } from "../../../i18n/en";

// -- Type Imports --
import type { BoxType } from "../boxCatalog";
import type { HomeBoxProps } from "../boxRegistry";

// Every box renders as a stand-in that names its type and seed, so the stage is read without the stores.
vi.mock("../boxRegistry", () => ({
  BOX_COMPONENTS: new Proxy(
    {},
    {
      get: () =>
        ({ box, preview }: HomeBoxProps) => (
          <div data-box={box.type} data-preview={preview ? "" : undefined}>{`${box.id}:${box.size}`}</div>
        ),
    },
  ),
}));

const name = (type: BoxType) => BOX_LABEL[type](en);

describe("StagedBox", () => {
  it("draws the real box inert and hidden, at its Home footprint scaled into the wrapper", () => {
    const fit = previewScale("2x1", 250, { width: 400, height: 300 });
    const html = renderToStaticMarkup(<StagedBox type="playNext" size="2x1" fit={fit} />);
    expect(html).toContain('aria-hidden="true"');
    expect(html).toContain('inert=""');
    expect(html).toContain('data-box="playNext"');
    expect(html).toContain("playNext:2x1");
    expect(html).toContain(`width:${fit.fitWidth}px;height:${fit.fitHeight}px`);
    expect(html).toContain(`transform:scale(${fit.scale})`);
  });

  it("marks the box as a preview, so a Spin box shows a pick without holding it for the session", () => {
    const fit = previewScale("2x2", 250, { width: 400, height: 300 });
    expect(renderToStaticMarkup(<StagedBox type="spin" size="2x2" fit={fit} />)).toContain("data-preview");
  });
});

describe("PickerList", () => {
  const render = (shown: BoxType | null, query = "", placedTypes: BoxType[] = []) =>
    renderToStaticMarkup(
      <PickerList
        groups={pickerGroups(
          "player",
          placedTypes.map((type) => ({ id: type, type, size: "2x1" })),
          name,
          query,
          { now: new Date(2026, 5, 15), yearOn: true },
        )}
        shown={shown}
        query={query}
        onQuery={() => {}}
        onShow={() => {}}
        onChoose={() => {}}
      />,
    );

  it("makes the shown row the one tab stop and the selected option", () => {
    const html = render("mostPlayed");
    expect(html.match(/tabindex="0"/g)).toHaveLength(1);
    expect(html.match(/aria-selected="true"/g)).toHaveLength(1);
    expect(html).toMatch(/aria-selected="true" tabindex="0"[^>]*data-shown/);
  });

  it("marks a placed single box On Home", () => {
    expect(render("playNext", "", ["recentlyPlayed"])).toContain("data-on-home");
    expect(render("playNext")).not.toContain("data-on-home");
  });

  it("says no box matches, with the word typed", () => {
    const html = render(null, "charts");
    expect(html).toContain("No box matches &quot;charts&quot;");
    expect(html).not.toContain('role="option"');
  });
});

describe("PickerPreview", () => {
  const render = (type: BoxType, placedTypes: BoxType[] = []) =>
    renderToStaticMarkup(
      <PickerPreview
        row={pickerRow(type, placedTypes.map((t) => ({ id: t, type: t, size: "2x1" })))}
        cellWidth={250}
        filtered={false}
        onChoose={() => {}}
      />,
    );

  it("offers Add box for a free box and a disabled On Home for a placed one", () => {
    expect(render("mostPlayed")).toContain("Add box");
    const placed = render("mostPlayed", ["mostPlayed"]);
    expect(placed).toMatch(/<button[^>]*disabled=""[^>]*>.*On Home/);
    expect(placed).not.toContain("Add box");
  });

  it("names the default layout on a list box, none on Favourites, and one fixed look elsewhere", () => {
    expect(render("recentlyPlayed")).toContain("default");
    expect(render("favourites")).not.toContain("default");
    expect(render("playNext")).toContain("One fixed look");
  });

  it("says why nothing shows", () => {
    const html = (filtered: boolean) =>
      renderToStaticMarkup(<PickerPreview row={null} cellWidth={250} filtered={filtered} onChoose={() => {}} />);
    expect(html(true)).toContain("Nothing matches the filter.");
    expect(html(false)).toContain("Nothing to preview.");
  });
});
