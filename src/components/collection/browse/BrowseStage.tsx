// -- Framework Imports --
import { useCallback, useEffect, useRef, useState, useSyncExternalStore } from "react";
import type { CSSProperties, ReactNode } from "react";

// -- Component Imports --
import { BrowseListenCard } from "./BrowseListenCard";
import { BrowseShelf } from "./BrowseShelf";
import { BrowseRail } from "./BrowseRail";
import { BrowseInfo } from "./BrowseInfo";
import { BrowseTrackList } from "./BrowseTrackList";
import { BrowseRecordMenu } from "./BrowseRecordMenu";
import { EmptyState } from "../../common/EmptyState";
import { SleeveGatefold } from "./sleeve/SleeveGatefold";

// -- Hook Imports --
import { useRecordActions } from "./useRecordActions";
import { useLinger } from "./linger/useLinger";
import { useBrowseDecide } from "./useBrowseDecide";
import { useRecordPull } from "./needle/useRecordPull";
import { useSleeveBack } from "./sleeve/useSleeveBack";

// -- State Imports --
import { useOrganizeEnabled, usePlayerEnabled } from "../../../state/player/store";
import { useBrowseRecordSlide, useBrowseSnippet } from "../../../state/preferences/store";
import { useBrowseSnippetStore } from "../../../state/collection/browseSnippet";

// -- Utils Imports --
import { isFarJump } from "./shelfLayout";
import { resolveFocus } from "./browseFocus";
import { browseReadout } from "./browseReadout";
import { recordLabel } from "./browseRecord";
import { slideMay } from "./linger/silencePolicy";
import { SPIN, phaseMs } from "../../home/spin/spinMotion";

// -- Type Imports --
import type { BrowseOrder } from "./browseOrder";
import type { ShelfDust } from "./dust/dustLevel";
import type { AlbumRow } from "../../../types";

// -- i18n Imports --
import { useT } from "../../../i18n";

// -- Style Imports --
import styles from "./BrowseView.module.css";

/** How long the focus rests before the live region names it, so a fast scrub reads only where it lands. */
const ANNOUNCE_MS = 250;

const REDUCED_MOTION = "(prefers-reduced-motion: reduce)";

function subscribeReducedMotion(onChange: () => void): () => void {
  const query = window.matchMedia(REDUCED_MOTION);
  query.addEventListener("change", onChange);
  return () => query.removeEventListener("change", onChange);
}

const readReducedMotion = (): boolean => window.matchMedia(REDUCED_MOTION).matches;

/** The Spin's lift numbers, which Play's lift on the shelf shares. */
const LIFT_STYLE = {
  "--lift-ms": `${phaseMs(SPIN.liftMs)}ms`,
  "--lift-scale": String(1 + SPIN.liftGrow),
  "--lift-turn": `${SPIN.liftTurn}deg`,
} as CSSProperties;

export interface BrowseStageProps {
  order: BrowseOrder;
  /** Names the current year in the "earlier this year" group. */
  nowYear: number;
  /** The album the shelf rests on; it resolves to an index in `order` on every render. */
  focusId: number | null;
  onFocusId: (albumId: number) => void;
  /** Grouped by genre: the info says why the record files where it does. */
  filed: boolean;
  /** The toolbar over the shelf, handed the focused record's place readout. */
  toolbar: (readout: string) => ReactNode;
  /** A quiet line under the focused record's meta. */
  infoNote?: (album: AlbumRow) => string | null;
  /** Dust on the sleeves; without it every sleeve stays clean. */
  dust?: ShelfDust;
  onOpenPlayer: () => void;
  /** Brings this shelf back after Escape cancels a flight that already reached the Player. */
  onBackToBrowse: () => void;
}

/**
 * A Browse shelf over a ready order: the toolbar slot, the shelf and its rail, and under the shelf the
 * focused record's text, actions and track list; its menu hands it to a wall or the queue. The focus is
 * an album id held by the caller and resolves to an index in the order on every render, so a regroup or
 * a rename keeps the same record; when it leaves the order the record now at its old index takes the
 * focus. Resting on a record slides its record out, and pulling it further reaches the tonearm for a
 * needle drop; any move puts it back and starts over. Turn over opens the focused sleeve to its back
 * over the shelf; while it is open the record stays in and the shelf holds still. Reduced motion
 * swaps the tilted shelf for a flat strip with no record. Play on the front record lifts it and flies its
 * cover into the Player.
 */
export function BrowseStage({
  order,
  nowYear,
  focusId,
  onFocusId,
  filed,
  toolbar,
  infoNote,
  dust,
  onOpenPlayer,
  onBackToBrowse,
}: BrowseStageProps) {
  const t = useT();
  const reduced = useSyncExternalStore(subscribeReducedMotion, readReducedMotion);
  const stageRef = useRef<HTMLDivElement | null>(null);
  const [fadeSeq, setFadeSeq] = useState(0);
  const [announcement, setAnnouncement] = useState("");
  const [menuAt, setMenuAt] = useState<{ x: number; y: number } | null>(null);
  const player = usePlayerEnabled();
  const organize = useOrganizeEnabled();
  const slide = useBrowseRecordSlide();
  const snippet = useBrowseSnippet();

  const count = order.items.length;
  // The index the shelf last rested on: where a removed focus lands instead of snapping to the start.
  const restedAt = useRef<number | null>(null);
  const focus = resolveFocus(order.offsetOf, count, focusId, restedAt.current);
  const focused = count === 0 ? null : order.items[focus];
  useEffect(() => {
    if (count > 0) restedAt.current = focus;
  }, [count, focus]);
  // A focus that fell back to a neighbour becomes the stored one, so later changes follow it.
  useEffect(() => {
    if (focused && focused.id !== focusId) onFocusId(focused.id);
  }, [focused, focusId, onFocusId]);
  const actions = useRecordActions(focused);
  const sleeve = useSleeveBack(
    focused?.id ?? null,
    actions.tracks.map((track) => track.track_id),
  );
  // An open sleeve takes the slide away, which puts the record back in and silences its snippet.
  const lingerSlide = slide && !sleeve.open;
  const linger = useLinger({ front: focused?.id ?? null, slide: lingerSlide, sound: snippet, motion: !reduced });
  const { stir, stop: stopLinger } = linger;
  const decider = useBrowseDecide({
    album: focused,
    reduced,
    stageRef,
    linger,
    open: actions.open,
    onOpenPlayer,
    onBackToBrowse,
    onStart: dust?.wipe,
  });
  const { leaving } = decider;
  const needle = useRecordPull({
    albumId: focused?.id ?? null,
    single: focused?.kind === "single",
    tracks: actions.tracks,
    out: linger.out,
    enabled: player && slideMay({ slide: lingerSlide, reduced }),
    playerEnabled: player,
    slide,
    stopLinger,
  });
  // Play takes the album from the needle as it is: a playing drop carries on in place.
  const play = (event?: { detail: number }) => {
    needle?.settle();
    decider.decide(event);
  };
  // The menu only ever opens on the focused record, so its Play flies like the others.
  const menuActions = { ...actions, play: () => play() };
  // A row's play cuts the snippet first, so a stop never lands on the track it starts.
  const playRow = (index: number) => {
    stopLinger();
    actions.playFrom(index);
  };
  // Outside the listbox, so the option's own name never swallows it. It stays through the fade-out,
  // so a snippet is announced once.
  const previewing = useBrowseSnippetStore((s) => s.view?.title ?? null);

  // The menu belongs to the focused record alone: a move closes it.
  const focusedId = focused?.id ?? null;
  const { close: closeSleeveBack } = sleeve;
  useEffect(() => {
    setMenuAt(null);
    closeSleeveBack();
  }, [focusedId, closeSleeveBack]);

  const focusStage = useCallback(() => stageRef.current?.focus({ preventScroll: true }), []);

  const closeSleeve = useCallback(() => {
    closeSleeveBack();
    focusStage();
  }, [closeSleeveBack, focusStage]);
  const turnSleeve = () => {
    if (sleeve.open) {
      closeSleeve();
      return;
    }
    if (leaving()) return;
    setMenuAt(null);
    sleeve.turn();
  };

  const onMenu = useCallback((x: number, y: number) => setMenuAt({ x, y }), []);
  const closeMenu = useCallback(() => {
    setMenuAt(null);
    stageRef.current?.focus({ preventScroll: true });
  }, []);

  const moveTo = useCallback(
    (index: number, jump: boolean) => {
      const target = order.items[index];
      if (!target || leaving()) return;
      stir();
      if (index !== focus && (jump || isFarJump(focus, index))) setFadeSeq((n) => n + 1);
      onFocusId(target.id);
    },
    [order, focus, onFocusId, stir, leaving],
  );

  const onJump = (index: number) => {
    stageRef.current?.focus({ preventScroll: true });
    moveTo(index, true);
  };

  const untitled = t((d) => d.albums.untitled);
  const spoken = focused ? recordLabel(focused, untitled) : "";
  useEffect(() => {
    const timer = window.setTimeout(() => setAnnouncement(spoken), ANNOUNCE_MS);
    return () => window.clearTimeout(timer);
  }, [spoken]);

  return (
    <div className={styles.browse} style={LIFT_STYLE} data-lifting={decider.lifting ? "" : undefined}>
      {toolbar(browseReadout(order, focus, nowYear, t))}
      <BrowseListenCard reduced={reduced} onAnswered={focusStage} />
      {count === 0 ? (
        <div className={styles.empty}>
          <EmptyState
            tone="idle"
            title={t((d) => d.albums.emptyTitle)}
            line={t((d) => d.albums.emptyLine)}
          />
        </div>
      ) : (
        <div className={styles.body}>
          <BrowseShelf
            order={order}
            focus={focus}
            reduced={reduced}
            fadeSeq={fadeSeq}
            nowYear={nowYear}
            stageRef={stageRef}
            record={slideMay({ slide, reduced })}
            recordOut={linger.out}
            lifted={decider.lifting}
            dust={dust}
            needle={needle}
            onFocus={moveTo}
            onActivate={play}
            onStir={stir}
            onMenu={onMenu}
            onTurn={turnSleeve}
            sleeveOpen={sleeve.open}
          />
          {focused ? (
            <>
              <BrowseInfo
                album={focused}
                tracks={actions.tracks}
                filed={filed}
                note={infoNote?.(focused) ?? null}
                player={player}
                organize={organize}
                onPlay={play}
                onOpen={actions.open}
                onSelect={actions.select}
                onTurn={turnSleeve}
              />
              <BrowseTrackList
                key={focused.id}
                tracks={actions.tracks}
                reduced={reduced}
                onPlayFrom={player ? playRow : undefined}
              />
              <BrowseRecordMenu
                album={focused}
                at={menuAt}
                actions={menuActions}
                player={player}
                organize={organize}
                onClose={closeMenu}
              />
            </>
          ) : null}
          <BrowseRail order={order} focus={focus} nowYear={nowYear} onJump={onJump} />
        </div>
      )}
      {focused ? (
        <SleeveGatefold
          album={focused}
          tracks={actions.tracks}
          sleeve={sleeve}
          reduced={reduced}
          onClose={closeSleeve}
        />
      ) : null}
      <div className={styles.announcer} aria-live="polite">
        {previewing != null ? t((d) => d.collection.browseListening, { track: previewing }) : ""}
      </div>
      <div className={styles.announcer} aria-live="polite">
        {announcement}
      </div>
    </div>
  );
}
