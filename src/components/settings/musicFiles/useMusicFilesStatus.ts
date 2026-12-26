/*
 * What the Music files section reads from the backend: the last write and the library-wide differ count.
 * Each read fails quiet: a rejection leaves its value null so the section hides that
 * line instead of showing a wrong one, and the command answers again on the next refresh.
 */

// -- Framework Imports --
import { useEffect, useState } from "react";

// -- State Imports --
import { useFileWritesSheet, useFileWritesStore } from "../../../state/fileWrites/store";

// -- IPC Imports --
import { lastFileWrite, stampDifferCount } from "../../../lib/ipc";

// -- Type Imports --
import type { LastFileWrite } from "../../../types";

/** `undefined` while a read is in flight, `null` when it failed or found nothing. */
export interface MusicFilesStatus {
  last: LastFileWrite | undefined;
  differ: number | null | undefined;
}

/** A key that changes when a batch ends or a sheet closes, since either can change what was read. */
export function useWriteRefresh(): string {
  // A boolean, so a file event of a running batch does not re-render the reader.
  const idle = useFileWritesStore((state) => state.running === null);
  const sheet = useFileWritesSheet();
  return `${idle}:${sheet === null}`;
}

/** Reads the status lines of the section. `wantDiffer` skips the read while its line is not on screen. */
export function useMusicFilesStatus(wantDiffer: boolean): MusicFilesStatus {
  const refresh = useWriteRefresh();
  const [last, setLast] = useState<LastFileWrite | undefined>(undefined);
  const [differ, setDiffer] = useState<number | null | undefined>(undefined);

  useEffect(() => {
    let live = true;
    lastFileWrite().then(
      (v) => live && setLast(v),
      () => live && setLast(null),
    );
    return () => {
      live = false;
    };
  }, [refresh]);

  useEffect(() => {
    if (!wantDiffer) return;
    let live = true;
    stampDifferCount({ kind: "library" }).then(
      (v) => live && setDiffer(v.files),
      () => live && setDiffer(null),
    );
    return () => {
      live = false;
    };
  }, [wantDiffer, refresh]);

  return { last, differ };
}
