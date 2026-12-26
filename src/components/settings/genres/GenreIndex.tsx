// -- Framework Imports --
import type { KeyboardEvent, ReactNode } from "react";

// -- Component Imports --
import { GenreIndexRow } from "./GenreIndexRow";
import { StepsRail } from "./StepsRail";

// -- Utils Imports --
import { formatCount } from "../../../lib/format";

// -- i18n Imports --
import { useT } from "../../../i18n";

// -- Type Imports --
import type { GenreSort, IndexStep } from "../../../state/genres/genreIndex";
import type { GenreRow } from "../../../types";

// -- Style Imports --
import styles from "./GenreIndex.module.css";

/**
 * The genres in order. `steps` cuts a long list at its marks; a search or a small library shows `rows`
 * alone. The list is one tab stop and the arrows walk it, opening each genre on the way.
 */
export function GenreIndex({
  rows,
  steps,
  sort,
  openId,
  onOpen,
  onJump,
  foundLine,
  small,
  foot,
}: {
  rows: GenreRow[];
  steps: IndexStep[] | null;
  sort: GenreSort;
  openId: number;
  onOpen: (id: number) => void;
  onJump: (mark: string) => void;
  /** Says how many genres a search found. */
  foundLine: boolean;
  small: boolean;
  /** Adds a genre, under the last row. */
  foot: ReactNode;
}) {
  const t = useT();
  const tabStop = rows.some((g) => g.id === openId) ? openId : rows[0]?.id;

  const onKeyDown = (e: KeyboardEvent<HTMLDivElement>) => {
    const step = e.key === "ArrowDown" ? 1 : e.key === "ArrowUp" ? -1 : 0;
    const id = Number((e.target as HTMLElement).dataset.genre);
    const next = step && id ? rows[rows.findIndex((g) => g.id === id) + step] : undefined;
    if (!next) return;
    e.preventDefault();
    e.currentTarget.querySelector<HTMLElement>(`[data-genre="${next.id}"]`)?.focus({ preventScroll: true });
    onOpen(next.id);
  };

  const row = (g: GenreRow) => (
    <GenreIndexRow
      key={g.id}
      id={g.id}
      name={g.name}
      count={g.track_count}
      current={g.id === openId}
      tabStop={g.id === tabStop}
      onOpen={onOpen}
    />
  );

  return (
    <div className={small ? `${styles.index} ${styles.small}` : styles.index}>
      {foundLine && rows.length > 0 ? (
        <p className={styles.found}>{t((d) => d.genres.found, { n: rows.length })}</p>
      ) : null}
      <div className={styles.wrap}>
        <div className={styles.list}>
          <div onKeyDown={onKeyDown}>
            {steps
              ? steps.map((step) => (
                  <div key={step.mark}>
                    <p className={styles.mark} data-mark={step.mark}>
                      {step.mark}
                      <span>{formatCount(step.genres.length)}</span>
                    </p>
                    {step.genres.map(row)}
                  </div>
                ))
              : rows.map(row)}
          </div>
          {rows.length === 0 ? <p className={styles.none}>{t((d) => d.genres.noMatch)}</p> : null}
          {foot}
        </div>
        {steps ? <StepsRail sort={sort} present={new Set(steps.map((s) => s.mark))} onJump={onJump} /> : null}
      </div>
    </div>
  );
}
