/*
 * The read behind the On this day box: what the day window a year ago holds. It reads when the window
 * changes and again after a recorded play, which can move the log's first day.
 */

// -- Framework Imports --
import { useEffect, useState } from "react";

// -- State Imports --
import { usePlaysVersion } from "../../../state/player/store";

// -- IPC Imports --
import { getOnThisDay } from "../../../lib/ipc";
import { withRetry } from "../../../lib/withRetry";

// -- Type Imports --
import type { OnThisDay } from "../../../types";

/** The window's read, or null until the first one lands. A failed read keeps the last answer. */
export function useOnThisDay(from: number, to: number): OnThisDay | null {
  const playsVersion = usePlaysVersion();
  const [read, setRead] = useState<{ from: number; data: OnThisDay } | null>(null);

  useEffect(() => {
    let alive = true;
    withRetry(() => getOnThisDay(from, to), 3).then(
      (data) => {
        if (alive) setRead({ from, data });
      },
      () => {},
    );
    return () => {
      alive = false;
    };
  }, [from, to, playsVersion]);

  return read?.from === from ? read.data : null;
}
