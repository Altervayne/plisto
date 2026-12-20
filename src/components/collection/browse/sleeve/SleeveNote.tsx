// -- Framework Imports --
import { useEffect, useRef, useState } from "react";
import type { KeyboardEvent } from "react";

// -- Icon Imports --
import { Pencil } from "lucide-react";

// -- Component Imports --
import { QuietButton } from "../../../common/QuietButton";

// -- State Imports --
import { loadAlbumNote, saveAlbumNote, useAlbumNote } from "../../../../state/collection/albumNotes";

// -- Utils Imports --
import { clampNote, noteBody, noteDirty } from "./noteDraft";

// -- i18n Imports --
import { useT } from "../../../../i18n";

// -- Style Imports --
import styles from "./SleeveNote.module.css";

/**
 * The album's note at the foot of the sleeve's right page: a ghost chip when there is none, a field with
 * an accent underline while writing, the text with a hairline bar and Edit once saved. The note is read
 * each time the sleeve opens; a failed read offers Try again and never shows the chip, so an existing
 * note is not written over blind. A blank save clears the note. Keys typed in the field stay in it, so
 * they never reach the shelf or close the sleeve; Escape cancels the edit.
 */
export function SleeveNote({ albumId, open }: { albumId: number; open: boolean }) {
  const t = useT();
  const read = useAlbumNote(albumId);
  const [writing, setWriting] = useState(false);
  const [draft, setDraft] = useState("");
  const [saving, setSaving] = useState(false);
  const [saveFailed, setSaveFailed] = useState(false);
  const entry = useRef<HTMLButtonElement | null>(null);
  const wasWriting = useRef(false);

  useEffect(() => {
    if (open) void loadAlbumNote(albumId);
  }, [open, albumId]);

  // Leaving the field hands focus to the chip or Edit, so the sleeve's own keys keep working.
  useEffect(() => {
    if (wasWriting.current && !writing) entry.current?.focus({ preventScroll: true });
    wasWriting.current = writing;
  }, [writing]);

  if (read.state === "pending") return <div className={styles.note} aria-busy="true" />;
  if (read.state === "failed") {
    return (
      <div className={styles.note}>
        <div className={styles.failed}>
          <span>{t((d) => d.comfort.note.readFailed)}</span>
          <QuietButton onClick={() => void loadAlbumNote(albumId)}>{t((d) => d.comfort.note.tryAgain)}</QuietButton>
        </div>
      </div>
    );
  }

  const stored = read.note?.body ?? null;
  const begin = () => {
    setDraft(stored ?? "");
    setSaveFailed(false);
    setWriting(true);
  };
  const cancel = () => {
    setWriting(false);
    setSaveFailed(false);
  };
  const save = async () => {
    if (saving) return;
    if (!noteDirty(draft, stored)) {
      cancel();
      return;
    }
    setSaving(true);
    const done = await saveAlbumNote(albumId, noteBody(draft));
    setSaving(false);
    if (done) cancel();
    else setSaveFailed(true);
  };
  const onKeyDown = (event: KeyboardEvent<HTMLTextAreaElement>) => {
    event.stopPropagation();
    if (event.key === "Escape") {
      event.preventDefault();
      cancel();
    } else if (event.key === "Enter" && (event.ctrlKey || event.metaKey)) {
      event.preventDefault();
      void save();
    }
  };

  if (writing) {
    return (
      <div className={styles.note}>
        <textarea
          className={styles.field}
          value={draft}
          rows={2}
          autoFocus
          spellCheck={false}
          aria-label={t((d) => d.comfort.note.label)}
          onChange={(event) => setDraft(clampNote(event.target.value))}
          onKeyDown={onKeyDown}
        />
        <div className={styles.acts}>
          <button type="button" className={styles.save} disabled={saving} onClick={() => void save()}>
            {t((d) => d.comfort.note.save)}
          </button>
          <button type="button" className={styles.cancel} disabled={saving} onClick={cancel}>
            {t((d) => d.comfort.note.cancel)}
          </button>
          <span className={saveFailed ? styles.hintFailed : styles.hint} role={saveFailed ? "alert" : undefined}>
            {t((d) => (saveFailed ? d.comfort.note.saveFailed : d.comfort.note.staysHere))}
          </span>
        </div>
      </div>
    );
  }

  if (stored !== null) {
    return (
      <div className={styles.note}>
        <div className={styles.shown}>
          <p>{stored}</p>
          <button type="button" className={styles.edit} ref={entry} onClick={begin}>
            {t((d) => d.comfort.note.edit)}
          </button>
        </div>
      </div>
    );
  }

  return (
    <div className={styles.note}>
      <button type="button" className={styles.add} ref={entry} onClick={begin}>
        <Pencil size={14} strokeWidth={2} aria-hidden="true" />
        {t((d) => d.comfort.note.addNote)}
      </button>
    </div>
  );
}
