// -- Framework Imports --
import { useEffect, useMemo, useRef, useState } from "react";
import { createPortal } from "react-dom";

// -- Icon Imports --
import { Minimize2, Waves } from "lucide-react";

// -- Component Imports --
import { Aurora } from "../Aurora";
import { AmbientIdentity } from "./AmbientIdentity";
import { AmbientLyricBox, useLyricBoxShown } from "./AmbientLyricBox";
import { AmbientTransport } from "./AmbientTransport";
import { CoverPositionToggle } from "../CoverPositionToggle";
import { IconButton } from "../../common/IconButton";
import { KaraokeToggle } from "./KaraokeToggle";
import { SweepToggle } from "./SweepToggle";
import { LegibilityScrim } from "../LegibilityScrim";
import { SeekBar } from "../SeekBar";
import { Tooltip } from "../../common/Tooltip";
import { UpNextGlance } from "./UpNextGlance";
import { VisualizerSheet } from "../visualizers/sheet/VisualizerSheet";
import { Visualizer } from "../visualizers/Visualizer";
import { Volume } from "../Volume";

// -- Hook Imports --
import { ambientCycleTarget } from "./ambientCycle";
import { ambientFrameKey, ambientPlace, rowLifted } from "./ambientPlace";
import { useAmbientIdle } from "./useAmbientIdle";
import { useAmbientKeys } from "./useAmbientKeys";
import { useFullscreen } from "./useFullscreen";
import { useCoverFlip } from "../useCoverFlip";
import { useHeldWhileLoading } from "./useHeldWhileLoading";
import { coverStatus } from "../../tracks/coverStatus";
import { useTrackCover } from "../../tracks/useTrackCover";
import { useVisualizerChoice } from "../visualizers/useVisualizerChoice";
import { StageLoading } from "../visualizers/StageLoading";
import { STAGE_CUE_MS, useLoadingCue } from "../visualizers/useLoadingCue";
import { useVisualizerPick } from "../visualizers/useVisualizerPick";

// -- State Imports --
import {
  useAmbientCoverPosition,
  useSetAmbientCoverPosition,
  useVisualizerCatalog,
} from "../../../state/preferences/store";
import { usePlayerActions, usePlayerStatus, useSeatedStream } from "../../../state/player/store";
import { useKaraoke } from "../../../state/player/useKaraoke";
import { useScreenReport } from "../../../state/player/screenReport";
import { useLyrics } from "../../../state/player/useLyrics";
import { showsScrubber, waitingPhase } from "../../../state/player/streamView";
import { coverTileEdge, coverTileMode, isDarkOnly, type VisualizerKind } from "../../../state/player/visualizerKind";
import { usePluginDrawing } from "../../../state/player/pluginVis/frameCache";
import { useVisualizerSheet, useVisualizerSheetOpen } from "../../../state/player/visualizerSheet";
import { useVisualizersAllowed } from "../../../state/player/visualizerWarning";

// -- Local Imports --
import { panelScheme, useSchemeSwap } from "../panelScheme";
import { PanelSchemeContext, schemeStamp } from "../../../theme/scheme";
import { kindName } from "../visualizers/kindName";
import { waitWord } from "../streamWords";

// -- i18n Imports --
import { useT } from "../../../i18n";

// -- Style Imports --
import styles from "./AmbientStage.module.css";

// How long the exit hint shows on entry, and the visualizer name after a cycle.
const HINT_MS = 3000;
const TOAST_MS = 1500;

/**
 * Ambient mode: the now-playing track over the whole screen in OS full-screen, the cover and the title
 * either side by side in the middle or small in the top-left corner, with the aurora and the picked
 * visualizer filling the stage. The chrome (seek, transport, volume, up next) and the exit control fade
 * after a few idle seconds; the title and artist stay. Escape or the exit control leaves, restoring the
 * window; V cycles the visualizer and the waves button opens the picker sheet, which floats above the
 * chrome, lifts the cover or the anchor, and keeps the chrome awake.
 *
 * `trackId` is the track on show, which outlives the queue: when the last track ends the stage stays on
 * it in its paused look. The app beneath goes inert while the stage is up, so focus never wanders under it.
 *
 * Centered, the cover is the frame the visualizers and the aurora center on, and with the lyric box shown
 * the row rises to leave it room underneath. In the corner they frame themselves on an invisible anchor at
 * a full cover's size in the middle of the stage, not on the corner tile, which sits over the stage like
 * the chrome. Karaoke mode (a mic switch beside the visualizer button) always takes the corner, shrinks the
 * tile and gives the lyric box the stage; the position switch reads locked meanwhile. Either switch plays
 * the move when it moves the cover; a change from Settings or karaoke ending on its own just switches.
 * Every layout fact that moves the tile changes the visualizers' frame key, so the scenes follow the
 * visible cover.
 */
export function AmbientStage({ trackId, onExit }: { trackId: number; onExit: () => void }) {
  const stream = useSeatedStream();
  const wait = stream ? waitingPhase(stream.state) : null;
  const { cover, coverFor, loading } = useTrackCover(trackId, false, stream?.art_rev ?? 0);
  const artStatus = coverStatus(trackId, coverFor, loading, cover != null);
  const coverSrc = cover?.src ?? null;
  // The stage carries the dip's opacity for the visualizer.
  const stageRef = useRef<HTMLDivElement | null>(null);
  const choice = useVisualizerChoice(coverSrc, artStatus, trackId, stageRef, "ambient");
  const { shown, picked } = choice;
  const pick = useVisualizerPick(trackId);
  const catalog = useVisualizerCatalog();
  const status = usePlayerStatus();
  const actions = usePlayerActions();
  const sheetOpen = useVisualizerSheetOpen();
  const allowed = useVisualizersAllowed();
  const { faded, wake } = useAmbientIdle(sheetOpen);
  // Karaoke and the lyric box hold through the next track's lyrics loading, so the layout stays put.
  const lyricsLoading = useLyrics(trackId).shape === "loading";
  const karaoke = useHeldWhileLoading(useKaraoke(trackId).active, lyricsLoading);
  useScreenReport("ambient", shown, karaoke);
  const position = useAmbientCoverPosition();
  const setPosition = useSetAmbientCoverPosition();
  const place = ambientPlace(position, karaoke);
  const centered = place === "center";
  const lyricBox = useHeldWhileLoading(useLyricBoxShown(trackId), lyricsLoading);
  const frameKey = ambientFrameKey({ place, karaoke, lyricBox, sheetOpen });
  // A plugin kind takes the art over only once its frame draws.
  const tile = coverTileMode(shown, place, usePluginDrawing("ambient", shown));
  const t = useT();
  // The frame: the cover when centered, the anchor in the corner. The tile is always the visible cover.
  const coverRef = useRef<HTMLSpanElement | null>(null);
  const tileRef = useRef<HTMLSpanElement | null>(null);
  // The seek bar the visualizer rests on, and the words it quiets itself behind.
  const seekRef = useRef<HTMLDivElement | null>(null);
  const textRef = useRef<HTMLDivElement | null>(null);
  const hushRefs = useMemo(() => [textRef], []);
  const flip = useCoverFlip(!centered, [textRef], coverRef, tileRef);
  // The lyric box's fixed rect, which the visualizer quiets itself behind whatever the line says.
  const lyricBoxRef = useRef<HTMLDivElement | null>(null);
  const hushBoxRefs = useMemo(() => [lyricBoxRef], []);
  // The control groups the visualizer reports to the scenes; they fade with the chrome.
  const scrubberRef = useRef<HTMLDivElement | null>(null);
  const clusterRef = useRef<HTMLDivElement | null>(null);
  const rightRef = useRef<HTMLDivElement | null>(null);
  const glanceRef = useRef<HTMLDivElement | null>(null);
  const controlRefs = useMemo(
    () => ({ seek: scrubberRef, transport: clusterRef, trailing: rightRef, upNext: glanceRef }),
    [],
  );
  const [hint, setHint] = useState(true);
  const [toast, setToast] = useState<{
    label: string;
    kind: VisualizerKind;
    id: number;
    gone: boolean;
  } | null>(null);
  // The toast gives its place to the loading notice, then reads and fades once its kind draws.
  const toastWaits = toast != null && toast.kind === choice.loading;
  const noticeUp = useLoadingCue(choice.loading, STAGE_CUE_MS);

  useFullscreen();

  // Hold focus on the stage and keep it out of the app underneath.
  useEffect(() => {
    const root = document.getElementById("root");
    if (root) root.inert = true;
    stageRef.current?.focus({ preventScroll: true });
    return () => {
      if (root) root.inert = false;
    };
  }, []);

  useEffect(() => {
    const timer = window.setTimeout(() => setHint(false), HINT_MS);
    return () => window.clearTimeout(timer);
  }, []);

  // The name shows, then fades where it sits; a new cycle remounts it by id.
  useEffect(() => {
    if (!toast || toast.gone || toastWaits) return;
    const timer = window.setTimeout(() => setToast((was) => was && { ...was, gone: true }), TOAST_MS);
    return () => window.clearTimeout(timer);
  }, [toast, toastWaits]);

  const cycle = () => {
    const next = ambientCycleTarget(allowed, catalog, picked);
    if (next == null) return;
    // The suffix says the pick holds for this album only, which is true when it set a default aside.
    const setAside = pick(next).override != null;
    const name = kindName(next, t);
    const label = name + (setAside ? t((d) => d.player.visualizerToastSuffix) : "");
    setToast((was) => ({ label, kind: next, id: (was?.id ?? 0) + 1, gone: false }));
    // The name takes the hint's place at the top centre.
    setHint(false);
    wake();
  };

  useAmbientKeys({ stage: stageRef, onExit, onCycle: cycle, onTogglePlay: actions.toggle, onWake: wake });

  const fade = faded ? "" : undefined;
  // A dark-only kind makes the stage a dark island in either theme.
  const darkOnly = isDarkOnly(shown);
  const scheme = panelScheme(darkOnly);
  const swap = useSchemeSwap(darkOnly);
  // Until the flash notice is acknowledged the button is inert; its tooltip points to the Player's notice.
  const waves = (
    <IconButton
      aria-label={t((d) => d.player.visualizer)}
      onClick={(e) => useVisualizerSheet.getState().toggle(e.currentTarget)}
      aria-disabled={allowed ? undefined : true}
      aria-haspopup="menu"
      aria-expanded={sheetOpen}
    >
      <Waves size={20} strokeWidth={1.8} />
    </IconButton>
  );
  const visualizerButton = allowed ? waves : <Tooltip label={t((d) => d.player.warnElsewhereTip)}>{waves}</Tooltip>;

  return createPortal(
    <PanelSchemeContext.Provider value={scheme}>
      <div
        ref={stageRef}
        className={swap ? `${styles.stage} ${swap}` : styles.stage}
        tabIndex={-1}
        role="region"
        aria-label={t((d) => d.player.ambientMode)}
        {...schemeStamp(scheme)}
        data-cover={centered ? "centered" : "corner"}
        data-faded={fade}
        data-legible={shown !== "off" ? "" : undefined}
        onPointerMove={wake}
        onPointerDown={wake}
      >
        <Aurora
          trackId={trackId}
          coverRef={coverRef}
          frameKey={frameKey}
          coverless={artStatus === "coverless"}
          eased
        />
        <Visualizer
          choice={choice}
          trackId={trackId}
          ambient
          coverRef={coverRef}
          tileRef={tileRef}
          place={place}
          frameKey={frameKey}
          floorRef={seekRef}
          hushRefs={hushRefs}
          hushBoxRefs={hushBoxRefs}
          controlRefs={controlRefs}
        />
        <LegibilityScrim active={shown !== "off"} floorRef={seekRef} ambient faded={faded} />

        {centered ? null : (
          <div className={styles.body}>
            <span ref={coverRef} className={styles.anchor} data-cover-anchor="" aria-hidden="true" />
          </div>
        )}
        <AmbientIdentity
          trackId={trackId}
          coverSrc={coverSrc}
          faded={faded}
          centered={centered}
          karaoke={karaoke}
          lifted={sheetOpen}
          lyrics={rowLifted(place, lyricBox)}
          textRef={textRef}
          tileRef={flip.tileRef}
          tile={tile}
          edge={coverTileEdge(shown)}
        />
        <AmbientLyricBox trackId={trackId} boxRef={lyricBoxRef} />

        <div className={styles.pill} data-gone={hint && !noticeUp ? undefined : ""} aria-hidden={!hint || noticeUp}>
          <kbd className={styles.kbd}>{t((d) => d.shortcuts.keys.esc)}</kbd>
          {t((d) => d.player.ambientExitHint)}
        </div>
        <StageLoading loading={choice.loading} />
        {toast && !noticeUp ? (
          <div
            key={toast.id}
            className={styles.pill}
            data-gone={toast.gone ? "" : undefined}
            role="status"
          >
            <Waves size={15} strokeWidth={1.8} aria-hidden="true" />
            <span>
              {t((d) => d.player.visualizerToast, { name: toast.label })}
            </span>
          </div>
        ) : null}

        <div className={styles.exit} data-faded={fade}>
          <kbd className={styles.kbd}>{t((d) => d.shortcuts.keys.esc)}</kbd>
          <IconButton aria-label={t((d) => d.player.exitAmbient)} onClick={onExit}>
            <Minimize2 size={20} strokeWidth={1.8} />
          </IconButton>
        </div>

        <VisualizerSheet place="ambient" trackId={trackId} fallback={choice.fallback} loading={choice.loading} />

        <div className={styles.chrome} data-faded={fade}>
          <div ref={seekRef} className={styles.seek}>
            <SeekBar
              trackKey={trackId}
              position={status.position_secs}
              duration={status.duration_secs}
              onSeek={actions.seek}
              listenedOnly={stream != null && !showsScrubber(stream, status.duration_secs)}
              note={wait ? waitWord(t, wait) : null}
              scrubberRef={scrubberRef}
            />
          </div>
          <div className={styles.row}>
            <UpNextGlance active={status.track_id != null && stream == null} glanceRef={glanceRef} />
            <AmbientTransport clusterRef={clusterRef} />
            <div ref={rightRef} className={styles.right}>
              <CoverPositionToggle
                corner={!centered}
                onChange={setPosition}
                onBeforeChange={flip.capture}
                lockedReason={karaoke ? t((d) => d.player.karaoke.needsCorner) : undefined}
              />
              {/* Karaoke moves the cover only away from or back to the centered row. */}
              <KaraokeToggle trackId={trackId} onBeforeChange={position === "centered" ? flip.capture : undefined} />
              <SweepToggle trackId={trackId} />
              {visualizerButton}
              <Volume volume={status.volume} />
            </div>
          </div>
        </div>
      </div>
    </PanelSchemeContext.Provider>,
    document.body,
  );
}
