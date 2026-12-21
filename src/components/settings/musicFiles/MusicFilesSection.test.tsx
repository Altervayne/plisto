// -- Test Imports --
import { describe, expect, it, vi } from "vitest";
import { renderToStaticMarkup } from "react-dom/server";

// The static renderer has no portal target, and the section reads the preferences through a stand-in.
const prefs = vi.hoisted(() => ({ stamp: false, trim: false, lyrics: false, days: "30", stampEnabled: false, target: "sidecar" }));
vi.mock("../../../lib/features", () => ({
  get STAMP_ENABLED() {
    return prefs.stampEnabled;
  },
}));
vi.mock("../../../state/preferences/store", async (original) => ({
  ...(await original<typeof import("../../../state/preferences/store")>()),
  useStampFiles: () => prefs.stamp,
  useSetStampFiles: () => () => {},
  useTrimReplace: () => prefs.trim,
  useSetTrimReplace: () => () => {},
  useTrimBackupDays: () => prefs.days,
  useSetTrimBackupDays: () => () => {},
  useLyricsFiles: () => prefs.lyrics,
  useSetLyricsFiles: () => () => {},
  useLyricsTarget: () => prefs.target,
  useSetLyricsTarget: () => () => {},
}));
vi.mock("../../../lib/ipc", () => ({}));

// -- Unit Imports --
import { MusicFilesSection } from "./MusicFilesSection";

// -- i18n Imports --
import { en } from "../../../i18n/en";

const render = (stamp: boolean, trim: boolean, stampEnabled = true, lyrics = false) => {
  prefs.stampEnabled = stampEnabled;
  prefs.stamp = stamp;
  prefs.trim = trim;
  prefs.lyrics = lyrics;
  return renderToStaticMarkup(<MusicFilesSection />);
};

const renderLyrics = (lyrics: boolean, target: string) => {
  prefs.target = target;
  const html = render(false, false, true, lyrics);
  prefs.target = "sidecar";
  return html;
};

describe("MusicFilesSection", () => {
  it("shows every warning with the switches off, and nothing that needs a switch", () => {
    const html = render(false, false);
    expect(html).toContain(en.fileWrites.settings.stampNote);
    expect(html).toContain(en.fileWrites.settings.trimNote);
    expect(html).toContain(en.fileWrites.settings.lyricsNote);
    expect(html.match(/role="switch"/g)).toHaveLength(3);
    expect(html.match(/aria-checked="false"/g)).toHaveLength(3);
    expect(html).not.toContain(en.fileWrites.settings.keepLabel);
    expect(html).not.toContain(en.fileWrites.settings.differLabel);
  });

  it("names Opus in the replace helper until the format table loads", () => {
    const html = render(false, false);
    expect(html).toContain(en.fileWrites.settings.trimHelper.replace("{formats}", "Opus"));
  });

  it("shows the backup limit with its three choices once replace is on", () => {
    const html = render(false, true);
    expect(html).toContain(en.fileWrites.settings.keepLabel);
    expect(html).toContain(en.fileWrites.settings.keep7);
    expect(html).toContain(en.fileWrites.settings.keep30);
    expect(html).toContain(en.fileWrites.settings.keepNever);
  });

  it("shows the backup limit with only the tag writer on, and hides it with both off", () => {
    expect(render(true, false)).toContain(en.fileWrites.settings.keepLabel);
    expect(render(false, false)).not.toContain(en.fileWrites.settings.keepLabel);
  });

  it("hides the backup limit for a stamp switch that is on while the feature is off", () => {
    expect(render(true, false, false)).not.toContain(en.fileWrites.settings.keepLabel);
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
    expect(html).toContain('data-setting-id="lyricsFiles"');
    expect(html).toContain('data-setting-id="lyricsLineEnd"');
  });

  it("offers both line-end gestures with Shift+Enter picked by default", () => {
    const html = render(false, false);
    expect(html).toContain(en.fileWrites.settings.lineEndLabel);
    expect(html).toContain(`aria-pressed="true">${en.fileWrites.settings.lineEndKey}`);
    expect(html).toContain(en.fileWrites.settings.lineEndHold);
  });

  it("keeps the lyrics warning on screen with its switch on", () => {
    const html = render(false, false, true, true);
    expect(html).toContain(en.fileWrites.settings.lyricsLabel);
    expect(html).toContain(en.fileWrites.settings.lyricsNote);
    expect(html.match(/aria-checked="true"/g)).toHaveLength(1);
  });

  it("offers where to save lyrics under the switch, beside the file picked by default", () => {
    const html = renderLyrics(true, "sidecar");
    expect(html).toContain(en.fileWrites.settings.lyricsTarget);
    expect(html).toContain(`aria-pressed="true">${en.fileWrites.settings.lyricsSidecar}`);
    expect(html).toContain(en.fileWrites.settings.lyricsTags);
    expect(html).toContain(en.fileWrites.settings.lyricsBoth);
    expect(html).toContain(en.fileWrites.settings.lyricsNote);
    expect(html).not.toContain(en.fileWrites.settings.lyricsNoteTags);
  });

  it("leaves the choice out while the lyrics switch is off", () => {
    const html = renderLyrics(false, "both");
    expect(html).not.toContain(en.fileWrites.settings.lyricsSidecar);
  });

  it("warns that the music file changes for In the file and for Both", () => {
    for (const target of ["tags", "both"]) {
      const html = renderLyrics(true, target);
      expect(html).toContain(en.fileWrites.settings.lyricsNoteTags);
      expect(html).not.toContain(en.fileWrites.settings.lyricsNote);
    }
  });

  it("hides the tag-write rows while the feature is off and keeps the replace ones", () => {
    const html = render(true, true, false);
    expect(html).not.toContain('data-setting-id="stampFiles"');
    expect(html).not.toContain(en.fileWrites.settings.stampNote);
    expect(html).not.toContain(en.fileWrites.settings.differLabel);
    expect(html.match(/role="switch"/g)).toHaveLength(2);
    expect(html).toContain('data-setting-id="trimReplace"');
    expect(html).toContain('data-setting-id="lyricsFiles"');
    expect(html).toContain(en.fileWrites.settings.keepLabel);
  });
});
