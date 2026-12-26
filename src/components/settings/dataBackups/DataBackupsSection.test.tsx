// -- Test Imports --
import { describe, expect, it, vi } from "vitest";
import { renderToStaticMarkup } from "react-dom/server";

// The kept list is read in an effect, which a static render never runs, so the hook is a stand-in.
const state = vi.hoisted(() => ({ kept: [] as unknown[] | null | undefined }));
vi.mock("./useKeptBackupsStatus", () => ({ useKeptBackupsStatus: () => state.kept }));
vi.mock("../../../lib/ipc", () => ({}));

// -- Unit Imports --
import { DataBackupsSection } from "./DataBackupsSection";

// -- i18n Imports --
import { en } from "../../../i18n/en";

// -- Type Imports --
import type { KeptBackup } from "../../../types";

const render = (kept: unknown[] | null | undefined) => {
  state.kept = kept;
  return renderToStaticMarkup(<DataBackupsSection />);
};

const backup = { undoId: 1, batchId: 1, kind: "trim", state: "kept", size: 1024 } as unknown as KeptBackup;

describe("DataBackupsSection", () => {
  it("holds File backups then Restore points, with the backup limit on show", () => {
    const html = render([]);
    expect(html).toContain('data-settings-section="dataBackups"');
    expect(html.indexOf('data-setting-id="fileBackups"')).toBeLessThan(
      html.indexOf('data-setting-id="restorePoints"'),
    );
    for (const text of [en.fileWrites.settings.keep7, en.fileWrites.settings.keep30, en.fileWrites.settings.keepNever]) {
      expect(html).toContain(text);
    }
  });

  it("says there are no backups yet, with nothing to manage", () => {
    const html = render([]);
    expect(html).toContain(en.fileWrites.settings.keptEmpty);
    expect(html).not.toContain(en.fileWrites.settings.manage);
  });

  it("counts the kept backups and offers Manage", () => {
    const html = render([backup]);
    expect(html).toContain(en.fileWrites.settings.keptLabel);
    expect(html).toContain(en.fileWrites.settings.manage);
    expect(html).not.toContain(en.fileWrites.settings.keptEmpty);
  });

  it("leaves the line out while the list is unread or unreadable", () => {
    for (const kept of [undefined, null]) {
      const html = render(kept);
      expect(html).not.toContain(en.fileWrites.settings.keptLabel);
      expect(html).not.toContain(en.fileWrites.settings.keptEmpty);
    }
  });
});
