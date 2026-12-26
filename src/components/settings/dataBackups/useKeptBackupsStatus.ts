// -- Framework Imports --
import { useEffect, useState } from "react";

// -- Hook Imports --
import { useWriteRefresh } from "../musicFiles/useMusicFilesStatus";

// -- IPC Imports --
import { keptBackupsList } from "../../../lib/ipc";

// -- Type Imports --
import type { KeptBackup } from "../../../types";

/** The kept backups: `undefined` while the read is in flight, `null` when it failed. */
export function useKeptBackupsStatus(): KeptBackup[] | null | undefined {
  const refresh = useWriteRefresh();
  const [kept, setKept] = useState<KeptBackup[] | null | undefined>(undefined);

  useEffect(() => {
    let live = true;
    keptBackupsList().then(
      (v) => live && setKept(v),
      () => live && setKept(null),
    );
    return () => {
      live = false;
    };
  }, [refresh]);

  return kept;
}
