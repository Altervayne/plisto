// -- Library Imports --
import { useSortable } from "@dnd-kit/sortable";
import { CSS } from "@dnd-kit/utilities";

// -- Component Imports --
import { Tooltip } from "../common/Tooltip/Tooltip";
import { ContextMenu, useContextMenu } from "../common/ContextMenu";
import { HeartButton } from "../rating/HeartButton";
import { RatingCell } from "../rating/RatingCell";
import { rowRatingKeyHandler } from "../rating/rowRatingKeyHandler";

// -- Icon Imports --
import { GripVertical, Play, X } from "lucide-react";

// -- State Imports --
import { useTrack } from "../../state/store";

// -- Type Imports --
import type { MenuEntry } from "../common/ContextMenu";
import type { PlaylistTrackRow as PlaylistTrackRowData } from "../../types";

// -- i18n Imports --
import { useT } from "../../i18n";

// -- Style Imports --
import styles from "./PlaylistTrackRow.module.css";

/**
 * One slot row in the full-pane playlist: a grip handle, the position number, the title over its mono
 * filename with the heart ending the title line, the stars, and a hover-revealed remove. The handle
 * carries the drag listeners so the main column stays an independent open target. Clicking the main
 * column opens the track peek. `peeked` marks the peeked row.
 *
 * The title reads live off the library track (`title_edit ?? raw_title`), so a peek edit reflects at
 * once, while the slot still owns identity and position. A track with no title shows a faint streak. The
 * remove keys on the slot id, so a repeated track drops one copy at a time.
 *
 * The number cell doubles as the play affordance: at rest the position shows, on hover it swaps to an
 * accent play triangle, playing the track through the list's queue; a gone source greys it inert, with
 * the reason on hover. `buildMenu` arms the right-click menu; absent, no menu.
 */
export function PlaylistTrackRow({
  slot,
  displayNo,
  peeked,
  arriving = false,
  onOpen,
  onRemove,
  onPlay,
  buildMenu,
}: {
  slot: PlaylistTrackRowData;
  displayNo: number;
  peeked: boolean;
  /** New to the list: fades in. */
  arriving?: boolean;
  onOpen: () => void;
  onRemove: () => void;
  onPlay?: () => void;
  buildMenu?: () => MenuEntry[];
}) {
  const live = useTrack(slot.track_id);
  const ratingKeys = rowRatingKeyHandler(slot.track_id);
  const t = useT();
  const menu = useContextMenu();

  // Prefer the live edit layer so a peek edit reflects at once; fall back to the slot's own projection
  // when the track is not in the store.
  const resolved = live ? (live.title_edit ?? live.raw_title) : (slot.title ?? slot.raw_title);
  const untitled = resolved == null || resolved === "";
  const fullPath = slot.display_path ?? slot.source_path;

  // The source is gone: the triangle greys and the click is dead, with the reason carried on hover. The
  // stars and the heart go inert with the same reason.
  const playable = slot.missing_at == null;
  const playReason = t((d) => d.player.fileMissing);
  const rateReason = playable ? undefined : playReason;
  const playGlyph = (
    <span
      className={playable ? styles.play : `${styles.play} ${styles.playOff}`}
      aria-hidden="true"
      onClick={(e) => {
        e.stopPropagation();
        if (playable) onPlay?.();
      }}
    >
      <Play size={12} strokeWidth={2} fill="currentColor" />
    </span>
  );
  const playControl = playable ? playGlyph : <Tooltip label={playReason}>{playGlyph}</Tooltip>;

  const { attributes, listeners, setNodeRef, transform, transition, isDragging } = useSortable({
    id: slot.id,
  });
  const style = { transform: CSS.Transform.toString(transform), transition };

  return (
    <div
      ref={setNodeRef}
      style={style}
      className={styles.row}
      data-missing={slot.missing_at != null ? "" : undefined}
      data-rating-host=""
      data-dragging={isDragging ? "" : undefined}
      data-peeked={peeked ? "" : undefined}
      data-arriving={arriving ? "" : undefined}
      onContextMenu={buildMenu ? menu.onContextMenu : undefined}
      onKeyDown={ratingKeys}
    >
      <button
        type="button"
        className={styles.handle}
        aria-label={t((d) => d.playlists.reorderTrack)}
        {...attributes}
        {...listeners}
      >
        <GripVertical size={16} strokeWidth={1.8} />
      </button>

      <div className={styles.numCell}>
        <span className={styles.no}>{displayNo}</span>
        {onPlay ? playControl : null}
      </div>

      <div className={styles.main} onClick={onOpen}>
        <div className={styles.titleLine}>
          <button
            type="button"
            className={styles.title}
            data-untitled={untitled ? "" : undefined}
            aria-label={untitled ? slot.filename : undefined}
            onClick={onOpen}
          >
            {untitled ? <span className={styles.streak} aria-hidden="true" /> : resolved}
          </button>
          <HeartButton trackId={slot.track_id} size={14} reveal disabledReason={rateReason} />
        </div>
        <Tooltip label={fullPath}>
          <span className={styles.source}>{slot.filename}</span>
        </Tooltip>
      </div>

      <span className={styles.stars}>
        <RatingCell trackId={slot.track_id} holdWidth disabledReason={rateReason} />
      </span>

      <button
        type="button"
        className={styles.remove}
        aria-label={t((d) => d.playlists.removeTrack)}
        onClick={onRemove}
      >
        <X size={15} strokeWidth={1.8} />
      </button>

      {buildMenu ? (
        <ContextMenu
          open={menu.open}
          x={menu.x}
          y={menu.y}
          onClose={menu.close}
          items={buildMenu()}
          ariaLabel={untitled ? slot.filename : (resolved as string)}
        />
      ) : null}
    </div>
  );
}
