// -- Framework Imports --
import { memo, useEffect, useRef, useState } from "react";

// -- Component Imports --
import { Cover } from "../../common/Cover/Cover";

// -- Icon Imports --
import { Check, Star } from "lucide-react";

// -- Hook Imports --
import { useImageUrl } from "./useImageUrl";

// -- Type Imports --
import type { PickerImages } from "./pickerImages";

// -- Style Imports --
import styles from "./PickerWall.module.css";

/** The tile's render edge: twice its drawn size, so a high-density screen stays sharp. */
export const TILE_EDGE = 184;
/** How far outside the scroll view a tile starts drawing, so a short scroll finds it done. */
const NEAR = "240px 0px";

/** One cover of the wall. It asks for its render the first time it nears the view, and not before. */
export const PickerTile = memo(function PickerTile({
  images,
  coverId,
  name,
  focused,
  current,
  favourite,
  onFocus,
  onUse,
}: {
  images: PickerImages;
  coverId: string;
  name: string;
  focused: boolean;
  current: boolean;
  favourite: boolean;
  onFocus: (coverId: string) => void;
  onUse: (coverId: string) => void;
}) {
  const ref = useRef<HTMLDivElement>(null);
  const [near, setNear] = useState(false);
  useEffect(() => {
    const node = ref.current;
    if (!node || near) return;
    const watcher = new IntersectionObserver(
      (entries) => {
        if (entries.some((e) => e.isIntersecting)) setNear(true);
      },
      { rootMargin: NEAR },
    );
    watcher.observe(node);
    return () => watcher.disconnect();
  }, [near]);
  const url = useImageUrl(images, coverId, TILE_EDGE, near);

  return (
    <div
      ref={ref}
      className={focused ? `${styles.tile} ${styles.focus}` : styles.tile}
      role="option"
      aria-selected={focused}
      data-cover={coverId}
      onClick={() => onFocus(coverId)}
      onDoubleClick={() => onUse(coverId)}
    >
      <div className={styles.art}>
        <Cover src={url ?? null} interactive />
        {current ? (
          <span className={`${styles.badge} ${styles.check}`}>
            <Check size={12} strokeWidth={2.4} aria-hidden="true" />
          </span>
        ) : null}
        {favourite ? (
          <span className={`${styles.badge} ${styles.fav}`}>
            <Star size={11} strokeWidth={1.8} fill="currentColor" aria-hidden="true" />
          </span>
        ) : null}
      </div>
      <span className={styles.name}>{name}</span>
    </div>
  );
});
