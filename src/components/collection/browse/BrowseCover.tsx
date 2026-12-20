// -- Framework Imports --
import { memo, useCallback, useState } from "react";
import type { CSSProperties } from "react";

// -- Icon Imports --
import { Image as ImageIcon } from "lucide-react";

// -- Component Imports --
import { Cover } from "../../common/Cover/Cover";
import { StaffSpinner } from "../../scan/StaffSpinner";
import { BrowseListening } from "./BrowseListening";
import { RecordDust } from "./dust/RecordDust";
import { Tonearm } from "./needle/Tonearm";

// -- Hook Imports --
import { useAlbumCover } from "../../albums/useAlbumCover";
import { useAlbumPalette } from "../../covers/useAlbumPalette";
import { useNeedleState } from "./needle/useRecordPull";

// -- Utils Imports --
import { recordId } from "./browseRecord";
import { pullSpan, rimHintOn } from "./needle/needleMath";

// -- Type Imports --
import type { Needle } from "./needle/useRecordPull";
import type { AlbumRow } from "../../../types";

// -- Style Imports --
import styles from "./BrowseCover.module.css";
import needleStyles from "./needle/Needle.module.css";

/**
 * The focused record's cover at the detail tier, cross-faded in over the grid tier once it loads.
 * Nothing shows until then, so the grid art holds; an image already cached shows at once.
 */
function DetailArt({ albumId }: { albumId: number }) {
  const { src } = useAlbumCover(albumId, "detail");
  const [loadedSrc, setLoadedSrc] = useState<string | null>(null);
  const armLoaded = useCallback(
    (node: HTMLImageElement | null) => {
      if (node?.complete && node.naturalWidth > 0) setLoadedSrc(node.getAttribute("src"));
    },
    [],
  );
  if (src == null) return null;
  return (
    <span className={styles.detail} data-loaded={loadedSrc === src ? "" : undefined} aria-hidden="true">
      <img
        ref={armLoaded}
        src={src}
        alt=""
        decoding="async"
        onLoad={() => setLoadedSrc(src)}
      />
    </span>
  );
}

/** The hue of an RGB colour, in degrees. */
function hueOf([r, g, b]: [number, number, number]): number {
  const max = Math.max(r, g, b);
  const span = max - Math.min(r, g, b);
  if (span === 0) return 0;
  let h = max === r ? (g - b) / span : max === g ? (b - r) / span + 2 : (r - g) / span + 4;
  h *= 60;
  return h < 0 ? h + 360 : h;
}

/**
 * The vinyl behind a cover. Out, it slides partly clear of the sleeve and turns; a single's 7-inch is
 * smaller and slides further. Only the focused record's label takes the cover's hue; the others stay
 * neutral, hidden behind their sleeves. Given the needle, the out record can be taken by its rim and
 * pulled further: it holds still while held or resting fully out, and turns again while the needle plays.
 */
function Disc({
  albumId,
  out,
  tinted,
  single,
  needle,
}: {
  albumId: number;
  out: boolean;
  tinted: boolean;
  single: boolean;
  needle?: Needle;
}) {
  const palette = useAlbumPalette(tinted ? albumId : null);
  const phase = useNeedleState(needle, (s) => s.phase);
  const pull = useNeedleState(needle, (s) => s.pull);
  const tint = tinted ? palette?.[0] : undefined;
  // The record can be taken only while it is out.
  const grab = out ? needle : undefined;
  const pullable = grab != null;
  const held = phase === "pulling" || phase === "pushing";
  const style = {
    "--label-hue": tint ? hueOf(tint).toFixed(0) : undefined,
    "--pull": pullable ? pull.toFixed(4) : undefined,
    "--out-span": pullable ? pullSpan(single) : undefined,
  } as CSSProperties;
  return (
    <span
      ref={grab?.discRef}
      className={styles.disc}
      data-out={out ? "" : undefined}
      data-tinted={tint ? "" : undefined}
      data-needle={pullable ? "" : undefined}
      data-held={pullable && held ? "" : undefined}
      data-still={pullable && phase !== "out" && phase !== "playing" ? "" : undefined}
      style={style}
      aria-hidden="true"
      {...grab?.disc}
    >
      <span className={styles.grooves}>
        <span className={styles.label} />
      </span>
      {pullable ? (
        <span className={needleStyles.rimHint} data-on={held && rimHintOn(pull) ? "" : undefined} />
      ) : null}
    </span>
  );
}

/**
 * One record on the shelf: a listbox option holding the album's cover at the grid tier, the focused
 * one also loading the detail tier over it. A record still loading shows the staff spinner on the recess;
 * one confirmed cover-less shows a placeholder recess with a hairline edge and the title on it, so a
 * tilted run of placeholders still reads as separate records. The focused one carries the listening pill
 * while its snippet sounds, and a dusty one its dust over the art. Placement comes from the shelf as a
 * ready transform.
 */
export const BrowseCover = memo(function BrowseCover({
  album,
  index,
  total,
  title,
  label,
  transform,
  veil,
  zIndex,
  focused,
  near,
  record,
  out,
  lifted,
  dust = 0,
  wiped = false,
  needle,
}: {
  album: AlbumRow;
  index: number;
  total: number;
  title: string;
  /** The option's accessible name. */
  label: string;
  transform: string;
  veil: number;
  zIndex: number;
  focused: boolean;
  /** Close to the focus, where the record moves most: it gets its own compositor layer. */
  near: boolean;
  /** Carries its record behind the cover. */
  record: boolean;
  /** Its record is out. */
  out: boolean;
  /** Lifted for Play's flight to the Player. */
  lifted: boolean;
  /** Dust on the sleeve, 0 (clean) to 1. */
  dust?: number;
  /** Play wiped the dust off. */
  wiped?: boolean;
  /** The needle drop, on the focused record while it is offered. */
  needle?: Needle;
}) {
  const { src, loading } = useAlbumCover(album.id, "grid");
  const style = {
    transform,
    zIndex,
    willChange: near ? "transform" : undefined,
    "--veil": veil.toFixed(3),
    "--dust": dust > 0 ? dust.toFixed(3) : undefined,
  } as CSSProperties;

  return (
    <div
      id={recordId(album.id)}
      role="option"
      aria-selected={focused}
      aria-label={label}
      aria-posinset={index + 1}
      aria-setsize={total}
      data-index={index}
      className={focused ? `${styles.record} ${styles.focused}` : styles.record}
      data-single={album.kind === "single" ? "" : undefined}
      data-lift={lifted ? "" : undefined}
      data-dust={dust > 0 ? (wiped ? "wiped" : "on") : undefined}
      style={style}
    >
      {record ? (
        <Disc albumId={album.id} out={out} tinted={focused} single={album.kind === "single"} needle={needle} />
      ) : null}
      <div className={styles.face}>
        <Cover src={src} interactive />
        {src == null && loading ? (
          <div className={styles.loading} aria-hidden="true">
            <StaffSpinner />
          </div>
        ) : null}
        {src == null && !loading ? (
          <div className={styles.placeholder} aria-hidden="true">
            <ImageIcon size={30} strokeWidth={1.6} />
            <span className={styles.placeholderTitle}>{title}</span>
          </div>
        ) : null}
        {focused ? <DetailArt albumId={album.id} /> : null}
        {focused ? <BrowseListening albumId={album.id} /> : null}
      </div>
      {dust > 0 ? <RecordDust albumId={album.id} level={dust} wiped={wiped} /> : null}
      {needle && out ? <Tonearm needle={needle} /> : null}
    </div>
  );
});
