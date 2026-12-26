// -- Test Imports --
import { describe, expect, it, vi } from "vitest";
import { renderToStaticMarkup } from "react-dom/server";

// The static renderer has no portal target, and the section reads the preferences through a stand-in.
const prefs = vi.hoisted(() => ({ stamp: false, trim: false }));
vi.mock("../../../state/preferences/store", async (original) => ({
  ...(await original<typeof import("../../../state/preferences/store")>()),
  useStampFiles: () => prefs.stamp,
  useSetStampFiles: () => () => {},
  useTrimReplace: () => prefs.trim,
  useSetTrimReplace: () => () => {},
}));
vi.mock("../../../lib/ipc", () => ({}));

// -- Unit Imports --
import { MusicFilesSection } from "./MusicFilesSection";

// -- i18n Imports --
import { en } from "../../../i18n/en";

const render = (stamp: boolean, trim: boolean) => {
  prefs.stamp = stamp;
  prefs.trim = trim;
  return renderToStaticMarkup(<MusicFilesSection />);
};

describe("MusicFilesSection", () => {
  it("shows every warning with the switches off, and nothing that needs a switch", () => {
    const html = render(false, false);
    expect(html).toContain(en.fileWrites.settings.stampNote);
    expect(html).toContain(en.fileWrites.settings.trimNote);
    expect(html.match(/role="switch"/g)).toHaveLength(2);
    expect(html.match(/aria-checked="false"/g)).toHaveLength(2);
    expect(html).not.toContain(en.fileWrites.settings.differLabel);
  });

  it("leaves the backup limit and the lyrics rows to their own sections", () => {
    const html = render(true, true);
    expect(html).not.toContain(en.fileWrites.settings.keepLabel);
    expect(html).not.toContain(en.fileWrites.settings.lyricsLabel);
    expect(html).not.toContain(en.fileWrites.settings.lineEndLabel);
  });

  it("names Opus in the replace helper until the format table loads", () => {
    const html = render(false, false);
    expect(html).toContain(en.fileWrites.settings.trimHelper.replace("{formats}", "Opus"));
  });

  it("tells the tag writer note that a copy of each file is kept", () => {
    expect(render(false, false)).toContain("A copy of each file is kept.");
  });

  it("holds the differ row in its checking state until the backend answers", () => {
    const html = render(true, false);
    expect(html).toContain(en.fileWrites.settings.differChecking);
    expect(html).not.toContain(en.fileWrites.settings.lastWriteLabel);
  });

  it("stamps every row for the finder", () => {
    const html = render(false, false);
    expect(html).toContain('data-setting-id="stampFiles"');
    expect(html).toContain('data-setting-id="trimReplace"');
  });
});
