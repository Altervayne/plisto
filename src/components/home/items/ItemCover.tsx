// -- Framework Imports --
import type { CSSProperties } from "react";

// -- Icon Imports --
import { Play } from "lucide-react";

// -- Component Imports --
import { Cover } from "../../common/Cover/Cover";

// -- Hook Imports --
import { useCachedCover } from "../../covers/useTrackThumb";
import { useAlbumCover } from "../../albums/useAlbumCover";

// -- Type Imports --
import type { HomeItem } from "./homeItem";
import type { CoverSize } from "../../../types";

// -- i18n Imports --
import { useT } from "../../../i18n";

// -- Style Imports --
import styles from "./ItemCover.module.css";

/** Where a cover sits: a strip tile, a large card, a list row, or a feature lead. */
export type CoverVariant = "tile" | "card" | "row" | "feature";

// The glyph inside each variant's play disc.
const DISC_GLYPH: Record<CoverVariant, number> = { tile: 16, card: 22, row: 12, feature: 18 };

function TrackArt({ id, size }: { id: number; size: CoverSize }) {
  return <Cover src={useCachedCover(id, size)} interactive alt="" />;
}

function AlbumArt({ id, size }: { id: number; size: CoverSize }) {
  return <Cover src={useAlbumCover(id, size).src} interactive alt="" />;
}

/**
 * An item's cover object: the track's or the container's art, an album's record edge peeking past the
 * sleeve, an optional badge, and the glass play disc revealed when the enclosing button is hovered or
 * focused. A gone item dims and never carries the disc. `edge` sizes a card's square.
 */
export function ItemCover({
  item,
  variant,
  disc,
  badge,
  edge,
}: {
  item: HomeItem;
  variant: CoverVariant;
  disc: boolean;
  badge?: string | null;
  edge?: number;
}) {
  const size: CoverSize = variant === "row" ? "thumb" : "detail";
  const style: CSSProperties | undefined = edge ? { width: edge, height: edge } : undefined;
  return (
    <span
      className={`${styles.frame} ${styles[variant]}`}
      style={style}
      data-record={item.kind === "album" ? "" : undefined}
      data-gone={item.gone ? "" : undefined}
    >
      {item.kind === "track" ? <TrackArt id={item.id} size={size} /> : <AlbumArt id={item.id} size={size} />}
      {badge ? <span className={styles.badge}>{badge}</span> : null}
      {disc && !item.gone ? (
        <span className={styles.disc} aria-hidden="true">
          <Play size={DISC_GLYPH[variant]} strokeWidth={2} fill="currentColor" />
        </span>
      ) : null}
    </span>
  );
}

/** The quiet Gone mark that leads a gone item's secondary line. */
export function GoneTag() {
  const t = useT();
  return <span className={styles.gone}>{t((d) => d.home.item.gone)}</span>;
}
