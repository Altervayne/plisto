// -- Framework Imports --
import { useLayoutEffect, useRef } from "react";

// -- Component Imports --
import { Cover } from "../../common/Cover/Cover";

// -- Type Imports --
import type { SpinArt } from "./spinArt";
import type { SpinItem } from "./spinPool";

// -- Style Imports --
import styles from "./Spin.module.css";

/** The nodes the stage moves each frame. */
export interface SleeveParts {
  root: HTMLDivElement;
  record: HTMLDivElement;
  vinyl: HTMLDivElement;
  veil: HTMLDivElement;
}

const MOSAIC_TILES = 4;

/** The sleeve's face: an empty slot, art still loading, a playlist mosaic, or one cover. */
function Face({ item, art }: { item: SpinItem | null; art: SpinArt | undefined }) {
  if (!item || !art) return <div className={styles.blank} />;
  if (art.mosaic) {
    return (
      <div className={styles.mosaic}>
        {Array.from({ length: MOSAIC_TILES }, (_, i) => (
          <Cover key={i} src={art.srcs[i] ?? null} alt="" />
        ))}
      </div>
    );
  }
  return <Cover src={art.srcs[0] ?? null} alt="" />;
}

/**
 * One sleeve on the shelf with its record inside: an album's sleeve and LP, a single's sleeve and 7-inch
 * with its wide centre hole, or a playlist's mosaic. Only its content renders here; the stage positions it
 * and slides the record through the parts it registers, so a frame never re-renders it.
 */
export function SpinSleeve({
  index,
  item,
  art,
  register,
}: {
  index: number;
  item: SpinItem | null;
  art: SpinArt | undefined;
  register: (index: number, parts: SleeveParts | null) => void;
}) {
  const root = useRef<HTMLDivElement | null>(null);
  const record = useRef<HTMLDivElement | null>(null);
  const vinyl = useRef<HTMLDivElement | null>(null);
  const veil = useRef<HTMLDivElement | null>(null);

  useLayoutEffect(() => {
    if (!root.current || !record.current || !vinyl.current || !veil.current) return;
    register(index, { root: root.current, record: record.current, vinyl: vinyl.current, veil: veil.current });
    return () => register(index, null);
  }, [index, register]);

  // The label carries the sleeve's own art, as a pressing echoes its cover.
  const label = art?.srcs.find((src) => src != null);

  return (
    <div ref={root} className={styles.sleeve} data-empty={item ? undefined : ""}>
      <div ref={record} className={styles.record} data-single={item?.kind === "single" ? "" : undefined}>
        <div ref={vinyl} className={styles.vinyl}>
          <div className={styles.label} style={label ? { backgroundImage: `url("${label}")` } : undefined} />
        </div>
        <div className={styles.sheen} />
      </div>
      <div className={styles.face}>
        <Face item={item} art={art} />
      </div>
      <div ref={veil} className={styles.veil} />
    </div>
  );
}
