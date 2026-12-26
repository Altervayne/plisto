// -- Library Imports --
import { TriangleAlert } from "lucide-react";

// -- Style Imports --
import styles from "./musicFiles/MusicFilesSection.module.css";

/** The warning under a switch that writes to music files: always on screen, never behind a confirm. */
export function WriteNote({ text }: { text: string }) {
  return (
    <div className={styles.note}>
      <TriangleAlert className={styles.noteIcon} size={15} strokeWidth={1.8} aria-hidden="true" />
      <span>{text}</span>
    </div>
  );
}
