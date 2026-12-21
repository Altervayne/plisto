// -- Framework Imports --
import { useEffect, useLayoutEffect, useRef } from "react";
import type { CSSProperties, KeyboardEvent, MouseEvent } from "react";

// -- Component Imports --
import { Cover } from "../../../common/Cover/Cover";
import { SleeveLeftPage } from "./SleeveLeftPage";
import { SleeveNote } from "./SleeveNote";
import { SleeveRightPage } from "./SleeveRightPage";

// -- Hook Imports --
import { useMountTransition } from "../../../../hooks/useMountTransition";
import { useAlbumCover } from "../../../albums/useAlbumCover";
import { useAlbumPalette } from "../../../covers/useAlbumPalette";

// -- State Imports --
import { useGenres } from "../../../../state/organize/store";

// -- Utils Imports --
import { genreFiling } from "../genreFiling";
import { recordId } from "../browseRecord";
import { flipFrom } from "./sleeveFlip";
import { hueOf } from "../../../covers/paletteTone";
import { sleeveCredits } from "./sleeveCredits";
import { sleeveHistory } from "./sleeveHistory";

// -- Type Imports --
import type { SleeveBack } from "./useSleeveBack";
import type { AlbumRow, AlbumTrackRow } from "../../../../types";

// -- i18n Imports --
import { useLocale, useT } from "../../../../i18n";

// -- Style Imports --
import styles from "./Sleeve.module.css";

/** The whole open or close, matching the gate and leaf keyframes in the stylesheet. */
const SWING_MS = 700;

/**
 * The back of the focused sleeve, opened like a gatefold over the dimmed shelf. The shelf cover itself is
 * lifted: the gate starts on that cover's on-screen box and glides to the middle, and closing glides it
 * back before the shelf cover shows again. The leaf carries the cover on its face and the left page on its
 * back, and swings 180 degrees on the spine to lie open beside the right page. The pages are tinted by the cover's hue.
 * Reduced motion fades the open spread in instead. Focus moves to the turn-back button on open; Esc or
 * T anywhere inside closes it, and so does a click outside the spread.
 */
export function SleeveGatefold({
  album,
  tracks,
  sleeve,
  reduced,
  onClose,
}: {
  album: AlbumRow;
  tracks: readonly AlbumTrackRow[];
  sleeve: SleeveBack;
  reduced: boolean;
  onClose: () => void;
}) {
  const t = useT();
  const locale = useLocale();
  const genres = useGenres();
  const { mounted, state } = useMountTransition(sleeve.open, SWING_MS);
  const { src } = useAlbumCover(album.id, "detail");
  const palette = useAlbumPalette(mounted ? album.id : null);
  const turnRef = useRef<HTMLButtonElement | null>(null);
  const overlayRef = useRef<HTMLDivElement | null>(null);
  const roomRef = useRef<HTMLDivElement | null>(null);
  const slotRef = useRef<HTMLDivElement | null>(null);
  const shelfCover = () =>
    document.getElementById(recordId(album.id))?.querySelector<HTMLElement>("[data-face]") ?? null;

  // The shelf cover is the one on the move, so it stays out of sight while the gate stands in for it.
  useLayoutEffect(() => {
    if (!mounted) return;
    const face = shelfCover();
    if (face) face.style.visibility = "hidden";
    return () => {
      if (face) face.style.visibility = "";
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [mounted, album.id]);

  // Measured on open and again on close, so the gate leaves from and returns to where the cover is.
  useLayoutEffect(() => {
    const overlay = overlayRef.current;
    const room = roomRef.current;
    const slot = slotRef.current;
    const face = shelfCover();
    if (!overlay || !room || !slot || !face) return;
    const from = flipFrom(face.getBoundingClientRect(), room.getBoundingClientRect(), slot.offsetWidth);
    overlay.style.setProperty("--from-x", `${from?.x ?? 0}px`);
    overlay.style.setProperty("--from-y", `${from?.y ?? 0}px`);
    overlay.style.setProperty("--from-s", String(from?.scale ?? 1));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [mounted, state, album.id]);

  useEffect(() => {
    if (sleeve.open) turnRef.current?.focus({ preventScroll: true });
  }, [sleeve.open, mounted]);

  if (!mounted) return null;

  const title = album.title ?? t((d) => d.albums.untitled);
  const byline = [album.album_artist, album.year].filter((part) => part != null && part !== "").join(" - ");
  const credits = sleeveCredits({
    artist: album.album_artist,
    genre: album.genre ?? genreFiling([...tracks], genres)?.genre ?? null,
    credits: sleeve.credits.state === "ready" ? sleeve.credits.value : null,
    pending: sleeve.credits.state === "pending",
    t,
  });
  const history = sleeveHistory({
    history: sleeve.history.state === "ready" ? sleeve.history.value : null,
    filedAt: album.created_at,
    ratings: sleeve.ratings,
    t,
    locale,
    nowMs: Date.now(),
  });

  const onKeyDown = (event: KeyboardEvent) => {
    if (event.ctrlKey || event.metaKey || event.altKey || event.shiftKey) return;
    if (event.key !== "Escape" && event.key !== "t" && event.key !== "T") return;
    event.preventDefault();
    event.stopPropagation();
    onClose();
  };

  const onOutside = (event: MouseEvent) => {
    if (state !== "enter" || (event.target as Element).closest("[data-gate]")) return;
    onClose();
  };

  const tint = palette?.[0];
  const style = { "--paper-hue": tint ? hueOf(tint).toFixed(0) : undefined } as CSSProperties;

  return (
    <div
      ref={overlayRef}
      className={styles.overlay}
      data-state={state}
      data-reduced={reduced ? "" : undefined}
      data-tinted={tint ? "" : undefined}
      style={style}
      onKeyDown={onKeyDown}
      onClick={onOutside}
    >
      <div className={styles.dim} />
      <div ref={roomRef} className={styles.room} data-reduced-fade={reduced ? "" : undefined}>
        <div className={styles.gate} data-gate="" role="group" aria-label={title}>
          <div ref={slotRef} className={styles.rightSlot}>
            <SleeveRightPage
              tracks={tracks}
              ratings={sleeve.ratings}
              note={<SleeveNote albumId={album.id} open={sleeve.open} />}
            />
          </div>
          <div className={styles.leaf}>
            <div className={styles.face} aria-hidden="true">
              <Cover src={src} />
            </div>
            <div className={`${styles.face} ${styles.reverse}`}>
              <SleeveLeftPage
                title={title}
                byline={byline}
                coverSrc={src}
                credits={credits}
                history={history}
                turnRef={turnRef}
                onTurnBack={onClose}
              />
            </div>
          </div>
          <div className={styles.spine} />
        </div>
      </div>
    </div>
  );
}
