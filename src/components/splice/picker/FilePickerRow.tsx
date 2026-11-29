// -- Component Imports --
import { Cover } from "../../common/Cover/Cover";

// -- Hook Imports --
import { useTrackThumb } from "../../covers/useTrackThumb";

// -- Utils Imports --
import { formatDuration } from "../../../lib/format";

// -- Type Imports --
import type { PickerRow } from "./pickerModel";

// -- i18n Imports --
import { useT } from "../../../i18n";

// -- Style Imports --
import styles from "./FilePickerRow.module.css";

/** A length as m:ss, or h:mm:ss from an hour up: the picker lists long files. */
export function rowLength(secs: number | null): string {
  if (secs == null || secs < 3600) return formatDuration(secs);
  const total = Math.round(secs);
  const h = Math.floor(total / 3600);
  const m = Math.floor((total % 3600) / 60);
  const s = total % 60;
  return `${h}:${String(m).padStart(2, "0")}:${String(s).padStart(2, "0")}`;
}

function TrackThumb({ trackId }: { trackId: number }) {
  return <Cover src={useTrackThumb(trackId)} />;
}

/**
 * One picker row: cover, title with its tag, a meta line, the length and the format. A row that cannot
 * open dims, says why in its meta line, and takes no click. Rows are never tab stops: the search field
 * keeps focus, and `hot` marks the row the keys target.
 */
export function FilePickerRow({
  row,
  id,
  index,
  hot,
  current,
  onPick,
}: {
  row: PickerRow;
  id: string;
  index: number;
  hot: boolean;
  current: boolean;
  onPick: (row: PickerRow) => void;
}) {
  const t = useT();
  const dim = row.state !== "ok";
  let meta = row.meta;
  if (row.state === "gone") meta = t((d) => d.splice.picker.goneLine);
  else if (row.state === "unsupported") meta = t((d) => d.splice.unsupported);
  const classes = [styles.row, hot ? styles.hot : "", dim ? styles.dim : ""].join(" ");
  return (
    <div
      id={id}
      role="option"
      aria-selected={hot}
      aria-disabled={dim ? true : undefined}
      tabIndex={-1}
      data-index={index}
      className={classes}
      onMouseDown={(event) => event.preventDefault()}
      onClick={() => onPick(row)}
    >
      <span className={styles.cover} aria-hidden="true">
        {row.source.kind === "track" ? <TrackThumb trackId={row.source.trackId} /> : <Cover src={null} />}
      </span>
      <span className={styles.text}>
        <span className={styles.titleLine}>
          <span className={styles.title} dir="auto">
            {row.title}
          </span>
          {row.state === "gone" ? (
            <span className={styles.tag}>{t((d) => d.tracks.goneTag)}</span>
          ) : current ? (
            <span className={`${styles.tag} ${styles.now}`}>{t((d) => d.splice.picker.openNow)}</span>
          ) : null}
        </span>
        <span className={`${styles.meta} ${dim ? styles.warn : ""}`} dir="auto">
          {meta}
        </span>
      </span>
      <span className={styles.trail}>
        <span>{rowLength(row.secs)}</span>
        {row.format ? <span className={styles.format}>{row.format}</span> : null}
      </span>
    </div>
  );
}
