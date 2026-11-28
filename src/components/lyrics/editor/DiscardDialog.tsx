// -- Framework Imports --
import { useRef } from "react";

// -- Component Imports --
import { ConfirmDialog } from "../../common/ConfirmDialog/ConfirmDialog";

// -- i18n Imports --
import { useT } from "../../../i18n";

/**
 * "Discard changes?" for a dirty draft, asked before any way off it: another track, leaving Lyrics,
 * Escape, a re-read. Keep editing is the default; Discard drops the edits and carries on. `onKeep` runs
 * only for Keep editing, Escape or the backdrop, never after Discard.
 */
export function DiscardDialog({
  open,
  title,
  onDiscard,
  onKeep,
}: {
  open: boolean;
  title: string;
  onDiscard: () => void;
  onKeep: () => void;
}) {
  const t = useT();
  // The shared dialog closes after its confirm too; this tells that close from a Keep.
  const discarded = useRef(false);
  return (
    <ConfirmDialog
      open={open}
      title={t((d) => d.lyricsEditor.discardTitle, { title })}
      prompt={t((d) => d.lyricsEditor.discardText)}
      confirmLabel={t((d) => d.lyricsEditor.discard)}
      cancelLabel={t((d) => d.lyricsEditor.keepEditing)}
      destructive
      onConfirm={() => {
        discarded.current = true;
        onDiscard();
      }}
      onClose={() => {
        if (!discarded.current) onKeep();
        discarded.current = false;
      }}
    />
  );
}
