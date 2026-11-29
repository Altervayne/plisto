// -- Test Imports --
import { beforeEach, describe, expect, it, vi } from "vitest";
import { renderToStaticMarkup } from "react-dom/server";

import type { PickerModel } from "./usePickerModel";
import type { PickerRow, RowState } from "./pickerModel";

const h = vi.hoisted(() => ({ model: null as unknown as PickerModel }));

vi.mock("./usePickerModel", () => ({ usePickerModel: () => h.model }));
vi.mock("../../covers/useTrackThumb", () => ({ useTrackThumb: () => null }));

// -- Unit Imports --
import { FilePicker } from "./FilePicker";
import { rowLength } from "./FilePickerRow";

// -- i18n Imports --
import { en } from "../../../i18n/en";

function row(i: number, state: RowState = "ok", over: Partial<PickerRow> = {}): PickerRow {
  return {
    key: `track:${i}`,
    source: { kind: "track", trackId: i },
    title: `Title ${i}`,
    meta: `Artist ${i} - Album ${i}`,
    secs: 3492,
    format: "FLAC",
    state,
    outside: false,
    folder: null,
    fields: [],
    ...over,
  };
}

function model(over: Partial<PickerModel> = {}): PickerModel {
  return {
    query: "",
    setQuery: vi.fn(),
    long: false,
    toggleLong: vi.fn(),
    view: { rows: [], label: "recent", count: 0, target: -1 },
    target: -1,
    moveTo: vi.fn(),
    verb: "split",
    setVerb: vi.fn(),
    openKey: null,
    busy: false,
    notice: null,
    pick: vi.fn(),
    browse: vi.fn(),
    ...over,
  };
}

const render = (mode: "popover" | "inline" = "popover") =>
  renderToStaticMarkup(<FilePicker mode={mode} session={null} onLeave={vi.fn()} onClose={vi.fn()} />);

const count = (html: string, needle: string) => html.split(needle).length - 1;

beforeEach(() => {
  h.model = model();
});

describe("FilePicker", () => {
  it("lists the recents under their label with the open file marked Open now", () => {
    const rows = [1, 2, 3, 4, 5].map((i) => row(i));
    h.model = model({ view: { rows, label: "recent", count: 5, target: -1 }, openKey: "track:2" });
    const html = render();
    expect(html).toContain(en.splice.picker.recent);
    expect(count(html, 'role="option"')).toBe(5);
    expect(count(html, en.splice.picker.openNow)).toBe(1);
    expect(html).not.toContain("aria-activedescendant");
  });

  it("says nothing was opened yet when there are no recents", () => {
    const html = render();
    expect(html).toContain(en.splice.picker.emptyTitle);
    expect(html).toContain(en.splice.picker.emptyLine);
  });

  it("quotes the query when nothing matches", () => {
    h.model = model({ query: "kyrie 1812 ", view: { rows: [], label: "matches", count: 0, target: -1 } });
    const html = render();
    expect(html).toContain("No tracks match &quot;kyrie 1812&quot;");
    expect(html).toContain(en.splice.picker.noMatchLine);
    expect(html).toContain("0 matches");
  });

  it("dims gone and unsupported rows with their reasons, and targets the row the keys point at", () => {
    const rows = [row(1, "gone"), row(2, "unsupported"), row(3)];
    h.model = model({ query: "mix", view: { rows, label: "matches", count: 3, target: 2 }, target: 2 });
    const html = render();
    expect(count(html, 'aria-disabled="true"')).toBe(2);
    expect(html).toContain(en.splice.picker.goneLine);
    expect(html).toContain(en.splice.unsupported);
    expect(html).toContain(en.tracks.goneTag);
    expect(html).toMatch(/aria-activedescendant="[^"]+-2"/);
    expect(html).toContain("3 matches");
  });

  it("shows Longest first and the file count with the chip on", () => {
    const rows = [row(1), row(2)];
    h.model = model({ long: true, view: { rows, label: "longest", count: 186, target: 0 }, target: 0 });
    const html = render();
    expect(html).toContain(en.splice.picker.longest);
    expect(html).toContain("186 files");
    expect(html).toContain('aria-pressed="true"');
  });

  it("says so when the chip finds no long file", () => {
    h.model = model({ long: true, view: { rows: [], label: "longest", count: 0, target: -1 } });
    const html = render();
    expect(html).toContain(en.splice.picker.noLongTitle);
    expect(html).toContain("0 files");
  });

  it("disables the list and Browse under the busy notice", () => {
    h.model = model({ view: { rows: [row(1)], label: "recent", count: 1, target: -1 }, busy: true, notice: "busy" });
    const html = render();
    expect(html).toContain(en.splice.picker.writeRunning);
    expect(html).toMatch(/role="listbox"[^>]*aria-disabled="true"/);
    expect(html).toMatch(/<button[^>]*disabled=""[^>]*>.*?Browse files\.\.\./);
  });

  it("explains a browsed file that cannot be cut", () => {
    h.model = model({ notice: "unsupported" });
    expect(render()).toContain(en.splice.unsupported);
  });

  it("presets Open as to the model's verb", () => {
    h.model = model({ verb: "trim" });
    const html = render();
    expect(html).toMatch(/aria-pressed="true"[^>]*>Trim</);
    expect(html).toMatch(/aria-pressed="false"[^>]*>Split</);
  });

  it("frames the popover as a dialog with Esc close, and the inline picker without either", () => {
    const pop = render("popover");
    expect(pop).toContain('role="dialog"');
    expect(pop).toContain(en.finder.keyClose);
    const inline = render("inline");
    expect(inline).not.toContain('role="dialog"');
    expect(inline).toContain('role="group"');
    expect(inline).not.toContain(en.finder.keyClose);
  });

  it("shows the outside file's folder as its meta line", () => {
    const outside = row(9, "ok", {
      key: "file:d:\\rips\\show.mp3",
      source: { kind: "file", path: "D:\\Rips\\show.mp3" },
      meta: "D:\\Rips",
      outside: true,
      folder: "D:\\Rips",
    });
    h.model = model({ view: { rows: [outside], label: "recent", count: 1, target: -1 } });
    expect(render()).toContain("D:\\Rips");
  });
});

describe("rowLength", () => {
  it("prints hours from an hour up", () => {
    expect(rowLength(221)).toBe("3:41");
    expect(rowLength(3492)).toBe("58:12");
    expect(rowLength(10780)).toBe("2:59:40");
    expect(rowLength(null)).toBe("-");
  });
});
