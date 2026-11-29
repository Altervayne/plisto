/*
 * Why the editor's first read of a file failed. The decoder reports every failure alike, so the cause is
 * read from what the library knows, an offline folder or a track the scan marked gone, then from a probe
 * of the file itself. A file still on disk is one that could not be decoded. Pure: the caller hands in the
 * track, the roots and the file probe.
 */

// -- Utils Imports --
import { rootOfPath } from "../../lib/trimReplace";
import type { ReplaceRoot, ReplaceTrack } from "../../lib/trimReplace";

/** The cause of a failed first read, in the order they are tried. */
export type OpenFailure = { kind: "offline"; folder: string } | { kind: "gone" } | { kind: "unreadable" };

export interface OpenFailureInput {
  /** The library row, or null for a file outside the library. */
  track: Pick<ReplaceTrack, "missing_at"> | null;
  path: string;
  roots: ReplaceRoot[];
  offlineRootIds: number[];
  /** Whether the file is still on disk, or null when it was not probed. */
  filePresent: boolean | null;
}

/** Classifies a failed first read. Only a library file can be offline; the file probe decides the rest. */
export function classifyOpenFailure(input: OpenFailureInput): OpenFailure {
  const { track, path, roots, offlineRootIds, filePresent } = input;
  if (track) {
    const root = rootOfPath(path, roots);
    if (root && offlineRootIds.includes(root.id)) return { kind: "offline", folder: root.path };
  }
  if ((track && track.missing_at != null) || filePresent === false) return { kind: "gone" };
  return { kind: "unreadable" };
}

/** How long the file probe may take before it counts as present. */
export const PROBE_TIMEOUT_MS = 3000;

/** Resolves with `promise`, or with `fallback` when it errors or takes longer than `ms`. */
export function settleWithin<T>(promise: Promise<T>, ms: number, fallback: T): Promise<T> {
  return new Promise((resolve) => {
    const timer = setTimeout(() => resolve(fallback), ms);
    promise.then(
      (v) => {
        clearTimeout(timer);
        resolve(v);
      },
      () => {
        clearTimeout(timer);
        resolve(fallback);
      },
    );
  });
}

/** Whether the classification needs the file probe: not when the library already says why. */
export function needsProbe(input: Omit<OpenFailureInput, "filePresent">): boolean {
  return classifyOpenFailure({ ...input, filePresent: null }).kind === "unreadable";
}
