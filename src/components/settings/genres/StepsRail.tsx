// -- Utils Imports --
import { marksOf } from "../../../state/genres/genreIndex";

// -- i18n Imports --
import { useT } from "../../../i18n";

// -- Type Imports --
import type { GenreSort } from "../../../state/genres/genreIndex";

// -- Style Imports --
import styles from "./StepsRail.module.css";

/**
 * Jumps through the index by track count or by letter. A step with no genre stays in place, dimmed. The
 * scroll hook marks the step in view.
 */
export function StepsRail({
  sort,
  present,
  onJump,
}: {
  sort: GenreSort;
  present: Set<string>;
  onJump: (mark: string) => void;
}) {
  const t = useT();
  return (
    <nav className={sort === "tracks" ? `${styles.rail} ${styles.wide}` : styles.rail} aria-label={t((d) => d.genres.sortBy)}>
      {marksOf(sort).map((mark) => (
        <button key={mark} type="button" data-step={mark} disabled={!present.has(mark)} onClick={() => onJump(mark)}>
          {mark}
        </button>
      ))}
    </nav>
  );
}
