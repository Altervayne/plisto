// -- Library Imports --
import { useSortable } from "@dnd-kit/sortable";
import { CSS } from "@dnd-kit/utilities";

// -- Icon Imports --
import { GripVertical, Pause, Play, X } from "lucide-react";

// -- Component Imports --
import { NowPlayingBars } from "./NowPlayingBars";
import { HeartButton } from "../rating/HeartButton";
import { rowRatingKeyHandler } from "../rating/rowRatingKeyHandler";

// -- State Imports --
import { useRateable } from "../../state/ratings/useTrackRating";

// -- Format Imports --
import { formatDuration } from "../../lib/format";

// -- Type Imports --
import type { QueueRowState } from "./queueRowState";

// -- Style Imports --
import styles from "./QueueRow.module.css";

/**
 * One queue row: a reserved grip lane, the number cell, the title over its artist, the heart, and the
 * duration. The number cell stacks three faces - the position, the equalizer on the now-playing row, and
 * the accent play triangle on hover - swapped by opacity so the column never reflows. The triangle is the
 * one sanctioned transient accent.
 *
 * An up-next row reveals a grip and a remove on hover, both stopping the click from reaching the jump;
 * neither shows on the played or now-playing rows. The central column jumps the engine to this row.
 *
 * The heart shows on favourites and appears on hover for the rest; a track outside the library has none,
 * and a gone one carries it inert with `missingLabel` as the reason. The duration sits outside the jump
 * button so the heart can stand before it, and a click on it still jumps.
 *
 * Under a plugin stream the cursor row is `parked`: a static pause glyph stands where the equalizer would,
 * and `dim` quiets the title to the played-row ink for every row of the parked queue.
 */
export function QueueRow({
  id,
  trackId,
  missingLabel,
  state,
  dim = false,
  displayNo,
  title,
  artist,
  durationSecs,
  unknownLabel,
  reorderLabel,
  removeLabel,
  onJump,
  onRemove,
}: {
  id: string;
  /** The library track id; an opened file (negative id) carries no heart. */
  trackId: number;
  missingLabel: string;
  state: QueueRowState;
  dim?: boolean;
  displayNo: number;
  title: string;
  artist: string | null;
  durationSecs: number | null;
  unknownLabel: string;
  reorderLabel: string;
  removeLabel: string;
  onJump: () => void;
  onRemove: () => void;
}) {
  const shown = title === "" ? unknownLabel : title;
  const rateable = useRateable(trackId);
  const ratingKeys = rowRatingKeyHandler(trackId, { heartOnly: true });
  const draggable = state === "next";

  // Every row registers for stable geometry, but only up-next rows lift and drag; the played and now
  // rows sit inert so a drop can never land above the cursor.
  const { attributes, listeners, setNodeRef, transform, transition, isDragging } = useSortable({
    id,
    disabled: !draggable,
  });
  const style = { transform: CSS.Transform.toString(transform), transition };

  return (
    <div
      ref={setNodeRef}
      style={style}
      className={styles.row}
      data-state={state}
      data-dim={dim ? "" : undefined}
      data-dragging={isDragging ? "" : undefined}
      data-rating-host=""
      onKeyDown={ratingKeys}
    >
      {draggable ? (
        <button
          type="button"
          className={styles.handle}
          aria-label={reorderLabel}
          onClick={(e) => e.stopPropagation()}
          {...attributes}
          {...listeners}
        >
          <GripVertical size={14} strokeWidth={1.8} />
        </button>
      ) : (
        <span className={styles.handleLane} aria-hidden="true" />
      )}

      <button type="button" className={styles.jump} onClick={onJump} aria-label={shown}>
        <span className={styles.numCell}>
          {state === "now" ? (
            <NowPlayingBars />
          ) : state === "parked" ? (
            <span className={styles.no} aria-hidden="true">
              <Pause size={12} strokeWidth={2} fill="currentColor" />
            </span>
          ) : (
            <span className={styles.no}>{displayNo}</span>
          )}
          <span className={styles.play} aria-hidden="true">
            <Play size={12} strokeWidth={2} fill="currentColor" />
          </span>
        </span>

        <span className={styles.main}>
          <span className={styles.title} data-untitled={title === "" ? "" : undefined}>
            {shown}
          </span>
          {artist ? <span className={styles.artist}>{artist}</span> : null}
        </span>
      </button>

      <span className={styles.heart}>
        {trackId > 0 ? (
          <HeartButton
            trackId={trackId}
            size={14}
            reveal
            disabledReason={rateable ? undefined : missingLabel}
          />
        ) : null}
      </span>

      <span className={`${styles.duration} tabular`} onClick={onJump}>
        {formatDuration(durationSecs)}
      </span>

      {draggable ? (
        <button
          type="button"
          className={styles.remove}
          aria-label={removeLabel}
          onClick={(e) => {
            e.stopPropagation();
            onRemove();
          }}
        >
          <X size={14} strokeWidth={1.8} />
        </button>
      ) : null}
    </div>
  );
}
