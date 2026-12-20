// -- Utils Imports --
import type { PoolCover } from "./galleryPick";

// -- Style Imports --
import styles from "./Gallery.module.css";

/**
 * The wall: columns of covers drifting slowly, neighbours in opposite directions. Each column holds its
 * covers twice so the drift loops without a seam. Decorative, so the whole wall is hidden from assistive tech.
 */
export function GalleryWall({ columns }: { columns: PoolCover[][] }) {
  return (
    <div className={styles.wall} aria-hidden="true">
      {columns.map((column, c) => (
        <div key={c} className={styles.col}>
          {[...column, ...column].map((cover, i) => (
            <img key={i} className={styles.tile} src={cover.src} alt="" draggable={false} decoding="async" />
          ))}
        </div>
      ))}
    </div>
  );
}
