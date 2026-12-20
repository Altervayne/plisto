// -- Framework Imports --
import { useEffect, useState } from "react";

// -- Component Imports --
import { GalleryWall } from "./GalleryWall";

// -- Hook Imports --
import { useFullscreen } from "../player/ambient/useFullscreen";
import { useGalleryCovers } from "./useGalleryCovers";
import { useGalleryIdle } from "./useGalleryIdle";
import { useGalleryWake } from "./useGalleryWake";

// -- Type Imports --
import type { PoolCover } from "./galleryPick";

// -- Style Imports --
import styles from "./Gallery.module.css";

/** How long the layer stays mounted after waking, so its fade out can play. */
const LEAVE_MS = 320;

/** The mounted layer: holds the window in full-screen, fades in, and wakes on a key, click, wheel or pointer travel. */
function GalleryLayer({
  columns,
  open,
  onWake,
}: {
  columns: PoolCover[][];
  open: boolean;
  onWake: () => void;
}) {
  useFullscreen();
  useGalleryWake(true, onWake);
  // Opacity starts at zero and flips on the next frame, so the fade in plays from the mount.
  const [shown, setShown] = useState(false);
  useEffect(() => {
    const frame = requestAnimationFrame(() => setShown(true));
    return () => cancelAnimationFrame(frame);
  }, []);
  return (
    <div className={styles.layer} data-open={shown && open ? "" : undefined}>
      <GalleryWall columns={columns} />
    </div>
  );
}

/**
 * The cover gallery: after the chosen idle time with nothing playing, a full-window wall of the user's
 * covers. Mounted for the whole session; the layer exists only while the gallery runs and for the fade out
 * after it ends. With no cover to show it never appears.
 */
export function CoverGallery() {
  const { running, wake } = useGalleryIdle();
  const columns = useGalleryCovers(running);
  const live = running && columns != null && columns.length > 0;

  // Nothing to show: the gallery stays out and the idle count starts over.
  const empty = running && columns != null && columns.length === 0;
  useEffect(() => {
    if (empty) wake();
  }, [empty, wake]);

  // The layer outlives `live` by the fade out.
  const [mounted, setMounted] = useState(false);
  useEffect(() => {
    if (live) {
      setMounted(true);
      return;
    }
    const timer = window.setTimeout(() => setMounted(false), LEAVE_MS);
    return () => window.clearTimeout(timer);
  }, [live]);

  if (!mounted || columns == null) return null;
  return <GalleryLayer columns={columns} open={live} onWake={wake} />;
}
