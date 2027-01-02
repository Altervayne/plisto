// -- IPC Imports --
import { logCoverFailure } from "../../lib/ipc";

// -- Type Imports --
import type { CoverTarget } from "../../types";

type CoverAction = Parameters<typeof logCoverFailure>[1];

const MAX_ERROR_CHARS = 300;

/** Logs why a cover change failed. Fire-and-forget: it never throws and never fails the change further. */
export function reportCoverFailure(target: CoverTarget, action: CoverAction, error: unknown): void {
  void logCoverFailure(target.kind, action, String(error).slice(0, MAX_ERROR_CHARS)).catch(() => {});
}

/** Runs a cover change, logging a failure before passing it on. */
export async function logged<T>(target: CoverTarget, action: CoverAction, change: () => Promise<T>): Promise<T> {
  try {
    return await change();
  } catch (e) {
    reportCoverFailure(target, action, e);
    throw e;
  }
}
