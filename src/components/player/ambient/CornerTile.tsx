// -- Type Imports --
import type { RefObject } from "react";
import type { CoverTileEdge, CoverTileMode } from "../../../state/player/visualizerKind";

// -- Icon Imports --
import { Music } from "lucide-react";

// -- Component Imports --
import { AmbientText } from "./AmbientText";
import { Cover } from "../../common/Cover/Cover";

// -- Style Imports --
import styles from "./AmbientStage.module.css";

/**
 * The top-left corner of ambient mode: a small cover with the words beside it. The visualizers do not frame
 * themselves on this tile or hush behind it; only the words in `textRef` quiet the layer. In karaoke mode
 * the tile shrinks to a small tag so the lyric box owns the stage. A visualizer that draws or hides the art
 * here fades it, glyph included, as the Player's cover does; the words stay.
 */
export function CornerTile({
  trackId,
  coverSrc,
  faded,
  karaoke,
  textRef,
  tileRef,
  tile = "show",
  edge = "ring",
}: {
  trackId: number;
  coverSrc: string | null;
  faded: boolean;
  karaoke: boolean;
  textRef: RefObject<HTMLDivElement | null>;
  // The visible tile, which the visualizers are told about without framing on it.
  tileRef: RefObject<HTMLSpanElement | null>;
  // What the shown visualizer does with the art here, and the edge of its drawn tile.
  tile?: CoverTileMode;
  edge?: CoverTileEdge;
}) {
  return (
    <div className={styles.corner} data-karaoke={karaoke ? "" : undefined}>
      <span ref={tileRef} className={styles.tile}>
        <span className={styles.tileArt} data-tile={tile === "show" ? undefined : tile}>
          {coverSrc ? (
            <Cover src={coverSrc} alt="" />
          ) : (
            <span className={styles.noCover} aria-hidden="true">
              <Music size={36} strokeWidth={1.2} />
            </span>
          )}
        </span>
        {tile === "drawn" ? <span className={styles.drawnTile} data-edge={edge} aria-hidden="true" /> : null}
      </span>
      <AmbientText trackId={trackId} faded={faded} textRef={textRef} />
    </div>
  );
}
