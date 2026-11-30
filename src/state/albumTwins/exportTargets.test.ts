// -- Test Imports --
import { describe, expect, it } from "vitest";

// -- Unit Imports --
import { mergeExportTargets } from "./exportTargets";

// -- Utils Imports --
import { DEFAULT_SETUP, parseSetups, rememberRun } from "../../components/export/exportSetup";

// -- Type Imports --
import type { ExportTarget } from "../../types";

const folder = (path: string): ExportTarget => ({ kind: "folder", path });
const device = (display: string): ExportTarget => ({
  kind: "device",
  target: { device_name: "Phone", display, pidl: "p" },
});

describe("mergeExportTargets", () => {
  it("gives nothing for a blob with no remembered destination", () => {
    expect(mergeExportTargets(parseSetups(null))).toEqual([]);
    expect(mergeExportTargets(parseSetups("not json"))).toEqual([]);
  });

  it("builds one target per folder, labelled with the folder name and carrying its setup", () => {
    const setup = { ...DEFAULT_SETUP, folder: "{artist}", file: "{title}", scope: "changed" as const };
    const setups = rememberRun(parseSetups(null), folder("D:\\Music\\Export"), setup, 10);
    const [only] = mergeExportTargets(setups);
    expect(mergeExportTargets(setups)).toHaveLength(1);
    expect(only.label).toBe("Export");
    expect(only.config).toMatchObject({
      destination: "D:\\Music\\Export",
      folder_pattern: "{artist}",
      file_pattern: "{title}",
      changed_only: true,
    });
  });

  it("keeps a device folder merged in place, labelled with its display, and skips a dated snapshot", () => {
    let setups = parseSetups(null);
    setups = rememberRun(setups, device("Phone/Music"), { ...DEFAULT_SETUP, deviceInPlace: true }, 1);
    setups = rememberRun(setups, device("Phone/Snapshots"), { ...DEFAULT_SETUP, deviceInPlace: false }, 2);
    const targets = mergeExportTargets(setups);
    expect(targets.map((t) => t.label)).toEqual(["Phone/Music"]);
    expect(targets[0].config.device_in_place).toBe(true);
    expect(targets[0].config.destination).toBe("");
  });
});
