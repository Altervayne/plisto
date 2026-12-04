/*
 * A Spin box's run: the deck on the shelf, the motion state the stage draws from, and the phases of a
 * spin played frame by frame. The motion lives in a ref and every frame calls the stage's draw, so a run
 * never renders React per frame; React state changes only when a run starts, when the caption returns,
 * and when it ends. A click on the shelf, Escape or Play skips the rest: each remaining phase completes
 * on its next frame. Reduced motion crossfades the stage to the pick instead. Play's lift runs once the
 * run has landed.
 */

// -- Framework Imports --
import { useCallback, useEffect, useRef, useState } from "react";
import type { MutableRefObject, RefObject } from "react";

// -- Unit Imports --
import {
  REACH,
  SPIN,
  blurFor,
  coast,
  easeInOutCubic,
  easeInOutSine,
  easeOutQuad,
  phaseMs,
  settleDrop,
  slideCurve,
  spinPlan,
} from "./spinMotion";

// -- Type Imports --
import type { SpinPhase } from "./spinMotion";

/** Where the shelf stands: its position, the pick's index, the aside, slide and lift progress, blur and drop. */
export interface SpinMotionState {
  p: number;
  target: number;
  f: number;
  slide: number;
  blur: number;
  drop: number;
  lift: number;
}

/** The landed frame for a deck whose pick sits at `REACH`. */
const restingMotion = (): SpinMotionState => ({ p: REACH, target: REACH, f: 1, slide: 1, blur: 0, drop: 0, lift: 0 });

export interface SpinRun<T> {
  deck: (T | null)[];
  busy: boolean;
  captionShown: boolean;
  motion: MutableRefObject<SpinMotionState>;
  /** The stage's per-frame draw. */
  drawRef: MutableRefObject<(() => void) | null>;
  /** The stage element, faded by the reduced-motion crossfade. */
  stageRef: RefObject<HTMLDivElement | null>;
  /** Lays a deck at rest, its pick at `REACH` and landed. Ignored during a run. */
  rest: (deck: (T | null)[]) => void;
  /** Runs to a deck: a spin deck whose start window is the one on screen, or with reduced motion a rest deck. */
  spin: (deck: (T | null)[], reduced: boolean) => void;
  /**
   * Lifts the landed pick for a play, after any run in flight has landed. The run stays busy after: the
   * box is on its way out. False when the box went away.
   */
  lift: () => Promise<boolean>;
  /** The sleeves around the shelf position, the lead for the next spin deck. */
  window: () => (T | null)[];
  skip: () => void;
  isBusy: () => boolean;
}

export function useSpinRun<T>(): SpinRun<T> {
  const [deck, setDeck] = useState<(T | null)[]>([]);
  const [busy, setBusy] = useState(false);
  const [captionShown, setCaptionShown] = useState(true);
  const motion = useRef<SpinMotionState>(restingMotion());
  const drawRef = useRef<(() => void) | null>(null);
  const stageRef = useRef<HTMLDivElement | null>(null);
  const deckRef = useRef(deck);
  const busyRef = useRef(false);
  const skipping = useRef(false);
  const alive = useRef(true);
  const raf = useRef<number | null>(null);
  const timer = useRef<number | null>(null);
  // Ends the wait in flight at once; null when none is running.
  const endWait = useRef<(() => void) | null>(null);
  // Settles when the run in flight has played out or stopped.
  const settled = useRef<Promise<void>>(Promise.resolve());

  // A run in flight stops with the box: its frame and timer are cancelled and it never resumes.
  useEffect(() => {
    alive.current = true;
    return () => {
      alive.current = false;
      if (raf.current != null) cancelAnimationFrame(raf.current);
      if (timer.current != null) clearTimeout(timer.current);
    };
  }, []);

  const place = useCallback((next: (T | null)[]) => {
    deckRef.current = next;
    setDeck(next);
  }, []);

  const draw = () => drawRef.current?.();

  /** Steps `fn` over `ms` once per frame, drawing after each; false when the box went away. */
  const tween = (ms: number, fn: (t: number, now: number) => void) =>
    new Promise<boolean>((resolve) => {
      const duration = phaseMs(ms);
      let start: number | null = null;
      const tick = (now: number) => {
        raf.current = null;
        if (!alive.current) return resolve(false);
        start ??= now;
        const t = skipping.current || duration <= 0 ? 1 : Math.min(1, (now - start) / duration);
        fn(t, now);
        draw();
        if (t < 1) raf.current = requestAnimationFrame(tick);
        else resolve(true);
      };
      raf.current = requestAnimationFrame(tick);
    });

  const wait = (ms: number) =>
    new Promise<boolean>((resolve) => {
      const done = () => {
        if (timer.current != null) clearTimeout(timer.current);
        timer.current = null;
        endWait.current = null;
        resolve(alive.current);
      };
      endWait.current = done;
      timer.current = window.setTimeout(done, skipping.current ? 0 : phaseMs(ms));
    });

  /** Each phase of a run. `landAt` is the pick's index in the new deck. */
  const phases = (landAt: number, next: (T | null)[]): Record<SpinPhase, () => Promise<boolean>> => {
    const m = motion.current;
    const pw = REACH - SPIN.windup;
    const end = landAt + SPIN.overshoot;
    let lastP = REACH;
    let lastAt: number | null = null;
    return {
      return: () => {
        const s0 = m.slide;
        const f0 = m.f;
        return tween(SPIN.returnMs, (t) => {
          const e = easeInOutSine(t);
          m.slide = s0 * (1 - e);
          m.f = f0 * (1 - e);
        });
      },
      windup: async () => {
        // The aside is closed by now, so the pick's index can move to the landing without a visible jump.
        m.target = landAt;
        m.f = 0;
        m.slide = 0;
        return tween(SPIN.windupMs, (t) => {
          m.p = REACH - SPIN.windup * easeOutQuad(t);
          m.blur = 0;
        });
      },
      coast: () =>
        tween(SPIN.spinMs, (t, now) => {
          m.p = pw + (end - pw) * coast(t);
          const elapsed = lastAt == null ? 0 : now - lastAt;
          const speed = elapsed > 0 ? (Math.abs(m.p - lastP) / elapsed) * 1000 * SPIN.speed : 0;
          m.blur = blurFor(speed);
          lastP = m.p;
          lastAt = now;
        }),
      settle: async () => {
        const ok = await tween(SPIN.settleMs, (t) => {
          m.p = end - SPIN.overshoot * easeInOutSine(t);
          m.blur = 0;
        });
        m.p = landAt;
        return ok;
      },
      spread: async () => {
        const ok = await tween(SPIN.spreadMs, (t) => {
          m.f = easeInOutCubic(t);
        });
        setCaptionShown(true);
        return ok && wait(SPIN.slideDelayMs);
      },
      slide: async () => {
        const ok = await tween(SPIN.slideMs, (t) => {
          m.slide = slideCurve(t);
          m.drop = settleDrop(t);
        });
        m.drop = 0;
        draw();
        return ok;
      },
      fadeOut: () => {
        const stage = stageRef.current;
        stage?.style.setProperty("--spin-fade", `${phaseMs(SPIN.fadeMs)}ms`);
        if (stage) stage.style.opacity = "0";
        return wait(SPIN.fadeMs);
      },
      fadeIn: () => {
        Object.assign(motion.current, restingMotion());
        place(next);
        setCaptionShown(true);
        if (stageRef.current) stageRef.current.style.opacity = "1";
        return wait(SPIN.fadeMs);
      },
    };
  };

  const spin = (next: (T | null)[], reduced: boolean) => {
    if (busyRef.current) return;
    busyRef.current = true;
    skipping.current = false;
    setBusy(true);
    setCaptionShown(false);
    const m = motion.current;
    const recordOut = m.slide > 0 || m.f > 0;
    if (!reduced) {
      // The new deck opens with the window on screen, so the swap shows nothing; the old pick sits at REACH.
      m.p = REACH;
      m.target = REACH;
      place(next);
    }
    const run = phases(next.length - 1 - REACH, next);
    settled.current = (async () => {
      for (const phase of spinPlan(reduced, recordOut)) {
        if (!(await run[phase]())) return;
      }
      busyRef.current = false;
      skipping.current = false;
      setBusy(false);
    })();
  };

  const lift = async () => {
    skip();
    await settled.current;
    if (!alive.current) return false;
    busyRef.current = true;
    skipping.current = false;
    setBusy(true);
    const m = motion.current;
    return tween(SPIN.liftMs, (t) => {
      m.lift = t;
    });
  };

  const rest = (next: (T | null)[]) => {
    if (busyRef.current) return;
    Object.assign(motion.current, restingMotion());
    place(next);
  };

  const windowAround = () => {
    const at = Math.round(motion.current.p);
    return Array.from({ length: 2 * REACH + 1 }, (_, k) => deckRef.current[at - REACH + k] ?? null);
  };

  // A skip completes each remaining tween on its next frame and cuts short a wait already running.
  const skip = () => {
    if (!busyRef.current) return;
    skipping.current = true;
    endWait.current?.();
  };

  // Escape skips a run in flight, through the latest skip.
  const skipRef = useRef(skip);
  skipRef.current = skip;
  useEffect(() => {
    if (!busy) return;
    const onKey = (event: KeyboardEvent) => {
      if (event.key === "Escape") skipRef.current();
    };
    document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
  }, [busy]);

  return {
    deck,
    busy,
    captionShown,
    motion,
    drawRef,
    stageRef,
    rest,
    spin,
    lift,
    window: windowAround,
    skip,
    isBusy: () => busyRef.current,
  };
}
