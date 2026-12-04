/*
 * Play's hand-off from the Spin box to the Player. The pick lifts on the shelf, then a fixed clone of its
 * art holds over the box while Home fades out, and once the Player has mounted it travels to the
 * Player's cover as the Player fades in around it. The target is measured every frame, so a resize or a
 * late layout re-aims the clone, and the Player's own cover stays transparent until the clone lands on
 * it. The hand-off runs outside React because Home unmounts on the way. A second Play or Escape jumps
 * to the end, and a Player cover that never shows lets the clone fade where it is.
 */

// -- Unit Imports --
import { phaseMs } from "./spinMotion";
import { FLIGHT, flightRect, leavePlan, measurable } from "./spinFlight";

// -- Type Imports --
import type { FlightRect } from "./spinFlight";

// -- Style Imports --
import hero from "../../player/PlayerHero.module.css";
import styles from "./Spin.module.css";

/** A hand-off in flight. */
export interface LeaveHandle {
  /** Jumps to the end: the Player showing, the clone gone. */
  hurry: () => void;
}

interface LeaveOptions {
  reduced: boolean;
  /** The Spin box's shelf, which holds the landed pick and sits inside the main pane. */
  stage: HTMLElement | null;
  /** Lifts the pick; false when the box went away. */
  lift: () => Promise<boolean>;
  /** Completes the lift on its next frame. */
  skipLift: () => void;
  navigate: () => void;
}

function rectOf(el: Element): FlightRect {
  const r = el.getBoundingClientRect();
  return { x: r.left, y: r.top, w: r.width, h: r.height };
}

function place(el: HTMLElement, r: FlightRect): void {
  el.style.transform = `translate3d(${r.x.toFixed(2)}px, ${r.y.toFixed(2)}px, 0)`;
  el.style.width = `${r.w.toFixed(2)}px`;
  el.style.height = `${r.h.toFixed(2)}px`;
}

/** The Player's cover tile, once it is laid out. */
function findTarget(): HTMLElement | null {
  for (const el of document.querySelectorAll<HTMLElement>(`.${hero.cover}`)) {
    if (measurable(rectOf(el))) return el;
  }
  return null;
}

/** Starts the hand-off. Playback is already started by the caller. */
export function leaveForPlayer({ reduced, stage, lift, skipLift, navigate }: LeaveOptions): LeaveHandle {
  const main = stage?.closest("main") ?? null;
  const fades = new Set<Animation>();
  let hurried = false;
  let pane: Animation | null = null;
  let clone: HTMLDivElement | null = null;
  let face: HTMLElement | null = null;
  let target: HTMLElement | null = null;
  let targetOpacity = "";

  const hurry = () => {
    if (hurried) return;
    hurried = true;
    skipLift();
    for (const anim of fades) anim.finish();
  };
  const onKey = (event: KeyboardEvent) => {
    if (event.key === "Escape") hurry();
  };
  document.addEventListener("keydown", onKey);

  const settle = (anim: Animation) => {
    fades.add(anim);
    if (hurried) anim.finish();
    return anim.finished.then(
      () => undefined,
      () => undefined,
    );
  };

  /** Fades the main pane to `to` and holds it there; the next fade takes over from it. */
  const fadePane = (from: number, to: number, ms: number, easing: string) => {
    if (!main) return Promise.resolve();
    const anim = main.animate([{ opacity: from }, { opacity: to }], {
      duration: phaseMs(ms),
      easing,
      fill: "forwards",
    });
    // A cancelled fade leaves the hurry set too: finishing it would bring its held opacity back.
    if (pane) {
      pane.cancel();
      fades.delete(pane);
    }
    pane = anim;
    return settle(anim);
  };

  const fadeClone = (ms: number) =>
    clone
      ? settle(clone.animate([{ opacity: 1 }, { opacity: 0 }], { duration: phaseMs(ms), fill: "forwards" }))
      : Promise.resolve();

  /** Resolves with the Player's cover once it shows, or null past the wait or on a hurry. */
  const awaitTarget = () =>
    new Promise<HTMLElement | null>((resolve) => {
      const limit = performance.now() + phaseMs(FLIGHT.findMs);
      const tick = () => {
        const el = findTarget();
        if (el || hurried || performance.now() >= limit) resolve(el);
        else requestAnimationFrame(tick);
      };
      requestAnimationFrame(tick);
    });

  /** Steps `fn` once per frame over `ms`; a false return or a hurry ends it. */
  const frames = (ms: number, fn: (t: number) => boolean) =>
    new Promise<void>((resolve) => {
      const duration = phaseMs(ms);
      let start: number | null = null;
      const tick = (now: number) => {
        start ??= now;
        const t = hurried || duration <= 0 ? 1 : Math.min(1, (now - start) / duration);
        if (fn(t) && t < 1) requestAnimationFrame(tick);
        else resolve();
      };
      requestAnimationFrame(tick);
    });

  const run = async () => {
    const folded = stage?.hasAttribute("data-folded") ?? true;
    const pick = folded ? null : (stage?.querySelector<HTMLElement>(`[data-front] .${styles.face}`) ?? null);
    const fly = leavePlan(reduced, pick != null);

    if (fly === "fly" && !(await lift())) return;
    if (fly === "fly" && pick && !hurried) {
      const from = rectOf(pick);
      if (measurable(from)) {
        face = pick;
        clone = document.createElement("div");
        clone.className = styles.flight;
        clone.appendChild(pick.cloneNode(true));
        place(clone, from);
        document.body.appendChild(clone);
        pick.style.visibility = "hidden";
      }
    }

    await fadePane(1, 0, clone ? FLIGHT.paneOutMs : FLIGHT.fadeOutMs, FLIGHT.exitEase);
    // A click elsewhere during the fade has already left Home; the Player does not take over from it.
    if (stage && !stage.isConnected) return;
    navigate();

    // The pane stays clear until the Player's cover shows, so its idle state never flashes first.
    target = await awaitTarget();
    if (!clone || !target) {
      await Promise.all([
        fadePane(0, 1, clone ? FLIGHT.paneInMs : FLIGHT.fadeInMs, FLIGHT.enterEase),
        fadeClone(FLIGHT.landMs),
      ]);
      return;
    }

    targetOpacity = target.style.opacity;
    target.style.opacity = "0";
    const paneIn = fadePane(0, 1, FLIGHT.paneInMs, FLIGHT.enterEase);
    const from = rectOf(clone);
    const flying = clone;
    const to = target;
    await frames(FLIGHT.flyMs, (t) => {
      // A Player that went away mid-travel leaves the clone to fade where it is.
      if (!to.isConnected) return false;
      place(flying, flightRect(from, rectOf(to), t));
      return true;
    });
    to.style.opacity = targetOpacity;
    target = null;
    await Promise.all([paneIn, fadeClone(FLIGHT.landMs)]);
  };

  // Whatever ends the hand-off, nothing it laid over the app outlives it.
  void run()
    .catch(() => undefined)
    .finally(() => {
      document.removeEventListener("keydown", onKey);
      clone?.remove();
      if (face) face.style.visibility = "";
      if (target) target.style.opacity = targetOpacity;
      pane?.cancel();
    });

  return { hurry };
}
