// -- Framework Imports --
import {
  useCallback,
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
} from "react";

// -- Component Imports --
import { SpinSleeve } from "./SpinSleeve";

// -- Unit Imports --
import {
  REACH,
  SPIN,
  liftPose,
  recordPose,
  shelfStretch,
  sleevePose,
} from "./spinMotion";
import { requestDeckArt } from "./spinArt";

// -- Type Imports --
import type { SleeveParts } from "./SpinSleeve";
import type { SpinArt } from "./spinArt";
import type { SpinItem } from "./spinPool";
import type { SpinRun } from "./useSpinRun";

// -- Style Imports --
import styles from "./Spin.module.css";

/** Below this stage height the shelf has no room and hides; the caption and buttons stay. */
const MIN_STAGE = 110;

/** The room kept above and below the front sleeve. */
const STAGE_PAD = 12;

/** Positions every registered sleeve for the run's current motion. Sleeves out of reach are hidden. */
function drawShelf(
  sleeves: Map<number, SleeveParts>,
  run: SpinRun<SpinItem>,
  size: number,
  stretch: number,
): void {
  const m = run.motion.current;
  const lo = Math.floor(m.p) - REACH;
  const hi = Math.ceil(m.p) + REACH;
  const blur = m.blur > 0.05 ? `blur(${m.blur.toFixed(2)}px)` : "";
  const lift = liftPose(m.lift);
  for (const [i, parts] of sleeves) {
    const { root, record, vinyl, veil } = parts;
    if (i < lo || i > hi) {
      // The record too: its own visibility outranks the hidden sleeve, so a record left out by the last
      // deck would show through on the sleeve that now holds that index.
      root.style.visibility = "hidden";
      record.style.visibility = "hidden";
      continue;
    }
    const pose = sleevePose(i, m.p, m.target, m.f, size, m.drop, stretch);
    const pick = i === m.target;
    root.style.visibility = "";
    root.style.transform =
      `translate3d(${pose.x.toFixed(2)}px, ${pose.y.toFixed(2)}px, ${pose.z.toFixed(2)}px) ` +
      `rotateY(${pose.rotation.toFixed(2)}deg)` +
      (pick && m.lift > 0 ? ` scale(${lift.scale.toFixed(4)})` : "");
    root.style.opacity = (pick ? pose.opacity : pose.opacity * lift.others).toFixed(3);
    root.style.filter = blur;
    veil.style.opacity = pose.veil.toFixed(3);
    if (pose.front) root.dataset.front = "";
    else delete root.dataset.front;
    const out = pick ? m.slide + lift.slide : 0;
    const { dx, turn } = recordPose(out, size);
    record.style.transform = `translateX(${dx.toFixed(2)}px)`;
    record.style.visibility = out > 0.001 ? "visible" : "hidden";
    vinyl.style.transform = `rotate(${(turn + (pick ? lift.turn : 0)).toFixed(2)}deg)`;
  }
}

/**
 * The shelf: the deck's sleeves in 3D, drawn by the run each frame through refs. It measures its own
 * size once per resize to size the sleeves and spread the shelf, and requests the deck's covers whenever a new deck lands,
 * so a spin's covers load as it starts. A click on it skips a run in flight.
 */
export function SpinStage({
  run,
  onSkip,
}: {
  run: SpinRun<SpinItem>;
  onSkip: () => void;
}) {
  const sleeves = useRef(new Map<number, SleeveParts>());
  const [stage, setStage] = useState({ width: 0, height: 0 });
  const { height } = stage;
  const [art, setArt] = useState<ReadonlyMap<string, SpinArt>>(new Map());
  const artRef = useRef(art);
  artRef.current = art;

  const size = Math.max(0, Math.min(SPIN.sleeve, height - 2 * STAGE_PAD));
  const folded = height < MIN_STAGE;
  const stretch = shelfStretch(stage.width, size);

  const register = useCallback((index: number, parts: SleeveParts | null) => {
    if (parts) sleeves.current.set(index, parts);
    else sleeves.current.delete(index);
  }, []);

  useLayoutEffect(() => {
    const el = run.stageRef.current;
    if (!el) return;
    const measure = () => {
      const width = el.clientWidth;
      const height = el.clientHeight;
      setStage((prev) =>
        prev.width === width && prev.height === height
          ? prev
          : { width, height },
      );
    };
    measure();
    const observer = new ResizeObserver(measure);
    observer.observe(el);
    return () => observer.disconnect();
  }, [run.stageRef]);

  // Every commit (a new deck, new art, a resize) hands the run a draw over the current sleeves and lays
  // them out before paint, so a fresh sleeve never shows at the origin.
  useLayoutEffect(() => {
    const draw = () => drawShelf(sleeves.current, run, size, stretch);
    run.drawRef.current = draw;
    draw();
  });

  useEffect(() => {
    let live = true;
    void requestDeckArt(run.deck, artRef.current).then((fresh) => {
      if (!live || fresh.size === 0) return;
      // Art for items no longer on the shelf is dropped, so a cover changed since is read again next time.
      const keys = new Set(
        run.deck.flatMap((item) => (item ? [item.key] : [])),
      );
      setArt(
        (prev) =>
          new Map([...[...prev].filter(([key]) => keys.has(key)), ...fresh]),
      );
    });
    return () => {
      live = false;
    };
  }, [run.deck]);

  return (
    <div
      ref={run.stageRef}
      className={styles.stage}
      data-folded={folded ? "" : undefined}
      aria-hidden="true"
      onClick={onSkip}
    >
      <div
        className={styles.plane}
        style={{ ["--sleeve" as string]: `${size}px` }}
      >
        {run.deck.map((item, i) => (
          <SpinSleeve
            key={i}
            index={i}
            item={item}
            art={item ? art.get(item.key) : undefined}
            register={register}
          />
        ))}
      </div>
    </div>
  );
}
