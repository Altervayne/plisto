// -- Test Imports --
import { describe, expect, it } from "vitest";

// -- Unit Imports --
import { jobName, quitPrompt, stayLabel } from "./ConfirmQuitDialog";

// -- i18n Imports --
import { createT } from "../../i18n";

describe("jobName", () => {
  it("names a running file write in both languages", () => {
    expect(jobName("file_write", createT("en"))).toBe("a write to your music files");
    expect(jobName("file_write", createT("fr"))).toBe("une écriture dans vos fichiers musicaux");
  });

  it("falls back to the key for a job it does not know", () => {
    expect(jobName("mystery", createT("en"))).toBe("mystery");
  });
});

describe("stayLabel", () => {
  it("offers to keep editing when only lyrics edits are unsaved, else to keep running", () => {
    expect(stayLabel(["lyrics"], createT("en"))).toBe("Keep editing");
    expect(stayLabel(["lyrics"], createT("fr"))).toBe("Continuer l'édition");
    expect(stayLabel(["scan", "lyrics"], createT("en"))).toBe("Keep running");
  });
});

describe("quitPrompt", () => {
  it("names unsaved lyrics on their own, in both languages", () => {
    expect(quitPrompt(["lyrics"], createT("en"))).toBe("Your lyrics edits are not saved. Quitting Plisto discards them.");
    expect(quitPrompt(["lyrics"], createT("fr"))).toBe(
      "Vos modifications de paroles ne sont pas enregistrées. Quitter Plisto les abandonne.",
    );
  });

  it("names the running jobs first, then the unsaved lyrics", () => {
    expect(quitPrompt(["export", "lyrics"], createT("en"))).toBe(
      "An export is still running. Quitting Plisto cancels it. Your lyrics edits are not saved. Quitting Plisto discards them.",
    );
  });
});
