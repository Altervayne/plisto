// -- Framework Imports --
import { useEffect, useState } from "react";

// -- Hook Imports --
import { subscribeAutoCoverEpoch } from "../covers/library/autoCoverEpoch";

// -- IPC Imports --
import { autoOnlyExport } from "../../lib/ipc";

// -- Type Imports --
import type { AutoOnlyExport } from "../../types";

/**
 * How many albums an export writes with only an automatic cover, in one backend read. `albumIds` limits
 * it to a selection, null takes the whole library; `albums` and `singles` say which kinds are in play.
 * Reads again when a landed render may have changed what a cover shows.
 */
export function useAutoCoverOnly(
  albumIds: number[] | null,
  albums: boolean,
  singles: boolean,
): AutoOnlyExport | null {
  const key = JSON.stringify([albumIds, albums, singles]);
  const [answer, setAnswer] = useState<{ key: string; value: AutoOnlyExport | null } | null>(null);
  const [epoch, setEpoch] = useState(0);

  useEffect(() => subscribeAutoCoverEpoch(() => setEpoch((n) => n + 1)), []);

  useEffect(() => {
    let live = true;
    const [ids, a, s] = JSON.parse(key) as [number[] | null, boolean, boolean];
    autoOnlyExport(ids, a, s).then(
      (value) => live && setAnswer({ key, value }),
      () => live && setAnswer({ key, value: null }),
    );
    return () => {
      live = false;
    };
  }, [key, epoch]);

  return answer && answer.key === key ? answer.value : null;
}
