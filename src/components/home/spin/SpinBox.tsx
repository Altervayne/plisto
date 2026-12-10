// -- Framework Imports --
import { useEffect, useMemo, useRef, useState } from "react";

// -- Icon Imports --
import { Dices, Play } from "lucide-react";

// -- Component Imports --
import { SpinKindToggles } from "./SpinKindToggles";
import { SpinStage } from "./SpinStage";

// -- Unit Imports --
import { SPIN } from "./spinMotion";
import { buildDeck, pickSpin } from "./spinPick";
import { SPIN_KINDS, kindsWhere, spinKinds, toggledConfig } from "./spinKinds";
import { spinCaption } from "./spinCaption";
import { leaveForPlayer } from "./leaveForPlayer";

// -- Hook Imports --
import { usePrefersReducedMotion } from "../../../hooks/usePrefersReducedMotion";
import { useItemActions } from "../items/useItemActions";
import { usePlayPlaylist } from "../../playlists/usePlayPlaylist";
import { useSpinPool } from "./useSpinPool";
import { useSpinRun } from "./useSpinRun";

// -- State Imports --
import { useRecentlyPlayedRead } from "../../../state/player/playHistory";
import { mayDraw, nextHeld, useSpinPick, useSpinSession } from "../../../state/home/spinSession";

// -- Type Imports --
import type { HomeBoxProps } from "../boxRegistry";
import type { HomeItem } from "../items/homeItem";
import type { LeaveHandle } from "./leaveForPlayer";
import type { SpinKind } from "./spinKinds";
import type { SpinItem } from "./spinPool";
import type { PlayFrom } from "../../../types";

// -- i18n Imports --
import { useT } from "../../../i18n";

// -- Style Imports --
import home from "../HomeBox.module.css";
import styles from "./Spin.module.css";

/** How many recent plays a draw steers away from. */
const RECENT_WINDOW = 50;

/** Where a play from the box came from, for the play log. */
const SPIN_FROM: PlayFrom = { kind: "spin" };

/** An album or single pick as the Home item a click acts on. */
function asHomeItem(item: SpinItem): HomeItem {
  return { ...item, kind: item.kind === "single" ? "single" : "album", album: null, genreIds: [], gone: false };
}

/**
 * Spin an album: one album, single or playlist held for the session, drawn on the shelf with its record
 * out. Spin draws another and runs the shelf to it; Play plays the pick, skipping a run in flight, and with
 * the player on hands over to the Player: the pick lifts and its cover flies to the Player's. The
 * head's toggles choose the kinds that take part and are saved with the box. The pick is drawn in an
 * effect, never in render, so a return to Home shows the same one. The picker's preview holds its pick
 * locally and never writes the session, so a box added after it draws its own.
 */
export function SpinBox({ box, configure, onNavigate, preview = false }: HomeBoxProps) {
  const t = useT();
  const reduced = usePrefersReducedMotion();
  const { pools, loaded } = useSpinPool();
  const run = useSpinRun<SpinItem>();
  const actions = useItemActions(onNavigate);
  const holdInSession = useSpinSession((s) => s.hold);

  const kinds = spinKinds(box.config);
  const has = kindsWhere((kind) => pools[kind].length > 0);
  const on = kindsWhere((kind) => kinds[kind] && has[kind]);
  // The flags as one string, so the pool is rebuilt only when a kind turns on or off.
  const flags = SPIN_KINDS.map((kind) => (on[kind] ? "1" : "0")).join("");
  const enabled = useMemo(
    () => SPIN_KINDS.flatMap((kind, i) => (flags[i] === "1" ? pools[kind] : [])),
    [pools, flags],
  );
  const byKey = useMemo(
    () => new Map(SPIN_KINDS.flatMap((kind) => pools[kind]).map((item) => [item.key, item] as const)),
    [pools],
  );
  const history = useRecentlyPlayedRead(RECENT_WINDOW);
  const recent = useMemo(() => new Set(history.rows.map((row) => row.id)), [history.rows]);

  const sessionKey = useSpinPick(box.id);
  const [previewKey, setPreviewKey] = useState<string | null>(null);
  const heldKey = preview ? previewKey : sessionKey;
  const held = heldKey != null ? (byKey.get(heldKey) ?? null) : null;
  const playlist = usePlayPlaylist(held?.kind === "playlist" ? held.id : -1, SPIN_FROM);

  // The draw keeps a pick that is still in the library. It waits for the library and the recent plays,
  // and a pick that left the library mid-run is redrawn once the run has landed.
  useEffect(() => {
    if (!mayDraw({ libraryLoaded: loaded, historyRead: history.resolved, running: run.busy })) return;
    const draw = () => pickSpin(enabled, recent, null, Math.random)?.key ?? null;
    const next = nextHeld(heldKey, (key) => byKey.has(key), draw);
    if (next === heldKey) return;
    if (preview) setPreviewKey(next);
    else holdInSession(box.id, next);
  }, [loaded, history.resolved, run.busy, heldKey, byKey, enabled, recent, preview, box.id, holdInSession]);

  // The shelf at rest is laid again only when the pick or the kinds taking part change, never mid-run.
  const latest = useRef({ enabled, held });
  latest.current = { enabled, held };
  const poolKey = useMemo(() => enabled.map((item) => item.key).join(" "), [enabled]);
  useEffect(() => {
    const { enabled: pool, held: pick } = latest.current;
    run.rest(buildDeck(pool, pick, 0, Math.random));
    // `run.rest` reads refs only; the deck follows the pool's members and the held key.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [poolKey, heldKey]);

  const spin = () => {
    if (run.isBusy()) return;
    const next = pickSpin(enabled, recent, heldKey, Math.random);
    if (!next) return;
    if (preview) setPreviewKey(next.key);
    else holdInSession(box.id, next.key);
    const deck = reduced
      ? buildDeck(enabled, next, 0, Math.random)
      : buildDeck(enabled, next, SPIN.passes, Math.random, run.window());
    run.spin(deck, reduced);
  };

  const leaving = useRef<LeaveHandle | null>(null);
  const play = () => {
    if (leaving.current) {
      leaving.current.hurry();
      return;
    }
    run.skip();
    if (!held) return;
    if (held.kind !== "playlist") actions.activate(asHomeItem(held), SPIN_FROM);
    else if (actions.plays) playlist.play();
    else onNavigate({ playlist: held.id });
    // The Player takes over only when something started playing.
    const started = held.kind === "playlist" ? playlist.playable : held.trackIds.length > 0;
    if (preview || !actions.plays || !started) return;
    const stage = run.stageRef.current;
    const folded = stage?.hasAttribute("data-folded") ?? true;
    leaving.current = leaveForPlayer({
      reduced,
      stage,
      face: folded ? null : (stage?.querySelector<HTMLElement>(`[data-front] .${styles.face}`) ?? null),
      lift: run.lift,
      skipLift: run.skip,
      navigate: () => onNavigate("player"),
    });
  };

  const toggle = (kind: SpinKind) => {
    if (!run.isBusy()) configure(toggledConfig(box.config, kind));
  };

  // Two different reasons: the library holds nothing to spin, or every kind is turned off. Neither shows
  // before the library has loaded.
  const anyKind = has.album || has.single || has.playlist;
  let reason = "";
  if (loaded && !anyKind) reason = t((d) => d.home.spin.nothingReason);
  else if (loaded && enabled.length === 0) reason = t((d) => d.home.spin.allOff);
  const caption = loaded && (held || !anyKind) ? spinCaption(held, t) : null;

  return (
    <div className={styles.box}>
      <div className={styles.head}>
        <span className={home.label}>{t((d) => d.home.spinLabel)}</span>
        <SpinKindToggles on={on} has={has} onToggle={toggle} />
      </div>
      <SpinStage run={run} onSkip={run.skip} />
      <div className={styles.foot}>
        <div className={styles.caption} aria-live="polite" data-hidden={caption && run.captionShown ? undefined : ""}>
          {caption ? (
            <>
              <span className={styles.kicker}>{caption.kicker}</span>
              <span className={styles.title}>{caption.title}</span>
              <span className={styles.line}>{caption.line}</span>
            </>
          ) : null}
        </div>
        <div className={styles.actions}>
          {reason ? <span className={styles.reason}>{reason}</span> : null}
          <button type="button" className={styles.play} disabled={!held} onClick={play}>
            <Play size={14} strokeWidth={2} aria-hidden="true" />
            {t((d) => d.home.spin.play)}
          </button>
          <button type="button" className={styles.spin} disabled={run.busy || enabled.length === 0} onClick={spin}>
            <Dices size={15} strokeWidth={2} aria-hidden="true" />
            {t((d) => d.home.spin.spin)}
          </button>
        </div>
      </div>
    </div>
  );
}
