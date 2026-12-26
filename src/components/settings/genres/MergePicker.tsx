// -- Framework Imports --
import { useId, useMemo, useState } from "react";
import type { KeyboardEvent } from "react";

// -- Component Imports --
import { QuietButton } from "../../common/QuietButton";
import { SearchField } from "../../common/SearchField";

// -- State Imports --
import { pickerSections } from "../../../state/genres/closeTo";

// -- Utils Imports --
import { formatCount } from "../../../lib/format";

// -- i18n Imports --
import { useT } from "../../../i18n";

// -- Type Imports --
import type { GenreRow } from "../../../types";

// -- Style Imports --
import styles from "./GenrePanels.module.css";

/**
 * Picks the genre another one merges into: close names, then the most used, or what the field finds. The
 * list is short enough to need no scroller; the arrows move in it while the field keeps the focus.
 */
export function MergePicker({
  genre,
  genres,
  onPick,
  onCancel,
}: {
  genre: GenreRow;
  genres: GenreRow[];
  onPick: (id: number) => void;
  onCancel: () => void;
}) {
  const t = useT();
  const id = useId();
  const [query, setQuery] = useState("");
  const [at, setAt] = useState(0);
  const sections = useMemo(() => pickerSections(genre.id, genres, query), [genre.id, genres, query]);
  const options = sections.flatMap((s) => s.genres);
  const [before, after] = t((d) => d.genres.mergeTitle).split("{name}");

  const onKeyDown = (e: KeyboardEvent<HTMLDivElement>) => {
    if (options.length === 0 || !["ArrowDown", "ArrowUp", "Enter"].includes(e.key)) return;
    e.preventDefault();
    if (e.key === "Enter") onPick(options[at].id);
    else setAt((at + (e.key === "ArrowDown" ? 1 : -1) + options.length) % options.length);
  };

  return (
    <div className={styles.panel} data-panel="">
      <div className={styles.head}>
        <p className={styles.sentence}>
          {before}
          <b>{genre.name}</b>
          {after}
        </p>
        <QuietButton onClick={onCancel}>{t((d) => d.common.cancel)}</QuietButton>
      </div>
      <div className={styles.target} onKeyDown={onKeyDown}>
        <SearchField
          value={query}
          onChange={(next) => {
            setQuery(next);
            setAt(0);
          }}
          placeholder={t((d) => d.genres.target)}
        />
      </div>
      <div role="listbox" aria-label={t((d) => d.genres.target)}>
        {sections.map((section) => (
          <div key={section.kind} role="group" aria-labelledby={`${id}-${section.kind}`}>
            {section.kind === "found" ? null : (
              <p className={styles.label} id={`${id}-${section.kind}`}>
                {section.kind === "close" ? t((d) => d.genres.close) : t((d) => d.genres.most)}
              </p>
            )}
            {section.genres.map((g) => (
              <button
                key={g.id}
                type="button"
                role="option"
                aria-selected={options[at] === g}
                className={styles.option}
                onClick={() => onPick(g.id)}
              >
                <span className={styles.name}>{g.name}</span>
                <span className={styles.count}>{formatCount(g.track_count)}</span>
              </button>
            ))}
          </div>
        ))}
        {options.length === 0 ? <p className={styles.none}>{t((d) => d.genres.noMatch)}</p> : null}
      </div>
    </div>
  );
}
