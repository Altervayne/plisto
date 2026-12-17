// -- Test Imports --
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

// -- Unit Imports --
import { en } from "../../i18n/en";
import { fr } from "../../i18n/fr";
import { joinParts } from "../../components/settings/coverLibraryModel";

const ipc = vi.hoisted(() => ({ writeFormats: vi.fn() }));
vi.mock("../../lib/ipc", () => ipc);

/** A fresh copy of the module, so each test starts with no run and no table. */
async function fresh() {
  vi.resetModules();
  return import("./formats");
}

const TABLE = { trim: ["opus", "wav"], tags: ["wav"], lyrics: [] };

beforeEach(() => {
  vi.useFakeTimers();
  ipc.writeFormats.mockReset();
});

afterEach(() => {
  vi.useRealTimers();
});

describe("write formats table", () => {
  it("holds no table until the backend answers", async () => {
    const { useWriteFormatsStore } = await fresh();
    expect(useWriteFormatsStore.getState().table).toBeNull();
  });

  it("lands the table the backend answers", async () => {
    ipc.writeFormats.mockResolvedValue(TABLE);
    const { loadWriteFormats, useWriteFormatsStore } = await fresh();
    loadWriteFormats();
    await vi.advanceTimersByTimeAsync(0);
    expect(useWriteFormatsStore.getState().table).toEqual(TABLE);
  });

  it("retries a rejected read and never lands an empty table meanwhile", async () => {
    ipc.writeFormats.mockRejectedValueOnce(new Error("not ready")).mockResolvedValue(TABLE);
    const { loadWriteFormats, useWriteFormatsStore } = await fresh();
    loadWriteFormats();
    await vi.advanceTimersByTimeAsync(0);
    expect(useWriteFormatsStore.getState().table).toBeNull();
    await vi.advanceTimersByTimeAsync(1000);
    expect(ipc.writeFormats).toHaveBeenCalledTimes(2);
    expect(useWriteFormatsStore.getState().table).toEqual(TABLE);
  });

  it("retries a malformed answer instead of taking it", async () => {
    ipc.writeFormats.mockResolvedValueOnce(null).mockResolvedValue(TABLE);
    const { loadWriteFormats, useWriteFormatsStore } = await fresh();
    loadWriteFormats();
    await vi.advanceTimersByTimeAsync(0);
    expect(useWriteFormatsStore.getState().table).toBeNull();
    await vi.advanceTimersByTimeAsync(1000);
    expect(useWriteFormatsStore.getState().table).toEqual(TABLE);
  });

  it("starts one read however often it is called", async () => {
    ipc.writeFormats.mockResolvedValue(TABLE);
    const { loadWriteFormats } = await fresh();
    loadWriteFormats();
    loadWriteFormats();
    await vi.advanceTimersByTimeAsync(0);
    expect(ipc.writeFormats).toHaveBeenCalledTimes(1);
  });
});

describe("trimsFormat", () => {
  it("is true only for a listed format", async () => {
    const { trimsFormat } = await fresh();
    expect(trimsFormat(["opus", "wav"], "wav")).toBe(true);
    expect(trimsFormat(["opus"], "flac")).toBe(false);
    expect(trimsFormat(["opus"], null)).toBe(false);
    expect(trimsFormat([], "opus")).toBe(false);
  });
});

describe("format names", () => {
  it("names each format as the user knows it", async () => {
    const { formatLabel } = await fresh();
    expect(["opus", "wav", "flac", "mp3", "m4a"].map(formatLabel)).toEqual([
      "Opus",
      "WAV",
      "FLAC",
      "MP3",
      "M4A",
    ]);
    expect(formatLabel("ogg")).toBe("OGG");
  });

  it("lists the table in the app locale", async () => {
    const { formatLabel } = await fresh();
    const names = ["opus", "wav", "flac"].map(formatLabel);
    expect(joinParts(names, "en")).toBe("Opus, WAV and FLAC");
    expect(joinParts(names, "fr")).toBe("Opus, WAV et FLAC");
    expect(joinParts(["Opus"], "fr")).toBe("Opus");
  });

  it("fills the helper with the list in en and fr", () => {
    const sentence = (text: string, formats: string) => text.replace("{formats}", formats);
    expect(sentence(en.fileWrites.settings.trimHelper, "Opus")).toContain("for Opus files.");
    expect(sentence(fr.fileWrites.settings.trimHelper, "Opus et WAV")).toContain("les fichiers Opus et WAV.");
  });
});
