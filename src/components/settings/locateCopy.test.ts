// -- Test Imports --
import { describe, expect, it } from "vitest";

// -- Unit Imports --
import { folderName, nearbyFolder, plainRefusalLine, refusalLine, removePrompt, retryable, stepLine } from "./locateCopy";

// -- i18n Imports --
import { createT } from "../../i18n";
import { en } from "../../i18n/en";

// -- Type Imports --
import type { Locale } from "../../i18n/types";
import type { LocateStep } from "./locateFlow";
import type { RootRemovalImpact } from "../../types";

const LOCALES: Locale[] = ["en", "fr"];

const base = { name: "Music", folder: "E:\\Music" };

const STEPS: LocateStep[] = [
  { kind: "checking", ...base },
  {
    kind: "confirm",
    ...base,
    plan: { kind: "move", total: 200, sampled: 48, matched: 40, partial: true },
  },
  {
    kind: "confirm",
    ...base,
    plan: {
      kind: "merge",
      other_id: 2,
      other_tracks: 1,
      total: 100,
      matched: 90,
      albums_replaced: 2,
      partial: true,
    },
  },
  { kind: "done", ...base, missing: 3 },
  { kind: "refused", ...base, reason: { code: "no_match", sampled: 40, matched: 3 } },
  { kind: "refused", ...base, reason: { code: "same" } },
  { kind: "refused", ...base, reason: { code: "overlap", other: "D:\\Other" } },
  { kind: "refused", ...base, reason: { code: "unreadable" } },
  { kind: "refused", ...base, reason: { code: "inconclusive" } },
  { kind: "refused", ...base, reason: { code: "failed", message: "x" } },
  { kind: "refused", ...base, reason: { code: "busy" } },
];

const FOLDER_PLAN = {
  kind: "folder",
  target_root_id: 1,
  total: 120,
  relinked: 90,
  merged: 10,
  stays: 20,
  nested: 0,
  albums_replaced: 2,
  partial: true,
} as const;

const FOLDER_REFUSALS = [
  { code: "nothing_gone" },
  { code: "same" },
  { code: "overlap" },
  { code: "outside_roots" },
  { code: "no_match" },
  { code: "root_level" },
  { code: "unreadable" },
  { code: "inconclusive" },
  { code: "cancelled" },
  { code: "failed", message: "x" },
] as const;

const FOLDER_STEPS: LocateStep[] = [
  { kind: "confirm", ...base, plan: FOLDER_PLAN },
  { kind: "confirm", ...base, plan: { ...FOLDER_PLAN, merged: 0, albums_replaced: 0, partial: false } },
  { kind: "done", ...base, missing: 20, located: 100 },
  { kind: "done", ...base, missing: 0, located: 1 },
  ...FOLDER_REFUSALS.map((reason): LocateStep => ({ kind: "refused", ...base, reason })),
];

describe("locate copy", () => {
  it.each(LOCALES)("leaves no raw token in any %s step line", (locale) => {
    const t = createT(locale);
    for (const step of STEPS) {
      const line = stepLine(t, step);
      expect(line, step.kind).toBeTruthy();
      expect(line).not.toMatch(/[{}]/);
    }
  });

  it.each(LOCALES)("leaves no raw token in any %s folder step line", (locale) => {
    const t = createT(locale);
    for (const step of FOLDER_STEPS) {
      const line = stepLine(t, step);
      expect(line, JSON.stringify(step)).toBeTruthy();
      expect(line).not.toMatch(/[{}]/);
    }
  });

  it("words each folder refusal differently in both locales", () => {
    for (const locale of LOCALES) {
      const t = createT(locale);
      const lines = FOLDER_REFUSALS.map((reason) => stepLine(t, { kind: "refused", ...base, reason }));
      expect(new Set(lines).size).toBe(FOLDER_REFUSALS.length);
    }
  });

  it("names the folder confirm's exact counts, the folded twins and the replaced albums", () => {
    const t = createT("en");
    const full = stepLine(t, FOLDER_STEPS[0])!;
    expect(full).toContain("Found 100 of 120 gone tracks in E:\\Music.");
    expect(full).toContain("10 tracks a scan already added there are merged");
    expect(full).toContain("2 albums made since the move are replaced.");
    expect(full).toContain("stay marked gone");
    const plain = stepLine(t, FOLDER_STEPS[1])!;
    expect(plain).not.toContain("merged");
    expect(plain).not.toContain("stay marked gone");
  });

  it("says the total includes subfolder tracks only when some are nested", () => {
    const nested = { ...FOLDER_PLAN, nested: 4 };
    const en = stepLine(createT("en"), { kind: "confirm", ...base, plan: nested })!;
    expect(en).toContain("The total includes 4 tracks in subfolders.");
    const fr = stepLine(createT("fr"), { kind: "confirm", ...base, plan: { ...FOLDER_PLAN, nested: 1 } })!;
    expect(fr).toContain("Le total inclut 1 piste d'un sous-r\u00e9pertoire.");
    expect(stepLine(createT("en"), { kind: "confirm", ...base, plan: FOLDER_PLAN })).not.toContain("subfolder");
  });

  it("words a single found track in the singular in French", () => {
    const one = { ...FOLDER_PLAN, total: 1, relinked: 1, merged: 0, stays: 0, albums_replaced: 0, partial: false };
    const line = stepLine(createT("fr"), { kind: "confirm", ...base, plan: one })!;
    expect(line).toContain("1 piste absente sur 1 retrouv\u00e9e dans E:\\Music.");
  });

  it("tells the outside-roots refusal to add the folder in Settings > Folders first", () => {
    const line = stepLine(createT("en"), { kind: "refused", ...base, reason: { code: "outside_roots" } })!;
    expect(line).toContain("Settings > Folders");
  });

  it("words the folder receipt by the located count", () => {
    const t = createT("en");
    expect(stepLine(t, FOLDER_STEPS[2])).toBe(
      "100 tracks now point to E:\\Music. The other 20 tracks stay marked gone and come back if their files appear.",
    );
    expect(stepLine(t, FOLDER_STEPS[3])).toBe("1 track now points to E:\\Music.");
  });

  it("states the move's sampled counts and the merge's exact ones", () => {
    const t = createT("en");
    const move = stepLine(t, STEPS[1])!;
    expect(move).toContain("Found 40 of 48 checked tracks in E:\\Music.");
    expect(move).toContain("stay marked gone");
    const merge = stepLine(t, STEPS[2])!;
    expect(merge).toContain("(1 track)");
    expect(merge).toContain("2 albums made since the move are replaced.");
  });

  it("adds the missing count to the receipt only when tracks are missing", () => {
    const t = createT("en");
    expect(stepLine(t, STEPS[3])).toBe(
      "Music now points to E:\\Music. The other 3 tracks stay marked gone and come back if their files appear.",
    );
    expect(stepLine(t, { kind: "done", ...base, missing: 0 })).toBe("Music now points to E:\\Music.");
  });

  it("is silent while idle or running", () => {
    const t = createT("en");
    expect(stepLine(t, { kind: "idle" })).toBeNull();
    expect(stepLine(t, { kind: "running", ...base })).toBeNull();
  });

  it("offers a retry only where trying the same folder again can help", () => {
    expect(retryable({ code: "unreadable" })).toBe(true);
    expect(retryable({ code: "inconclusive" })).toBe(true);
    expect(retryable({ code: "no_match", sampled: 1, matched: 0 })).toBe(false);
    expect(retryable({ code: "busy" })).toBe(false);
  });

  it("names the suggested folder and does not offer a plain retry for it", () => {
    const t = createT("en");
    const reason = { code: "nearby", folder: "E:\\Music" } as const;
    const line = refusalLine(t, reason, "Music", "E:\\Music\\Rock");
    expect(line).toContain("Did you mean E:\\Music?");
    expect(retryable(reason)).toBe(false);
  });

  it("words a busy refusal by what holds the lock", () => {
    const t = createT("en");
    expect(refusalLine(t, { code: "busy", by: "fileWrite" }, "n", "f")).toBe(en.fileWrites.busy);
    expect(refusalLine(t, { code: "busy", by: "scan" }, "n", "f")).toBe(en.settings.locateBusy);
    expect(refusalLine(t, { code: "busy" }, "n", "f")).toBe(en.settings.locateBusy);
  });

  it("words a refusal for unfinished writes apart from a plain failure", () => {
    const t = createT("en");
    const line = refusalLine(t, { code: "failed", message: "unfinished writes" }, "Rock", "f");
    expect(line).toBe(en.settings.locateUnfinished.replace("{name}", "Rock"));
    expect(refusalLine(t, { code: "failed", message: "io error" }, "Rock", "f")).toBe(
      en.settings.locateFailed.replace("{name}", "Rock"),
    );
  });

  it("reads the trailing folder name", () => {
    expect(folderName("D:\\Music\\Rock\\")).toBe("Rock");
    expect(folderName("/mnt/music")).toBe("music");
  });
});

describe("remove prompt", () => {
  const impact: RootRemovalImpact = {
    tracks: 120,
    albums_losing_members: 2,
    albums_emptied: 1,
    playlist_entries: 4,
    plays: 30,
  };

  it("keeps the counted album copy for an online root", () => {
    const line = removePrompt(createT("en"), impact, { name: "Music", offline: false, eligible: false });
    expect(line).toBe(
      "Remove this folder? This drops 120 tracks. 2 albums lose members. 1 album is emptied and removed.",
    );
  });

  it("leads an offline root with the offline copy and counts playlist entries", () => {
    const line = removePrompt(createT("en"), impact, { name: "Music", offline: true, eligible: true });
    expect(line).toBe(
      "Music is offline, so its files may only have moved. Removing it permanently drops its 120 tracks, with their albums and play history. 4 playlist entries go too.",
    );
  });

  it("omits the offline lead for an online all-gone root and the entries line at zero", () => {
    const line = removePrompt(
      createT("en"),
      { ...impact, playlist_entries: 0 },
      { name: "Music", offline: false, eligible: true },
    );
    expect(line).toBe(
      "Removing it permanently drops its 120 tracks, with their albums and play history.",
    );
  });
});

describe("nearby suggestions", () => {
  const nearby = { code: "nearby", folder: "E:\\Music" } as const;

  it("reads the suggested folder only from a nearby refusal", () => {
    expect(nearbyFolder(nearby)).toBe("E:\\Music");
    expect(nearbyFolder({ code: "no_match", sampled: 1, matched: 0 })).toBeNull();
  });

  it("words a nearby refusal as a plain no-match where there is no button", () => {
    const t = createT("en");
    const line = plainRefusalLine(t, nearby, "Music", "E:\\Music\\Rock");
    expect(line).not.toContain("Did you mean");
    expect(line).toBe(refusalLine(t, { code: "no_match", sampled: 0, matched: 0 }, "Music", "E:\\Music\\Rock"));
  });
});
