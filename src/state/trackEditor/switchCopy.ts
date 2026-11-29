/*
 * The wording of the editor's discard dialogs, built from the dictionary. Pure, so a test can run every
 * edit kind through both locales. A switch reads: what was edited, what the open drops, and that the
 * file itself is not changed.
 */

// -- Utils Imports --
import { sourceStem } from "../../lib/crop";

// -- Type Imports --
import type { Translate } from "../../i18n";
import type { EditorSource, ToolSession } from "../shell/store";
import type { EditorEdit } from "./editorGuard";

/** The track fields a name reads from. */
interface NamedTrack {
  title_edit: string | null;
  raw_title: string | null;
  filename: string;
}

/** What the switch opens: another file by name, or the same file with the other verb. */
export type SwitchTarget = { kind: "other"; name: string } | { kind: "sameFile"; verb: ToolSession["verb"] };

/** The name a dialog gives a source: the track's display title, else the filename stem. */
export function sourceName(source: EditorSource, track: NamedTrack | null | undefined): string {
  if (track) return track.title_edit ?? track.raw_title ?? sourceStem(track.filename);
  return source.kind === "file" ? sourceStem(source.path) : "";
}

/** The dialog title, by what the edit would lose. */
export function discardTitle(t: Translate, edit: EditorEdit): string {
  return edit.kind === "cuts" ? t((d) => d.splice.discardConfirm) : t((d) => d.splice.switch.trimTitle);
}

/** The sentence naming the edit in `title`. */
function editLine(t: Translate, edit: EditorEdit, title: string): string {
  if (edit.kind === "cuts") {
    return edit.handCuts > 0
      ? t((d) => d.splice.switch.editCuts, { n: edit.handCuts, title })
      : t((d) => d.splice.switch.editCutsTouched, { title });
  }
  return edit.barsMoved
    ? t((d) => d.splice.switch.editBars, { title })
    : t((d) => d.splice.switch.editTrimSettings, { title });
}

/** The sentence saying what the open drops. Only a single hand cut reads as one thing. */
function dropLine(t: Translate, edit: EditorEdit, target: SwitchTarget): string {
  const n = edit.kind === "cuts" && edit.handCuts > 0 ? edit.handCuts : 2;
  if (target.kind === "other") return t((d) => d.splice.switch.dropForOther, { n, next: target.name });
  return target.verb === "trim"
    ? t((d) => d.splice.switch.dropForTrim, { n })
    : t((d) => d.splice.switch.dropForSplit);
}

/** The switch dialog's body: the edit, what the open drops, and that the file is untouched. */
export function switchPrompt(t: Translate, edit: EditorEdit, title: string, target: SwitchTarget): string {
  return [editLine(t, edit, title), dropLine(t, edit, target), t((d) => d.splice.switch.fileUnchanged)].join(" ");
}
