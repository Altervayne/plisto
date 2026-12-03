// -- Framework Imports --
import { useLayoutEffect, useRef, useState } from "react";

// -- Registry Imports --
import { BOX_COMPONENTS } from "../boxRegistry";

// -- Unit Imports --
import { previewScale } from "./previewScale";

// -- Type Imports --
import type { BoxSize, BoxType } from "../boxCatalog";
import type { PreviewFit } from "./previewScale";

// -- Style Imports --
import styles from "./Picker.module.css";

/** The preview box acts on nothing. */
const ignore = () => {};

/**
 * The stage the shown box sits on: it measures its own inset area and draws the box at its Home
 * footprint, scaled to fit whole. Keyed by type upstream, so each box mounts alone.
 */
export function PreviewStage({ type, size, cellWidth }: { type: BoxType; size: BoxSize; cellWidth: number }) {
  const areaRef = useRef<HTMLDivElement | null>(null);
  const [area, setArea] = useState({ width: 0, height: 0 });

  useLayoutEffect(() => {
    const el = areaRef.current;
    if (!el) return;
    const measure = () => setArea({ width: el.clientWidth, height: el.clientHeight });
    measure();
    const observer = new ResizeObserver(measure);
    observer.observe(el);
    return () => observer.disconnect();
  }, []);

  return (
    <div className={styles.stage}>
      <div ref={areaRef} className={styles.stageArea}>
        {area.width > 0 && area.height > 0 ? (
          <StagedBox type={type} size={size} fit={previewScale(size, cellWidth, area)} />
        ) : null}
      </div>
    </div>
  );
}

/** The real box at a fit: inert and hidden from assistive tech, so nothing in it plays, routes or takes focus. */
export function StagedBox({ type, size, fit }: { type: BoxType; size: BoxSize; fit: PreviewFit }) {
  const Box = BOX_COMPONENTS[type];
  return (
    <div
      className={styles.fit}
      style={{ width: fit.fitWidth, height: fit.fitHeight }}
      aria-hidden="true"
      inert
    >
      <div
        className={styles.cell}
        style={{ width: fit.width, height: fit.height, transform: `scale(${fit.scale})` }}
      >
        <Box onNavigate={ignore} box={{ id: type, type, size }} configure={ignore} remove={ignore} preview />
      </div>
    </div>
  );
}
