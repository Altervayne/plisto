// -- Type Imports --
import type { Ref, RefObject } from "react";
import type { CoverTileEdge, CoverTileMode } from "../../../state/player/visualizerKind";

// -- Icon Imports --
import { Music } from "lucide-react";

// -- Component Imports --
import { AmbientText } from "./AmbientText";
import { Cover } from "../../common/Cover/Cover";

// -- Style Imports --
import styles from "./AmbientStage.module.css";

/**
 * The cover and the words of ambient mode, in one of two layouts the stage picks through its `data-cover`:
 * centered, a large cover left of the words in the middle of the stage, or a small tile top-left like a
 * broadcast tag. One element serves both so the move between them can play. Only the words in `textRef`
 * quiet the visualizer layer. In karaoke mode the corner tile shrinks to a small tag so the lyric box owns
 * the stage. A visualizer that draws or hides the art fades it, glyph included, as the Player's cover does;
 * the words stay.
 */
export function AmbientIdentity({
  trackId,
  coverSrc,
  faded,
  centered,
  karaoke,
  lifted,
  lyrics,
  textRef,
  tileRef,
  tile = "show",
  edge = "ring",
}: {
  trackId: number;
  coverSrc: string | null;
  faded: boolean;
  centered: boolean;
  karaoke: boolean;
  // The open sheet lifts the centered row clear of it.
  lifted: boolean;
  // The centered row rises to leave the lyric box room under it.
  lyrics: boolean;
  textRef: RefObject<HTMLDivElement | null>;
  // The visible tile, which the visualizers are told about and, when centered, frame on.
  tileRef: Ref<HTMLSpanElement>;
  // What the shown visualizer does with the art here, and the edge of its drawn tile.
  tile?: CoverTileMode;
  edge?: CoverTileEdge;
}) {
  return (
    <div
      className={styles.identity}
      data-karaoke={karaoke ? "" : undefined}
      data-lifted={lifted ? "" : undefined}
      data-lyrics={lyrics ? "" : undefined}
    >
      <span ref={tileRef} className={styles.tile}>
        <span className={styles.tileArt} data-tile={tile === "show" ? undefined : tile}>
          {coverSrc ? (
            <Cover src={coverSrc} alt="" />
          ) : (
            <span className={styles.noCover} aria-hidden="true">
              <Music size={centered ? 72 : 36} strokeWidth={1.2} />
            </span>
          )}
        </span>
        {tile === "drawn" ? <span className={styles.drawnTile} data-edge={edge} aria-hidden="true" /> : null}
      </span>
      <AmbientText trackId={trackId} faded={faded} textRef={textRef} />
    </div>
  );
}
