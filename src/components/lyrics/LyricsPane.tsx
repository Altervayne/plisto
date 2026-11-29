// -- Icon Imports --
import { ChevronLeft, ChevronRight } from "lucide-react";

// -- Component Imports --
import { Cover } from "../common/Cover/Cover";
import { IconButton } from "../common/IconButton";
import { Tooltip } from "../common/Tooltip";
import { ListToggleIcon } from "./ListToggleIcon";
import { LyricsEditor } from "./editor/LyricsEditor";

// -- Hook Imports --
import { useTrackThumb } from "../covers/useTrackThumb";

// -- Type Imports --
import type { RefObject } from "react";
import type { LyricsEntry } from "../../state/lyrics/listModel";

// -- i18n Imports --
import { useT } from "../../i18n";

// -- Style Imports --
import styles from "./LyricsPane.module.css";

interface PaneProps {
  entry: LyricsEntry | null;
  position: string | null;
  canPrevious: boolean;
  canNext: boolean;
  onStep: (step: -1 | 1) => void;
  /** Grows when a selection should put the caret in the lyrics text. */
  focusAsk: number;
  /** Shows the collapsed track list again; null while the list shows. */
  onExpand: (() => void) | null;
  expandRef: RefObject<HTMLButtonElement | null>;
}

/**
 * The selected track's header: the control that shows the list again while it is collapsed, cover, names,
 * its place in the list, and the Previous and Next steps.
 */
function PaneHead({
  entry,
  position,
  canPrevious,
  canNext,
  onStep,
  onExpand,
  expandRef,
}: PaneProps & { entry: LyricsEntry }) {
  const t = useT();
  const thumb = useTrackThumb(entry.id);
  const by = [entry.artist, entry.album].filter(Boolean).join(" \u00b7 ");
  const previous = t((d) => d.lyricsWorkspace.previousTrack);
  const next = t((d) => d.lyricsWorkspace.nextTrack);
  const expand = t((d) => d.lyricsWorkspace.expandList);
  return (
    <div className={styles.head}>
      {/* At the edge the list slides out from, grown in with the list's collapse. */}
      <span
        className={styles.expand}
        data-shown={onExpand ? "" : undefined}
        inert={onExpand == null || undefined}
      >
        <Tooltip label={expand}>
          <IconButton ref={expandRef} aria-label={expand} onClick={() => onExpand?.()}>
            <ListToggleIcon open />
          </IconButton>
        </Tooltip>
      </span>
      <span className={styles.cover} aria-hidden="true">
        <Cover src={thumb} />
      </span>
      <div className={styles.who}>
        <h2 className={styles.title} dir="auto">
          {entry.title}
        </h2>
        <span className={styles.by} dir="auto">
          {by}
        </span>
      </div>
      {position ? <span className={styles.position}>{position}</span> : null}
      <Tooltip label={previous}>
        <IconButton aria-label={previous} disabled={!canPrevious} onClick={() => onStep(-1)}>
          <ChevronLeft size={18} strokeWidth={1.8} />
        </IconButton>
      </Tooltip>
      <Tooltip label={next}>
        <IconButton aria-label={next} disabled={!canNext} onClick={() => onStep(1)}>
          <ChevronRight size={18} strokeWidth={1.8} />
        </IconButton>
      </Tooltip>
    </div>
  );
}

/**
 * The workspace's right pane. With no track it invites a pick; with one it shows the track's header, its
 * place in the list and the Previous and Next steps, over the lyrics editor.
 */
export function LyricsPane(props: PaneProps) {
  const t = useT();
  if (!props.entry) {
    return (
      <div className={styles.pane}>
        <div className={styles.center}>
          <h2 className={styles.pick}>{t((d) => d.lyricsWorkspace.pickTitle)}</h2>
          <p className={styles.line}>{t((d) => d.lyricsWorkspace.pickLine)}</p>
        </div>
      </div>
    );
  }
  return (
    <div className={styles.pane}>
      <PaneHead {...props} entry={props.entry} />
      <LyricsEditor entry={props.entry} focusAsk={props.focusAsk} />
    </div>
  );
}
