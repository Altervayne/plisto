// -- Test Imports --
import { describe, expect, it, vi } from "vitest";
import { renderToStaticMarkup } from "react-dom/server";

// -- Unit Imports --
import { OpenErrorStage } from "./OpenErrorStage";
import type { OpenFailure } from "./openFailure";

// -- i18n Imports --
const bs = String.fromCharCode(92);

const render = (failure: OpenFailure) =>
  renderToStaticMarkup(<OpenErrorStage failure={failure} name="Mixtape.mp3" onChoose={vi.fn()} onBack={vi.fn()} />);

describe("OpenErrorStage", () => {
  it("reads a gone file with its name", () => {
    const html = render({ kind: "gone" });
    expect(html).toContain("This file is no longer there");
    expect(html).toContain("Plisto could not read Mixtape.mp3. It was moved, renamed or deleted since you opened it.");
  });

  it("names the offline folder and says to reconnect", () => {
    const html = render({ kind: "offline", folder: `E:${bs}Music` });
    expect(html).toContain("The drive is not connected");
    expect(html).toContain(`E:${bs}Music is not connected. Reconnect the drive.`);
  });

  it("shows the plain read error for an unreadable file", () => {
    const html = render({ kind: "unreadable" });
    expect(html).toContain("This file could not be read");
    expect(html).toContain("Plisto could not read Mixtape.mp3. The file may be damaged");
    expect(html).not.toContain("splitting");
  });

  it("offers Choose another file and Back on every cause", () => {
    for (const failure of [{ kind: "gone" }, { kind: "offline", folder: "E:" }, { kind: "unreadable" }] as OpenFailure[]) {
      const html = render(failure);
      expect(html).toContain("Choose another file");
      expect(html).toContain(">Back<");
    }
  });
});
