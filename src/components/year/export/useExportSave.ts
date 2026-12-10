/*
 * Saving the year image: the system Save dialog, the full-size render, and the write through the backend,
 * which refuses a folder inside the music library. The state drives the sheet's saved row.
 */

// -- Framework Imports --
import { useCallback, useState } from "react";

// -- IPC Imports --
import { pickImageSavePath } from "../../../lib/dialog";
import { saveYearImage } from "../../../lib/ipc";

// -- Local Imports --
import { saveErrorCode } from "./saveOutcome";

// -- Type Imports --
import type { SaveErrorCode } from "./saveOutcome";

export type SaveState =
  | { kind: "idle" }
  | { kind: "saving" }
  | { kind: "saved"; path: string }
  | { kind: "failed"; code: SaveErrorCode };

/** The save action and where it stands. `reset` returns to idle, as after a change to the image. */
export function useExportSave(): {
  state: SaveState;
  save: (fileName: string, render: () => Promise<Uint8Array>) => Promise<void>;
  reset: () => void;
} {
  const [state, setState] = useState<SaveState>({ kind: "idle" });

  const save = useCallback(async (fileName: string, render: () => Promise<Uint8Array>) => {
    const path = await pickImageSavePath(fileName);
    if (!path) return;
    setState({ kind: "saving" });
    try {
      await saveYearImage(path, await render());
      setState({ kind: "saved", path });
    } catch (error) {
      setState({ kind: "failed", code: saveErrorCode(error) });
    }
  }, []);

  const reset = useCallback(() => setState({ kind: "idle" }), []);

  return { state, save, reset };
}
