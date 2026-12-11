/*
 * The summary of items with no art, read when the Settings rows mount and again when the chosen styles
 * change. The backend takes a written setting in its own lane, so a reread waits until the stored value
 * reads back as written, then asks.
 */

// -- Framework Imports --
import { useEffect, useState } from "react";

// -- IPC Imports --
import { coverlessSummary, getSetting } from "../../lib/ipc";

// -- State Imports --
import { PREF_KEYS } from "../../state/preferences/store";

// -- Type Imports --
import type { CoverlessSummary } from "../../types";

const SETTLE_TRIES = 20;
const SETTLE_STEP_MS = 50;

/** The summary, or null until the first read lands or when it fails. `styles` is the stored styles value. */
export function useCoverlessSummary(styles: string | undefined): CoverlessSummary | null {
  const [summary, setSummary] = useState<CoverlessSummary | null>(null);

  useEffect(() => {
    let live = true;
    void (async () => {
      for (let i = 0; i < SETTLE_TRIES && live; i++) {
        const stored = await getSetting(PREF_KEYS.coverAutoStyles).catch(() => undefined);
        if ((stored ?? "") === (styles ?? "")) break;
        await new Promise((resolve) => setTimeout(resolve, SETTLE_STEP_MS));
      }
      const next = await coverlessSummary().catch(() => null);
      if (live && next) setSummary(next);
    })();
    return () => {
      live = false;
    };
  }, [styles]);

  return summary;
}
