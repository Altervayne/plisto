// -- Framework Imports --
import type { CSSProperties, MouseEvent } from "react";

// -- Component Imports --
import { Tooltip } from "../common/Tooltip/Tooltip";
import { ContextMenu, useContextMenu } from "../common/ContextMenu";
import { HeartButton } from "../rating/HeartButton";
import { RatingCell } from "../rating/RatingCell";
import { globalSelection, rowRatingKeyHandler } from "../rating/rowRatingKeyHandler";

// -- Icon Imports --
import { Play } from "lucide-react";

// -- Utils Imports --
import { trackColumns } from "./trackColumns";
import { EMPTY_HISTORY, EMPTY_INDEX } from "./trackFacets";
import type { TrackColumn } from "./trackColumns";

// -- Type Imports --
import type { MenuEntry } from "../common/ContextMenu";
import type { AlbumRow, HistoryStat, TrackRow as TrackRowData } from "../../types";
import type { Locale } from "../../i18n/types";

// -- i18n Imports --
import { useLocale, useT } from "../../i18n";

// -- Style Imports --
import styles from "./TrackRow.module.css";

/** How a selection click was modified: shift extends a range, meta/ctrl toggles one. */
export interface SelectModifiers {
  shift: boolean;
  meta: boolean;
}

/** Resolves a cell to its display string, folding an absent tag to a deliberate dash. A resolved column
 *  reads its effective value through the column's resolver, joining the album and play-log indexes where
 *  they apply; a plain column reads its own raw field. */
function cellText(
  col: TrackColumn,
  track: TrackRowData,
  index: Map<number, AlbumRow>,
  history: Map<number, HistoryStat>,
  locale: Locale,
): string {
  const raw = col.resolve ? col.resolve(track, index, history) : track[col.id as keyof TrackRowData];
  if (col.format) return col.format(raw, locale);
  if (raw == null || raw === "") return "-";
  return String(raw);
}

/** Composes the cell class from the column's ink, alignment, and face; a dash always reads quiet. */
function cellClass(col: TrackColumn, empty: boolean): string {
  const parts = [styles.cell, styles[col.ink], styles[col.align]];
  if (col.mono) parts.push(styles.mono);
  if (col.tabular) parts.push(styles.tabular);
  if (col.upper) parts.push(styles.upper);
  if (empty) parts.push(styles.empty);
  return parts.join(" ");
}

/**
 * One virtualized track row, positioned by the caller. Dumb: it renders cells from the column model and
 * reports a click. The row body opens the read-only peek; the leading checkbox is a separate target that
 * toggles selection. The checkbox dissolves until the row is hovered or a selection is active. Hover and
 * the active peek show as a soft veil; a selected row carries a steadier one. The row is a labelled
 * group rather than a button, since it holds controls of its own; Enter or Space on the row opens the peek.
 *
 * `buildMenu` arms the right-click menu, opening the shared menu at the pointer with the entries it
 * returns. `onPlay` arms the number cell as a hover play affordance: the number swaps to an accent
 * triangle on hover, playing the track through the caller's queue; a gone source greys it inert, with the
 * reason on hover. Without either the row keeps its plain form.
 */
export function TrackRow({
  track,
  columns = trackColumns,
  albumIndex = EMPTY_INDEX,
  historyIndex = EMPTY_HISTORY,
  active,
  selected,
  selecting,
  style,
  onSelect,
  onToggle,
  onPlay,
  buildMenu,
}: {
  track: TrackRowData;
  columns?: TrackColumn[];
  // The track-to-album join, so a member's album, album-artist, and year cells read the container's
  // fields; the file browser leaves it at the empty default for loose edit-over-raw.
  albumIndex?: Map<number, AlbumRow>;
  // The play-log stat join, so the History last-played and plays cells read their track's aggregate;
  // every other grid leaves it at the empty default and never shows those columns.
  historyIndex?: Map<number, HistoryStat>;
  active: boolean;
  selected: boolean;
  selecting: boolean;
  style: CSSProperties;
  onSelect: (track: TrackRowData) => void;
  onToggle: (trackId: number, modifiers: SelectModifiers) => void;
  onPlay?: (track: TrackRowData) => void;
  buildMenu?: (track: TrackRowData) => MenuEntry[];
}) {
  const t = useT();
  const locale = useLocale();
  const menu = useContextMenu();
  const ratingKeys = rowRatingKeyHandler(track.id, { getSelection: globalSelection });

  // The source is gone: the triangle greys and the click is dead, with the reason carried on hover. The
  // stars and the heart go inert with the same reason.
  const playable = track.missing_at == null;
  const playReason = t((d) => d.player.fileMissing);
  const rateReason = playable ? undefined : playReason;

  const toggle = (e: MouseEvent) => {
    // Keep the peek from opening: the checkbox owns this click.
    e.stopPropagation();
    onToggle(track.id, { shift: e.shiftKey, meta: e.metaKey || e.ctrlKey });
  };

  const rowClass = [styles.row, active ? styles.active : "", selected ? styles.selected : "", selecting ? styles.selecting : ""]
    .filter(Boolean)
    .join(" ");

  return (
    <div
      className={rowClass}
      style={style}
      data-missing={track.missing_at != null ? "" : undefined}
      data-rating-host=""
      role="group"
      tabIndex={0}
      aria-label={track.raw_title ?? track.filename}
      onClick={() => onSelect(track)}
      onContextMenu={buildMenu ? menu.onContextMenu : undefined}
      onKeyDown={(e) => {
        ratingKeys(e);
        // Only the row itself opens the peek; a key on one of its controls stays with that control.
        if (e.target !== e.currentTarget) return;
        if (e.key === "Enter" || e.key === " ") {
          e.preventDefault();
          onSelect(track);
        }
      }}
    >
      <button
        type="button"
        className={styles.check}
        role="checkbox"
        aria-checked={selected}
        aria-label={selected ? t((d) => d.tracks.deselectTrack) : t((d) => d.tracks.selectTrack)}
        onClick={toggle}
      >
        <span className={styles.tick} aria-hidden="true" />
      </button>

      {columns.map((col) => {
        const text = cellText(col, track, albumIndex, historyIndex, locale);
        const empty = text === "-";

        // The play triangle, armed only when the caller passes onPlay. A gone source greys it inert with
        // its reason on hover.
        const glyph = onPlay ? (
          <span
            className={playable ? styles.play : `${styles.play} ${styles.playOff}`}
            aria-hidden="true"
            onClick={(e) => {
              e.stopPropagation();
              if (playable) onPlay(track);
            }}
          >
            <Play size={12} strokeWidth={2} fill="currentColor" />
          </span>
        ) : null;
        const armedGlyph =
          glyph == null || playable ? glyph : <Tooltip label={playReason}>{glyph}</Tooltip>;

        // The lead gutter carries the hover play triangle alone: blank at rest, no value beneath it.
        if (col.affordance) {
          return (
            <span key={col.id} className={`${cellClass(col, true)} ${styles.numCell}`}>
              {armedGlyph}
            </span>
          );
        }

        // The number column doubles as the play affordance: the number sits in normal flow, the accent
        // triangle overlays its right text edge so the hover swap never reflows the digits.
        if (col.id === "raw_track_no" && glyph) {
          return (
            <span key={col.id} className={`${cellClass(col, empty)} ${styles.numCell}`}>
              <span className={styles.no}>{text}</span>
              {armedGlyph}
            </span>
          );
        }

        if (col.cell === "rating") {
          return <RatingCell key={col.id} trackId={track.id} disabledReason={rateReason} />;
        }

        // The title cell carries the gone tag, a warn-tinted word beside the title when the source file is
        // off disk, and the heart over its trailing end. The title truncates on its own inner span.
        if (col.id === "raw_title") {
          const titleText = <span className={styles.titleText}>{text}</span>;
          return (
            <span key={col.id} className={`${cellClass(col, empty)} ${styles.titleCell}`}>
              {empty ? titleText : <Tooltip label={text}>{titleText}</Tooltip>}
              {playable ? null : <span className={styles.goneTag}>{t((d) => d.tracks.goneTag)}</span>}
              <HeartButton trackId={track.id} reveal disabledReason={rateReason} className={styles.heart} />
            </span>
          );
        }

        const cell = (
          <span key={col.id} className={cellClass(col, empty)}>
            {text}
          </span>
        );
        // A dash is a deliberate absence, not a truncation, so it earns no tooltip.
        return empty ? (
          cell
        ) : (
          <Tooltip key={col.id} label={text}>
            {cell}
          </Tooltip>
        );
      })}

      {buildMenu ? (
        <ContextMenu
          open={menu.open}
          x={menu.x}
          y={menu.y}
          onClose={menu.close}
          items={buildMenu(track)}
          ariaLabel={track.raw_title ?? track.filename}
        />
      ) : null}
    </div>
  );
}
