/*
 * The export destinations a merge note is computed against: every remembered destination of the export
 * setups blob, as the job its next run would build. Pure; a dated device snapshot keeps no export record
 * and is left out.
 */

// -- IPC Imports --
import { exportConfig } from "../../lib/ipc";

// -- Type Imports --
import type { Setups } from "../../components/export/exportSetup";
import type { ExportTarget, MergeExportTarget } from "../../types";

/** The folder name of a path, or the whole path when it has no separator. */
function folderName(path: string): string {
  const parts = path.split(/[\\/]+/).filter((p) => p !== "");
  return parts.length > 0 ? parts[parts.length - 1] : path;
}

function labelOf(target: ExportTarget): string {
  return target.kind === "device" ? target.target.display : folderName(target.path);
}

/** One merge target per remembered destination, in the blob's order, skipping dated device snapshots. */
export function mergeExportTargets(setups: Setups): MergeExportTarget[] {
  const out: MergeExportTarget[] = [];
  for (const { setup, target } of Object.values(setups.dests)) {
    if (target.kind === "device" && !setup.deviceInPlace) continue;
    out.push({
      label: labelOf(target),
      config: exportConfig(target, setup.folder, setup.file, {
        albums: setup.albums,
        singles: setup.singles,
        playlists: setup.playlists,
        playlistShape: setup.shape,
        deviceInPlace: setup.deviceInPlace,
        changedOnly: setup.scope === "changed",
        lyrics: setup.lyrics,
        nomedia: setup.nomedia,
      }),
    });
  }
  return out;
}
