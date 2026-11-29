// -- Framework Imports --
import type { ReactNode } from "react";

// -- Style Imports --
import styles from "./CardMeta.module.css";

/**
 * The text block below a tile: a title, a secondary line, and a quieter sub line. Takes ready
 * strings and renders the secondary and sub lines only when they carry text, so an untitled or
 * single-line card stays clean. `mark` sits at the end of the title line.
 */
export function CardMeta({
  title,
  secondary,
  sub,
  mark,
}: {
  title: string;
  secondary?: string;
  sub?: string;
  mark?: ReactNode;
}) {
  return (
    <div className={styles.meta}>
      {mark ? (
        <span className={styles.titleLine}>
          <span className={styles.title}>{title}</span>
          {mark}
        </span>
      ) : (
        <span className={styles.title}>{title}</span>
      )}
      {secondary ? <span className={styles.secondary}>{secondary}</span> : null}
      {sub ? <span className={styles.sub}>{sub}</span> : null}
    </div>
  );
}
