// -- Test Imports --
import { describe, expect, it, vi } from "vitest";
import { renderToStaticMarkup } from "react-dom/server";

// The section reads the preferences through a stand-in.
const prefs = vi.hoisted(() => ({ lyrics: false, target: "sidecar" }));
vi.mock("../../../state/preferences/store", async (original) => ({
  ...(await original<typeof import("../../../state/preferences/store")>()),
  useLyricsFiles: () => prefs.lyrics,
  useSetLyricsFiles: () => () => {},
  useLyricsTarget: () => prefs.target,
  useSetLyricsTarget: () => () => {},
}));
vi.mock("../../../lib/ipc", () => ({}));

// -- Unit Imports --
import { LyricsSection } from "./LyricsSection";

// -- i18n Imports --
import { en } from "../../../i18n/en";

const render = (lyrics: boolean, target = "sidecar") => {
  prefs.lyrics = lyrics;
  prefs.target = target;
  return renderToStaticMarkup(<LyricsSection />);
};

describe("LyricsSection", () => {
  it("shows the warning with the switch off and stamps both rows for the finder", () => {
    const html = render(false);
    expect(html).toContain(en.fileWrites.settings.lyricsNote);
    expect(html).toContain('aria-checked="false"');
    expect(html).toContain('data-setting-id="lyricsFiles"');
    expect(html).toContain('data-setting-id="lyricsLineEnd"');
  });

  it("offers both line-end gestures with Shift+Enter picked by default", () => {
    const html = render(false);
    expect(html).toContain(en.fileWrites.settings.lineEndLabel);
    expect(html).toContain(`aria-pressed="true">${en.fileWrites.settings.lineEndKey}`);
    expect(html).toContain(en.fileWrites.settings.lineEndHold);
  });

  it("keeps the lyrics warning on screen with its switch on", () => {
    const html = render(true);
    expect(html).toContain(en.fileWrites.settings.lyricsLabel);
    expect(html).toContain(en.fileWrites.settings.lyricsNote);
    expect(html.match(/aria-checked="true"/g)).toHaveLength(1);
  });

  it("offers where to save lyrics under the switch, beside the file picked by default", () => {
    const html = render(true, "sidecar");
    expect(html).toContain(en.fileWrites.settings.lyricsTarget);
    expect(html).toContain(`aria-pressed="true">${en.fileWrites.settings.lyricsSidecar}`);
    expect(html).toContain(en.fileWrites.settings.lyricsTags);
    expect(html).toContain(en.fileWrites.settings.lyricsBoth);
    expect(html).toContain(en.fileWrites.settings.lyricsNote);
    expect(html).not.toContain(en.fileWrites.settings.lyricsNoteTags);
  });

  it("leaves the choice out while the lyrics switch is off", () => {
    const html = render(false, "both");
    expect(html).not.toContain(en.fileWrites.settings.lyricsSidecar);
  });

  it("warns that the music file changes for In the file and for Both", () => {
    for (const target of ["tags", "both"]) {
      const html = render(true, target);
      expect(html).toContain(en.fileWrites.settings.lyricsNoteTags);
      expect(html).not.toContain(en.fileWrites.settings.lyricsNote);
    }
  });
});
