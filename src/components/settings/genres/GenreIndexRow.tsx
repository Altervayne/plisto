// -- Framework Imports --
import { memo } from "react";

// -- Utils Imports --
import { formatCount } from "../../../lib/format";

// -- Style Imports --
import styles from "./GenreIndex.module.css";

/** One genre of the index: its name whole and its count. Memoized, since a library holds hundreds. */
export const GenreIndexRow = memo(function GenreIndexRow({
  id,
  name,
  count,
  current,
  tabStop,
  onOpen,
}: {
  id: number;
  name: string;
  count: number;
  current: boolean;
  tabStop: boolean;
  onOpen: (id: number) => void;
}) {
  return (
    <button
      type="button"
      className={styles.row}
      data-genre={id}
      aria-current={current ? "true" : undefined}
      tabIndex={tabStop ? 0 : -1}
      onClick={() => onOpen(id)}
    >
      <span className={styles.name}>{name}</span>
      <span className={styles.count}>{formatCount(count)}</span>
    </button>
  );
});
