// -- Framework Imports --
import { useEffect, useState } from "react";

// -- State Imports --
import { useOfflineRoots, useRoots } from "../../state/store";

// -- IPC Imports --
import { destinationPresent } from "../../lib/ipc";

// -- Utils Imports --
import { parentDir } from "../../lib/splice";

// -- Local Imports --
import { PROBE_TIMEOUT_MS, classifyOpenFailure, needsProbe, settleWithin } from "./openFailure";
import type { OpenFailure } from "./openFailure";
import type { EditorFile } from "./useEditorSource";

/**
 * The cause of a failed first read, or null before one. It reads as unreadable at once while the parent
 * folder is probed, and turns gone if the probe answers absent. The probe runs only when the library does
 * not already say why, once per failed open; one that errors or runs past the timeout reads as present.
 */
export function useOpenFailure(file: EditorFile, failed: boolean): OpenFailure | null {
  const roots = useRoots();
  const offlineRootIds = useOfflineRoots();
  const [probe, setProbe] = useState<{ path: string; present: boolean } | null>(null);
  const input = { track: file.track ?? null, path: file.path, roots, offlineRootIds };
  const probing = failed && needsProbe(input);

  useEffect(() => {
    if (!probing) return;
    let alive = true;
    const path = file.path;
    settleWithin(destinationPresent(parentDir(path)), PROBE_TIMEOUT_MS, true).then((present) => {
        if (alive) setProbe({ path, present });
      });
    return () => {
      alive = false;
    };
  }, [probing, file.path]);

  if (!failed) return null;
  if (!probing) return classifyOpenFailure({ ...input, parentPresent: null });
  const answered = probe && probe.path === file.path ? probe.present : null;
  return classifyOpenFailure({ ...input, parentPresent: answered });
}
