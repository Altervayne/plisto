// -- Framework Imports --
import { useCallback, useEffect, useMemo, useRef, useState } from "react";

// -- Component Imports --
import { AmbientButton } from "./ambient/AmbientButton";
import { AmbientStage } from "./ambient/AmbientStage";
import { Aurora } from "./Aurora";
import { auroraEased } from "./auroraEased";
import { CenteredStage } from "../common/CenteredStage";
import { CoverBackdrop } from "./CoverBackdrop";
import { LegibilityScrim } from "./LegibilityScrim";
import { LyricsColumn } from "./lyrics/LyricsColumn";
import { PlayerHero } from "./PlayerHero";
import { HeartButton } from "../rating/HeartButton";
import { QueueList } from "./QueueList";
import { SoundMenu } from "../sound/SoundMenu";
import { Visualizer } from "./visualizers/Visualizer";
import { VisualizerSheet } from "./visualizers/sheet/VisualizerSheet";
import { VisualizerWarning } from "./visualizers/warning/VisualizerWarning";

// -- Hook Imports --
import { coverStatus } from "../tracks/coverStatus";
import { useTrackCover } from "../tracks/useTrackCover";
import { useVisualizerChoice } from "./visualizers/useVisualizerChoice";

// -- State Imports --
import {
  usePlayerColumn,
  usePlayerCoverPosition,
  usePlayerVisualizer,
  usePlayerVisualizerReactivity,
} from "../../state/preferences/store";
import { useCurrentTrackId, useIsStream, useStreamArtRev } from "../../state/player/store";
import { useRestedTrackId } from "../../state/player/windDown";
import { coverTileEdge, coverTileMode, isDarkOnly } from "../../state/player/visualizerKind";
import { usePluginDrawing } from "../../state/player/pluginVis/frameCache";
import { useVisualizersAllowed } from "../../state/player/visualizerWarning";
import { useScreenReport } from "../../state/player/screenReport";

// -- Local Imports --
import { panelScheme, useSchemeSwap } from "./panelScheme";
import { PanelSchemeContext, schemeStamp } from "../../theme/scheme";

// -- Type Imports --
import type { Ref } from "react";
import type { PlaybackSource } from "../../types";

// -- i18n Imports --
import { useT } from "../../i18n";

// -- Style Imports --
import styles from "./PlayerView.module.css";

/**
 * The Player destination: the now-playing hero beside the up-next queue, in a rounded inset panel floating
 * on the ambient ground, with no undo/redo or action-bar chrome. Nothing playing folds to a calm empty
 * stage in the same panel rather than an empty two-column shell, keeping the Sound button since the EQ is
 * a setting that needs no track, and the ambient entry disabled. The one lit accent is the seek fill.
 *
 * A wind-down that has come to rest keeps the stage on its last row rather than the empty one.
 *
 * Ambient mode lives here too: entering holds the current track as the one on show, and it follows track
 * changes but never drops to nothing, so the last track ending keeps the stage up. Leaving hands focus
 * back to the entry button.
 *
 * `onNavigate` routes the hero's source link back to the library - the shell owns the mode and open-id
 * state, so this only forwards the chosen source. `compact` marks the open-file window, which keeps a
 * plain stage and leaves the visualizer notice for the full Player.
 */
export function PlayerView({
  onNavigate,
  compact = false,
}: {
  onNavigate: (source: PlaybackSource) => void;
  compact?: boolean;
}) {
  // A rested wind-down holds no current track; its rest row keeps the stage up with the end card.
  const liveTrackId = useCurrentTrackId();
  const restedTrackId = useRestedTrackId();
  const trackId = liveTrackId ?? restedTrackId;
  const t = useT();
  const [ambientTrack, setAmbientTrack] = useState<number | null>(null);
  const entryRef = useRef<HTMLButtonElement | null>(null);

  useEffect(() => {
    if (trackId != null) setAmbientTrack((held) => (held != null ? trackId : held));
  }, [trackId]);

  const enterAmbient = useCallback(() => setAmbientTrack(trackId), [trackId]);
  const exitAmbient = useCallback(() => {
    setAmbientTrack(null);
    // The app is inert until the stage unmounts, so focus waits a frame.
    requestAnimationFrame(() => entryRef.current?.focus({ preventScroll: true }));
  }, []);

  // The stage sits at one spot in the tree whatever the panel shows, so a queue running out under it
  // never remounts it (and never drops out of full-screen).
  const ambient = ambientTrack != null ? <AmbientStage trackId={ambientTrack} onExit={exitAmbient} /> : null;

  return (
    <>
      {trackId == null ? (
        <div className={styles.panel}>
          <CenteredStage>
            <div className={styles.ghost} aria-hidden="true" />
            <h1 className={styles.emptyTitle}>{t((d) => d.player.nothingPlaying)}</h1>
            <p className={styles.emptyHint}>{t((d) => d.player.nothingPlayingHint)}</p>
            <HeartButton trackId={0} size={18} large disabledReason={t((d) => d.ratings.nothingPlaying)} />
          </CenteredStage>
          <div className={styles.emptySound}>
            <SoundMenu />
          </div>
          <div className={styles.emptyAmbient}>
            <AmbientButton disabled />
          </div>
        </div>
      ) : (
        <PlayerStage
          trackId={trackId}
          onNavigate={onNavigate}
          ambient={ambientTrack != null}
          compact={compact}
          onEnterAmbient={enterAmbient}
          entryRef={entryRef}
        />
      )}
      {ambient}
    </>
  );
}

/**
 * The playing stage: the two columns over the current cover, spread as a soft ambient glow behind both,
 * an aurora of drifting colour blooms above it, and the picked visualizer rising around the cover. Mounts
 * only with a real track id, so its id-typed cover hook never runs empty. The ambient layers sit under the
 * content, which carries the only lit mark. The queue sits on a frosted backing. A change of visualizer
 * dips the panel through its ground, and everything keyed to the visualizer follows the shown kind rather
 * than the pick. The visualizer sheet rises from the panel's bottom edge. While ambient mode is up, the
 * aurora, the visualizer and the sheet stand down here, so only the full-screen stage draws. The right
 * column shows the queue or the lyrics, as remembered; a stream always shows the queue.
 */
function PlayerStage({
  trackId,
  onNavigate,
  ambient,
  compact,
  onEnterAmbient,
  entryRef,
}: {
  trackId: number;
  onNavigate: (source: PlaybackSource) => void;
  ambient: boolean;
  compact: boolean;
  onEnterAmbient: () => void;
  entryRef: Ref<HTMLButtonElement>;
}) {
  const { cover, coverFor, loading } = useTrackCover(trackId, false, useStreamArtRev());
  const artStatus = coverStatus(trackId, coverFor, loading, cover != null);
  const coverSrc = cover?.src ?? null;
  // Shared with the aurora and the visualizer so they center on the art.
  const coverRef = useRef<HTMLSpanElement | null>(null);
  // The visible cover tile in either layout, which the visualizer reports to the scenes.
  const tileRef = useRef<HTMLSpanElement | null>(null);
  // The hero column, which the visualizer feathers off outside so the queue rows stay clear.
  const heroRef = useRef<HTMLDivElement | null>(null);
  // The seek bar, which the visualizer can rest on.
  const seekRef = useRef<HTMLDivElement | null>(null);
  // The source line and the title block, which the visualizer can quiet itself behind.
  const sourceRef = useRef<HTMLDivElement | null>(null);
  const textRef = useRef<HTMLDivElement | null>(null);
  const hushRefs = useMemo(() => [sourceRef, textRef], []);
  // The scrubber and the transport row's groups, which scenes may draw behind.
  const scrubberRef = useRef<HTMLDivElement | null>(null);
  const clusterRef = useRef<HTMLDivElement | null>(null);
  const leadingRef = useRef<HTMLDivElement | null>(null);
  const trailingRef = useRef<HTMLDivElement | null>(null);
  const controlRefs = useMemo(
    () => ({ seek: scrubberRef, transport: clusterRef, leading: leadingRef, trailing: trailingRef }),
    [],
  );
  // The panel carries the dip's opacity for the visualizer and the queue plate beneath it.
  const panelRef = useRef<HTMLDivElement | null>(null);
  const choice = useVisualizerChoice(coverSrc, artStatus, trackId, panelRef, "player");
  const { shown } = choice;
  useScreenReport("player", shown, false);
  const easedAurora = auroraEased(useVisualizersAllowed(), usePlayerVisualizer(), usePlayerVisualizerReactivity());
  const coverPosition = usePlayerCoverPosition();
  const corner = coverPosition === "corner";
  const place = corner ? "corner" : "center";
  // A plugin kind takes the art over only once its frame draws; under ambient this stage draws nothing.
  const drawing = usePluginDrawing("player", shown);
  const tile = ambient ? "show" : coverTileMode(shown, place, drawing);
  // Any drawn visualizer sits behind the labels, so they take the legible treatment while one runs.
  const legible = !ambient && shown !== "off";
  // A dark-only kind makes the panel a dark island in either theme.
  const darkOnly = isDarkOnly(shown);
  const scheme = panelScheme(darkOnly);
  const swap = useSchemeSwap(darkOnly);
  const column = usePlayerColumn();
  const isStream = useIsStream();
  const lyricsShown = column === "lyrics" && !isStream;

  return (
    <PanelSchemeContext.Provider value={scheme}>
      <div
        ref={panelRef}
        className={swap ? `${styles.panel} ${styles.view} ${swap}` : `${styles.panel} ${styles.view}`}
        {...schemeStamp(scheme)}
      >
        <CoverBackdrop src={coverSrc} className={styles.glow} />
        {ambient ? null : (
          <Aurora
            trackId={trackId}
            coverRef={coverRef}
            frameKey={coverPosition}
            coverless={artStatus === "coverless"}
            eased={easedAurora}
          />
        )}
        {ambient ? null : (
          <Visualizer
            choice={choice}
            trackId={trackId}
            coverRef={coverRef}
            tileRef={tileRef}
            place={place}
            frameKey={coverPosition}
            maskRef={heroRef}
            floorRef={seekRef}
            hushRefs={hushRefs}
            controlRefs={controlRefs}
          />
        )}
        <LegibilityScrim active={legible} floorRef={seekRef} />
        <div className={styles.content}>
          <PlayerHero
            trackId={trackId}
            onNavigate={onNavigate}
            coverRef={coverRef}
            tileRef={tileRef}
            heroRef={heroRef}
            seekRef={seekRef}
            sourceRef={sourceRef}
            textRef={textRef}
            controlRefs={controlRefs}
            tile={tile}
            edge={coverTileEdge(shown)}
            legible={legible}
            onEnterAmbient={onEnterAmbient}
            ambientRef={entryRef}
            noticeHere={!compact}
            corner={corner}
            waitingFor={ambient ? null : choice.loading}
          />
          {lyricsShown ? <LyricsColumn trackId={trackId} /> : <QueueList />}
        </div>
        {ambient || compact ? null : <VisualizerWarning floorRef={seekRef} />}
        {ambient ? null : <VisualizerSheet place="player" trackId={trackId} fallback={choice.fallback} loading={choice.loading} />}
      </div>
    </PanelSchemeContext.Provider>
  );
}
