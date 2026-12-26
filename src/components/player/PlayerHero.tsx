// -- Framework Imports --
import { useRef } from "react";

// -- Component Imports --
import { AmbientButton } from "./ambient/AmbientButton";
import { Cover } from "../common/Cover/Cover";
import { CoverPositionToggle } from "./CoverPositionToggle";
import { HeartButton } from "../rating/HeartButton";
import { IconButton } from "../common/IconButton";
import { Tooltip } from "../common/Tooltip";
import { SoundMenu } from "../sound/SoundMenu";
import { SeekBar } from "./SeekBar";
import { SequenceToggle } from "./SequenceToggle";
import { StageLoading } from "./visualizers/StageLoading";
import { Transport } from "./Transport";
import { VisualizerButton } from "./VisualizerButton";
import { Volume } from "./Volume";
import { RestedEnd } from "./windDown/RestedEnd";
import { WindDownButton } from "./windDown/WindDownButton";

// -- Icon Imports --
import { Square } from "lucide-react";

// -- Hook Imports --
import { useTrackCover } from "../tracks/useTrackCover";
import { coverStatus } from "../tracks/coverStatus";
import { useCoverFlip } from "./useCoverFlip";
import { transportOrder, useFoldedRow } from "./useFoldedRow";
import { useTrackDisplay } from "./useTrackDisplay";

// -- State Imports --
import {
  usePlayerActions,
  usePlayerStatus,
  usePlayingFrom,
  useSeatedStream,
} from "../../state/player/store";
import { showsScrubber, streamLines, waitingPhase } from "../../state/player/streamView";
import { useSetPlayerCoverPosition } from "../../state/preferences/store";
import { useRequestPluginPage } from "../../state/shell/store";
import { useRatableReason } from "../../state/ratings/useRatable";
import { useWindDownEase, useWindDownPhase } from "../../state/player/windDown";

// -- Local Imports --
import { coverTint } from "./coverTint";
import { waitWord } from "./streamWords";

// -- Type Imports --
import type { CSSProperties, Ref, RefObject } from "react";
import type { PlaybackSource, StreamNow } from "../../types";
import type { CoverTileEdge, CoverTileMode, VisualizerKind } from "../../state/player/visualizerKind";

// -- i18n Imports --
import { useT } from "../../i18n";

// -- Style Imports --
import styles from "./PlayerHero.module.css";

/** The scrubber and the transport row's groups, handed up to the visualizer. */
export interface HeroControlRefs {
  seek: RefObject<HTMLDivElement | null>;
  transport: RefObject<HTMLDivElement | null>;
  leading: RefObject<HTMLDivElement | null>;
  trailing: RefObject<HTMLDivElement | null>;
}

/**
 * The now-playing column: the source line, the cover, the title and artist, the seek bar, and the
 * transport row: the Sound, visualizer and cover-position buttons leading, shuffle and repeat flanking the previous, play
 * and next cluster, and Stop (stream only), the ambient entry and the volume rail trailing. Below a narrow
 * controls width the row folds to two lines, the cluster over the leading and trailing groups, and the
 * DOM order follows the lines so Tab does too. Mounts only with a real track id, so its id-typed hooks
 * never run empty. The seek fill is the one lit accent
 * of the view; every other control reads by weight and material. A visualizer that draws the art itself
 * paints it beneath a clear tile that keeps the cover's shadow and the kind's edge; one that hides the cover
 * leaves the box empty. Either way the real cover crossfades back through the stage's dip, and the words stay.
 *
 * In the corner layout the cover shrinks to a tile at the column's top left with the words beside it, and an
 * invisible anchor at the centered cover's size takes `coverRef`, so the aurora and the visualizer keep
 * their framing in the middle. The quick toggle plays the move; a change from Settings just switches.
 *
 * A seated plugin stream swaps the content, not the layout: the source line names the plugin (linking to
 * its page), the plugin's now line or title leads, a scrubber shows only for an item that is seekable
 * with a known length (else the listened time stands in its place), Stop leads the trailing group, and the
 * shuffle and repeat toggles dim. The favourite heart sits beside the title; it is disabled, with the reason
 * on hover, for a stream, an opened file and a track whose file is gone.
 *
 * Wind-down adds the moon before the ambient entry, dims the cover and title as the ease runs, and, once
 * rested, swaps the title block for the end card while the cover stays.
 */
export function PlayerHero({
  trackId,
  onNavigate,
  coverRef,
  tileRef,
  heroRef,
  seekRef,
  sourceRef,
  textRef,
  controlRefs,
  tile = "show",
  edge = "ring",
  legible = false,
  onEnterAmbient,
  ambientRef,
  noticeHere = true,
  corner = false,
  waitingFor = null,
}: {
  trackId: number;
  onNavigate: (source: PlaybackSource) => void;
  // Handed up to the aurora and the visualizer so they center on the art.
  coverRef?: RefObject<HTMLSpanElement | null>;
  // Handed up to the visualizer: the visible cover tile, in both layouts.
  tileRef?: RefObject<HTMLSpanElement | null>;
  // The column's box, which the visualizer feathers off outside so the queue stays clear.
  heroRef?: RefObject<HTMLDivElement | null>;
  // The seek bar's wrapper, which the visualizer rests on.
  seekRef?: RefObject<HTMLDivElement | null>;
  // The source line and the title block, which the visualizer quiets itself behind.
  sourceRef?: RefObject<HTMLDivElement | null>;
  textRef?: RefObject<HTMLDivElement | null>;
  controlRefs?: HeroControlRefs;
  // What the shown visualizer does with the art here, and the edge of its drawn tile.
  tile?: CoverTileMode;
  edge?: CoverTileEdge;
  // A visualizer runs behind the column: the secondary lines and glyphs take full ink and a denser halo.
  legible?: boolean;
  onEnterAmbient?: () => void;
  ambientRef?: Ref<HTMLButtonElement>;
  // False where the flash notice is not drawn (the compact window), so the visualizer button points to the Player.
  noticeHere?: boolean;
  // The cover and title sit in the column's top left instead of its middle.
  corner?: boolean;
  // The visualizer kind the stage waits for, named over the column.
  waitingFor?: VisualizerKind | null;
}) {
  const stream = useSeatedStream();
  const { cover, coverFor, loading } = useTrackCover(trackId, false, stream?.art_rev ?? 0);
  const { title, artist } = useTrackDisplay(stream ? null : trackId);
  const status = usePlayerStatus();
  const actions = usePlayerActions();
  const t = useT();
  const heartReason = useRatableReason(trackId);
  const windPhase = useWindDownPhase();
  const windEase = useWindDownEase();
  const rested = windPhase === "rested";
  const coverSrc = cover?.src ?? null;
  const coverless = coverStatus(trackId, coverFor, loading, cover != null) === "coverless";
  const lines = stream ? streamLines(stream) : null;
  const wait = stream ? waitingPhase(stream.state) : null;
  const scrubbable = stream ? showsScrubber(stream, status.duration_secs) : true;
  // One static word for every waiting phase: between the times of a scrubbable item, in the listened slot
  // of any other.
  const note = wait ? waitWord(t, wait) : null;
  const [controlsRef, folded] = useFoldedRow();
  const setCoverPosition = useSetPlayerCoverPosition();
  const titleRowRef = useRef<HTMLDivElement | null>(null);
  const artistRef = useRef<HTMLParagraphElement | null>(null);
  const flip = useCoverFlip(corner, [sourceRef, titleRowRef, artistRef], coverRef, tileRef);
  const slots = {
    sound: (
      <div key="sound" ref={controlRefs?.leading} className={styles.soundSlot}>
        <SoundMenu />
        <VisualizerButton noticeHere={noticeHere} />
        <CoverPositionToggle corner={corner} onChange={setCoverPosition} onBeforeChange={flip.capture} />
      </div>
    ),
    cluster: (
      <div key="cluster" ref={controlRefs?.transport} className={styles.cluster}>
        <SequenceToggle kind="shuffle" />
        <Transport size="lg" shortcutHints />
        <SequenceToggle kind="repeat" />
      </div>
    ),
    volume: (
      <div key="volume" ref={controlRefs?.trailing} className={styles.volumeSlot}>
        {stream ? (
          <Tooltip label={t((d) => d.player.stop)}>
            <IconButton aria-label={t((d) => d.player.stop)} onClick={() => actions.stop()}>
              <Square size={18} strokeWidth={1.8} />
            </IconButton>
          </Tooltip>
        ) : null}
        <WindDownButton />
        {onEnterAmbient ? <AmbientButton ref={ambientRef} onEnter={onEnterAmbient} /> : null}
        <Volume volume={status.volume} shortcutHints eased={windPhase === "easing" ? windEase : 0} />
      </div>
    ),
  };

  return (
    <div ref={heroRef} className={styles.hero}>
      <StageLoading loading={waitingFor} />
      <div
        className={styles.column}
        data-legible={legible ? "" : undefined}
        data-cover={corner ? "corner" : undefined}
        data-wind={windPhase === "easing" || rested ? windPhase : undefined}
        style={windPhase === "easing" ? ({ "--wind": windEase } as CSSProperties) : undefined}
      >
        {/* The identity - source, cover, title - centers in the flexible upper space, or sits at the top left. */}
        <div className={styles.identity}>
          {rested ? null : stream ? (
            <StreamSourceLine stream={stream} sourceRef={sourceRef} />
          ) : (
            <SourceLine onNavigate={onNavigate} sourceRef={sourceRef} />
          )}

          <span ref={flip.tileRef} className={styles.cover}>
            <span className={styles.coverArt} data-tile={tile === "show" ? undefined : tile}>
              <Cover src={coverSrc} alt="" tint={coverless ? coverTint(trackId) : undefined} />
            </span>
            {tile === "drawn" ? <span className={styles.drawnTile} data-edge={edge} aria-hidden="true" /> : null}
          </span>

          {rested ? (
            <RestedEnd />
          ) : (
            <div ref={textRef} className={styles.text}>
              <div ref={titleRowRef} className={styles.titleRow}>
                <h1 className={styles.title}>{lines ? lines.first : title ?? t((d) => d.albums.untitled)}</h1>
                <HeartButton trackId={trackId} size={20} large withWords disabledReason={heartReason} />
              </div>
              {/* The second line of a stream is empty, not absent, so the centred block never jumps. */}
              <p ref={artistRef} className={styles.artist}>
                {lines ? (lines.second ?? " ") : (artist ?? t((d) => d.albums.unknownArtist))}
              </p>
            </div>
          )}
        </div>

        {corner ? (
          <div className={styles.anchorStage}>
            <span ref={coverRef} className={styles.anchor} aria-hidden="true" data-cover-anchor="" />
          </div>
        ) : null}

        {/* The seek bar and transport sit at the foot of the column. */}
        <div ref={controlsRef} className={styles.controls}>
          <div ref={seekRef} className={styles.seekWrap}>
            <SeekBar
              trackKey={trackId}
              position={status.position_secs}
              duration={status.duration_secs}
              onSeek={actions.seek}
              listenedOnly={!scrubbable}
              note={note}
              scrubberRef={controlRefs?.seek}
            />
          </div>

          {/* DOM order follows the drawn lines, so Tab reads the first line, then the second. */}
          <div className={styles.transport}>{transportOrder(folded).map((slot) => slots[slot])}</div>
        </div>
      </div>
    </div>
  );
}

/**
 * The "playing from" line: an uppercase micro-label naming the source kind over its name. An album or
 * playlist and the flat library views link to their destination; a lone single names its track without
 * one. Nothing shows before the first play, when the source is still null.
 */
function SourceLine({
  onNavigate,
  sourceRef,
}: {
  onNavigate: (source: PlaybackSource) => void;
  sourceRef?: RefObject<HTMLDivElement | null>;
}) {
  const source = usePlayingFrom();
  const t = useT();
  if (source == null) return null;

  // The uppercase kind label over the source, and the name shown beneath it. The flat views carry no
  // stored name, so the name is their own localized destination label.
  let label: string;
  let name: string;
  let link = true;
  switch (source.kind) {
    case "album":
      label = `${t((d) => d.player.playingFrom)} ${t((d) => d.player.sourceAlbum)}`;
      name = source.label;
      break;
    case "playlist":
      label = `${t((d) => d.player.playingFrom)} ${t((d) => d.player.sourcePlaylist)}`;
      name = source.label;
      break;
    case "files":
      label = t((d) => d.player.playingFrom);
      name = t((d) => d.player.sourceFiles);
      break;
    case "tracks":
      label = t((d) => d.player.playingFrom);
      name = t((d) => d.player.sourceTracks);
      break;
    case "singles":
      label = t((d) => d.player.playingFrom);
      name = t((d) => d.player.sourceSingles);
      break;
    case "unsorted":
      label = t((d) => d.player.playingFrom);
      name = t((d) => d.player.sourceUnsorted);
      break;
    case "history":
      label = t((d) => d.player.playingFrom);
      name = t((d) => d.player.sourceHistory);
      break;
    case "single":
      // A lone track carries a track id, not a container to open, so its name is plain text.
      label = t((d) => d.player.playingFrom);
      name = source.label;
      link = false;
      break;
  }

  return (
    <div ref={sourceRef} className={styles.source}>
      <span className={styles.sourceLabel}>{label}</span>
      {link ? (
        <button type="button" className={styles.sourceName} onClick={() => onNavigate(source)}>
          {name}
        </button>
      ) : (
        <span className={styles.sourceNamePlain}>{name}</span>
      )}
    </div>
  );
}

/**
 * The source line of a plugin stream: the "Streaming from" micro-label over the plugin's name, which links
 * to the plugin's own page as an album name links to its album. The shell drops the request when the
 * plugin is not drawn in the rail.
 */
function StreamSourceLine({
  stream,
  sourceRef,
}: {
  stream: StreamNow;
  sourceRef?: RefObject<HTMLDivElement | null>;
}) {
  const requestPage = useRequestPluginPage();
  const t = useT();

  return (
    <div ref={sourceRef} className={styles.source}>
      <span className={styles.sourceLabel}>{t((d) => d.player.stream.streamingFrom)}</span>
      {stream.plugin_id ? (
        <button type="button" className={styles.sourceName} onClick={() => requestPage(stream.plugin_id, null)}>
          {stream.plugin_name}
        </button>
      ) : null}
    </div>
  );
}
