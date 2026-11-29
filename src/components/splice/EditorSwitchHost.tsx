// -- Framework Imports --
import type { ReactNode } from "react";

// -- Component Imports --
import { ConfirmDialog } from "../common/ConfirmDialog/ConfirmDialog";

// -- State Imports --
import { useTrack } from "../../state/store";
import {
  editorGuard,
  sameSource,
  usePendingSwitch,
  useSwitchBlocked,
} from "../../state/trackEditor/editorGuard";
import { discardTitle, sourceName, switchPrompt } from "../../state/trackEditor/switchCopy";
// Mirrors the unsaved edit to the quit guard, in the main window only.
import "../../state/trackEditor/unsavedEdit";

// -- Type Imports --
import type { EditorSource } from "../../state/shell/store";
import type { SwitchTarget } from "../../state/trackEditor/switchCopy";

// -- i18n Imports --
import { useT } from "../../i18n";

/** The track id a source names, or -1 for a file outside the library. */
function trackIdOf(source: EditorSource | null): number {
  return source?.kind === "track" ? source.trackId : -1;
}

/**
 * The editor guard's dialogs: the discard ask over an unsaved edit, and the notice when a write blocks
 * the change. Mounted once in the shell, since a row menu can ask while the workbench is hidden on
 * another destination.
 */
export function EditorSwitchHost() {
  const t = useT();
  const pending = usePendingSwitch();
  const blocked = useSwitchBlocked();
  const next = pending?.request.kind === "open" ? pending.request : null;
  const fromTrack = useTrack(trackIdOf(pending?.from.source ?? null));
  const nextTrack = useTrack(trackIdOf(next?.source ?? null));

  let discard: ReactNode = null;
  if (pending && next) {
    const target: SwitchTarget = sameSource(next.source, pending.from.source)
      ? { kind: "sameFile", verb: next.verb }
      : { kind: "other", name: sourceName(next.source, nextTrack) };
    discard = (
      <ConfirmDialog
        open
        title={discardTitle(t, pending.edit)}
        prompt={switchPrompt(t, pending.edit, sourceName(pending.from.source, fromTrack), target)}
        confirmLabel={t((d) => d.splice.switch.discardAndOpen)}
        cancelLabel={t((d) => d.splice.keepEditing)}
        onConfirm={editorGuard.confirmSwitch}
        onClose={editorGuard.cancelSwitch}
        destructive
      />
    );
  } else if (pending) {
    discard = (
      <ConfirmDialog
        open
        prompt={discardTitle(t, pending.edit)}
        confirmLabel={t((d) => d.splice.discard)}
        cancelLabel={t((d) => d.splice.keepEditing)}
        onConfirm={editorGuard.confirmSwitch}
        onClose={editorGuard.cancelSwitch}
        destructive
      />
    );
  }

  // A blocked Back names the session's own write; a write it did not start gets the busy line alone.
  let runTitle: string | undefined;
  if (blocked?.request === "close" && blocked.run === "split") runTitle = t((d) => d.splice.switch.runningSplit);
  else if (blocked?.request === "close" && blocked.run === "trim") runTitle = t((d) => d.splice.switch.runningTrim);
  else if (blocked?.request === "close" && blocked.run === "replace") runTitle = t((d) => d.fileWrites.trim.runningTitle);
  return (
    <>
      {discard}
      <ConfirmDialog
        open={blocked != null}
        title={runTitle}
        prompt={
          blocked?.request === "close"
            ? t((d) => d.fileWrites.busy)
            : t((d) => d.splice.picker.writeRunning)
        }
        confirmLabel={t((d) => d.common.dismiss)}
        cancelLabel={t((d) => d.common.dismiss)}
        onConfirm={() => {}}
        onClose={editorGuard.dismissBlocked}
        hideCancel
      />
    </>
  );
}
