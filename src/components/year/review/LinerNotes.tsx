// -- Component Imports --
import { NoteRow } from "./NoteRow";

// -- Type Imports --
import type { NoteView } from "./noteText";

// -- Style Imports --
import styles from "./LinerNotes.module.css";

/** Side A of the page: the side's label over the liner notes, numbered in order, quiet notes unnumbered. */
export function LinerNotes({ label, notes }: { label: string; notes: readonly NoteView[] }) {
  if (notes.length === 0) return null;
  let counted = 0;
  return (
    <>
      <span className={styles.side}>{label}</span>
      <div role="list">
        {notes.map((note) => {
          const no = note.quiet ? null : ++counted;
          return (
            <div role="listitem" key={note.key}>
              <NoteRow note={note} no={no} />
            </div>
          );
        })}
      </div>
    </>
  );
}
