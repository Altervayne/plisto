// -- Framework Imports --
import { useEffect, useState } from "react";

// -- Library Imports --
import { listen } from "@tauri-apps/api/event";

// -- Component Imports --
import { ConfirmDialog } from "../common/ConfirmDialog/ConfirmDialog";

// -- IPC Imports --
import { confirmQuit } from "../../lib/ipc";

// -- Local Imports --
import { joinJobSubjects } from "./quitPrompt";

// -- i18n Imports --
import { useT } from "../../i18n";

// -- Type Imports --
import type { Dict } from "../../i18n/en";
import type { Translate } from "../../i18n";

/** The backend's keys for unsaved edits, which are not jobs: lyrics, then the Track Editor's cuts or trim. */
const UNSAVED_KEYS = ["lyrics", "cuts", "trim"];

/** Maps a running-job key from the backend to its display name; an unknown key falls back to itself. */
export function jobName(key: string, t: Translate): string {
  switch (key) {
    case "scan":
      return t((d: Dict) => d.quitGuard.jobScan);
    case "export":
      return t((d: Dict) => d.quitGuard.jobExport);
    case "splice":
      return t((d: Dict) => d.quitGuard.jobSplice);
    case "playlist_export":
      return t((d: Dict) => d.quitGuard.jobPlaylistExport);
    case "file_write":
      return t((d: Dict) => d.quitGuard.jobFileWrite);
    default:
      return key;
  }
}

/**
 * The quit prompt for the backend's keys: the running jobs in one sentence, then each unsaved edit in its
 * own.
 */
export function quitPrompt(keys: string[], t: Translate): string {
  const jobs = keys.filter((key) => !UNSAVED_KEYS.includes(key));
  const parts: string[] = [];
  if (jobs.length > 0) {
    const subject = joinJobSubjects(
      jobs.map((key) => jobName(key, t)),
      t((d: Dict) => d.quitGuard.and),
    );
    parts.push(t((d: Dict) => d.quitGuard.running, { n: jobs.length, subject }));
  }
  if (keys.includes("lyrics")) parts.push(t((d: Dict) => d.quitGuard.unsavedLyrics));
  if (keys.includes("cuts")) parts.push(t((d: Dict) => d.quitGuard.unsavedCuts));
  if (keys.includes("trim")) parts.push(t((d: Dict) => d.quitGuard.unsavedTrim));
  return parts.join(" ");
}

/** The stay button: "Keep editing" when only unsaved edits hold the quit, else "Keep running". */
export function stayLabel(keys: string[], t: Translate): string {
  const editsOnly = keys.length > 0 && keys.every((key) => UNSAVED_KEYS.includes(key));
  return editsOnly ? t((d: Dict) => d.quitGuard.keepEditing) : t((d: Dict) => d.quitGuard.keepRunning);
}

/**
 * The quit-guard dialog: listens for `app:confirm-quit`, which the backend emits when a close or a
 * Quit lands while a work-losing job runs or edits are unsaved. It names them and offers "Quit anyway"
 * (which cancels the jobs and exits) or a way to stay: "Keep running", or "Keep editing" when only
 * unsaved edits are at stake. Mounted once app-wide so it catches the event on any
 * screen - a scan can be running before the library even opens. A re-emit while it is already open is
 * ignored, so a second Quit never stacks a second dialog.
 */
export function ConfirmQuitDialog() {
  const t = useT();
  const [jobs, setJobs] = useState<string[] | null>(null);

  useEffect(() => {
    let unlisten: (() => void) | undefined;
    void listen<string[]>("app:confirm-quit", (event) => {
      // Keep the first set while the dialog is open, so a re-emit does not replace or restack it.
      setJobs((prev) => prev ?? event.payload);
    }).then((fn) => {
      unlisten = fn;
    });
    return () => unlisten?.();
  }, []);

  if (jobs == null) return null;

  return (
    <ConfirmDialog
      open
      prompt={quitPrompt(jobs, t)}
      confirmLabel={t((d) => d.quitGuard.quitAnyway)}
      cancelLabel={stayLabel(jobs, t)}
      onConfirm={() => void confirmQuit().catch(() => {})}
      onClose={() => setJobs(null)}
      destructive
    />
  );
}
