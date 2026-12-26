// -- Framework Imports --
import { useEffect, useRef, useState } from "react";
import type { RefObject } from "react";

// -- Local Imports --
import { createRenderer, type Renderer } from "./gl/renderer";
import { blendModeFor, registryScene } from "./gl/registryScene";
import { clamp01 } from "./gl/cozy";
import { lossBudget, RESTORE_MS, type GlFailure } from "./gl/contextLoss";
import { layoutSignature, measureLayout, tileElement, type ControlRefs } from "./plugin/stageContext";
import { tileMoving, watchStage } from "./plugin/stageWatch";
import type { Frame } from "./gl/kit";

// -- State Imports --
import { usePlayerStore } from "../../../state/player/store";
import {
  acquireFineSpectrum,
  getLatestFineSpectrum,
  getLatestLevel,
  getLatestSpectrum,
  smoothBands,
} from "../../../state/player/spectrum";
import { createSignalFollower, restSignal } from "../../../state/player/visualSignal";
import { createTileFollow } from "../../../state/player/tileFollow";
import { createTrackSeq } from "../../../state/player/trackSeq";
import {
  coverTileMode,
  needsFineSpectrum,
  sceneChanged,
  sceneLight,
  type GlKind,
  type Reactivity,
} from "../../../state/player/visualizerKind";

// -- Utils Imports --
import { isDarkTheme } from "../../../theme";

// -- Type Imports --
import type { VisCoverPlace, VisWords } from "../../../visRuntime/protocol";

// -- Style Imports --
import styles from "./GlVisualizer.module.css";

// The fine spectrum's ballistics, matching the 24 bands'.
const FINE_ATTACK = 0.5;
const FINE_DECAY = 0.15;
// Layout, theme and blend are re-read on this frame interval rather than every frame.
const REMEASURE_EVERY = 30;

/** Reads a color token as sRGB in 0..1, through the slot's own computed color. */
function tokenRgb(el: HTMLElement, token: string): [number, number, number] {
  el.style.color = `var(${token})`;
  const m = getComputedStyle(el).color.match(/[\d.]+/g);
  return m && m.length >= 3 ? [Number(m[0]) / 255, Number(m[1]) / 255, Number(m[2]) / 255] : [0, 0, 0];
}

/**
 * One WebGL2 visualizer surface: a canvas filling its positioned parent, drawing the picked kind around
 * the cover and hushing behind the given text blocks. The canvas is made here rather than rendered, so
 * every mount gets a fresh context. The signal and the draw loop stay off React; props reach the loop
 * through a ref, so a kind change swaps candidates on the same context. A lost context is waited for, and
 * the surface starts over on a fresh canvas once it returns. A missing context, one that stays lost or a
 * shader error calls `onFail` once. Under a reduced-motion preference it draws one still frame and runs
 * no loop. A new `frameKey` opens a follow window that measures every frame until the tile holds still.
 */
export function GlVisualizer({
  kind,
  ambient,
  coverRef,
  tileRef,
  place,
  frameKey,
  maskRef,
  floorRef,
  hushRefs,
  hushBoxRefs,
  controlRefs,
  palette,
  reactivity,
  pixels,
  mirrored,
  words,
  onFail,
  onBuilding,
}: {
  kind: GlKind;
  ambient: boolean;
  coverRef: RefObject<HTMLElement | null>;
  // The visible cover tile; absent, a real cover on `coverRef` is the tile.
  tileRef?: RefObject<HTMLElement | null>;
  place: VisCoverPlace;
  // Changes whenever the stage's layout moves the tile without resizing the stage.
  frameKey?: string;
  // The element the layer feathers off outside; absent, the whole stage draws.
  maskRef?: RefObject<HTMLElement | null>;
  // The element whose top edge the layer rests on, such as the seek bar.
  floorRef?: RefObject<HTMLElement | null>;
  // The text blocks the layer may quiet itself behind, such as the source line and the title. A stable
  // list: a new one remounts the surface.
  hushRefs?: readonly RefObject<HTMLElement | null>[];
  // Fixed boxes the layer quiets itself behind by their own rect, such as the lyric box. A stable list.
  hushBoxRefs?: readonly RefObject<HTMLElement | null>[];
  // The control groups by role, which scenes may draw behind. A stable object.
  controlRefs?: ControlRefs;
  palette: Float32Array;
  reactivity: Reactivity;
  pixels: ImageBitmap | null;
  // The dot spectrum mirrors its columns from the centre.
  mirrored: boolean;
  // The words of what plays, which every built-in kind gets.
  words: VisWords | null;
  onFail: (why: GlFailure) => void;
  // Told the kind whose first picture takes more than a frame, then null once it stands.
  onBuilding: (kind: GlKind | null) => void;
}) {
  const slotRef = useRef<HTMLDivElement>(null);
  const live = useRef({ kind, place, frameKey, palette, reactivity, pixels, mirrored, words, onFail, onBuilding });
  live.current = { kind, place, frameKey, palette, reactivity, pixels, mirrored, words, onFail, onBuilding };
  // Reduced motion has no loop; this holds its repaint so a prop change can trigger one.
  const repaintRef = useRef<(() => void) | null>(null);
  // Counts the contexts that came back, each remounting the surface.
  const [restores, setRestores] = useState(0);
  // The last kind that drew a frame here, so a later failure is not the kind's own.
  const drewRef = useRef<GlKind | null>(null);

  // The fine spectrum costs the engine a second analysis, so it runs only while a kind that draws it is up.
  const fineWanted = needsFineSpectrum(kind);
  useEffect(() => {
    if (!fineWanted) return;
    return acquireFineSpectrum();
  }, [fineWanted]);

  useEffect(() => {
    const slot = slotRef.current;
    if (!slot) return;
    const canvas = document.createElement("canvas");
    canvas.className = styles.canvas;
    slot.appendChild(canvas);

    let failed = false;
    const fail = (why: GlFailure) => {
      if (failed) return;
      failed = true;
      live.current.onFail(why);
    };

    // A frame or a compile can fail around a loss before or after its event, so a kind that drew before or
    // lost its context lately counts as interrupted.
    const failThrown = () => {
      const { kind: shown } = live.current;
      const now = performance.now();
      const interrupted = drewRef.current === shown || lossBudget.recent(shown, now);
      if (!interrupted) fail("error");
      else fail(lossBudget.note(shown, now) ? "lost" : "worn");
    };

    let renderer: Renderer | null = null;
    // A refused context may be granted later.
    try {
      renderer = createRenderer(canvas, registryScene);
      if (!renderer) fail("lost");
    } catch {
      failThrown();
    }
    if (!renderer) {
      return () => canvas.remove();
    }
    const r = renderer;

    let lost = false;
    let waiting = 0;
    const onLost = (event: Event) => {
      // Without this the browser never restores the context.
      event.preventDefault();
      lost = true;
      if (!lossBudget.note(live.current.kind, performance.now())) fail("worn");
      else waiting = window.setTimeout(() => fail("lost"), RESTORE_MS);
    };
    const onRestored = () => {
      if (!failed) setRestores((n) => n + 1);
    };
    canvas.addEventListener("webglcontextlost", onLost);
    canvas.addEventListener("webglcontextrestored", onRestored);

    const refs = { coverRef, tileRef, maskRef, floorRef, hushRefs, hushBoxRefs, controlRefs };
    // A built-in kind draws from its first frame, so its own tile mode always applies.
    const layoutNow = () => {
      const { kind: shown, place: at } = live.current;
      return measureLayout(canvas, refs, at, coverTileMode(shown, at, true));
    };
    let layoutSeen = "";
    const measure = () => {
      const layout = layoutNow();
      layoutSeen = layoutSignature(layout);
      r.fit(layout);
      backing = tokenRgb(slot, light ? "--surface-2" : "--sunken");
      ground = tokenRgb(slot, ambient ? "--bg" : "--surface");
      return layout;
    };

    // The kind the measurements below were taken for, and whether the app's theme is light. `light` is
    // the scene's own: a dark-only kind draws dark in a light theme.
    let measuredKind = live.current.kind;
    let rootLight = !isDarkTheme();
    let light = sceneLight(measuredKind, rootLight);
    let backing: [number, number, number] = [0, 0, 0];
    let ground: [number, number, number] = [0, 0, 0];
    // The blend sits on the slot, not the canvas: the slot's z-index makes it an isolated group, so a
    // blend inside it would only see the empty slot instead of the aurora and ground beneath.
    const applyBlend = () => {
      slot.style.mixBlendMode = blendModeFor(live.current.kind, light);
    };
    let building: GlKind | null = null;
    const reportBuilding = (next: GlKind | null) => {
      if (next === building) return;
      building = next;
      live.current.onBuilding(next);
    };
    const draw = (paint: () => void) => {
      if (failed || lost) return;
      try {
        paint();
        drewRef.current = live.current.kind;
        reportBuilding(r.building() ? live.current.kind : null);
      } catch {
        // A context known to be lost waits for its event, which decides.
        if (!canvas.getContext("webgl2")?.isContextLost()) failThrown();
      }
    };
    const progressOf = (): number | null => {
      const { position_secs, duration_secs } = usePlayerStore.getState().status;
      return duration_secs > 0 ? clamp01(position_secs / duration_secs) : null;
    };
    const positionOf = (): number | null => {
      const { track_id, position_secs } = usePlayerStore.getState().status;
      return track_id === null ? null : Math.max(0, position_secs);
    };
    const trackSeqOf = createTrackSeq();
    const frameOf = (
      t: number,
      dt: number,
      still: boolean,
      playing: boolean,
      fine: number[] | null,
    ): Omit<Frame, "sig"> => ({
      t,
      dt,
      palette: live.current.palette,
      light,
      ambient,
      still,
      playing,
      fine,
      cover: live.current.pixels,
      mirrored: live.current.mirrored,
      backing,
      ground,
      progress: progressOf(),
      position: positionOf(),
      trackSeq: trackSeqOf(usePlayerStore.getState().status),
      words: live.current.words,
    });

    const teardown = () => {
      reportBuilding(null);
      window.clearTimeout(waiting);
      canvas.removeEventListener("webglcontextlost", onLost);
      canvas.removeEventListener("webglcontextrestored", onRestored);
      r.dispose();
      canvas.remove();
    };

    if (window.matchMedia("(prefers-reduced-motion: reduce)").matches) {
      const still = () => {
        if (lost) return;
        measuredKind = live.current.kind;
        rootLight = !isDarkTheme();
        light = sceneLight(measuredKind, rootLight);
        measure();
        applyBlend();
        // A still is drawn as if playing, whatever the player is doing.
        draw(() => r.still(live.current.kind, { ...frameOf(14, 1 / 60, true, true, null), sig: restSignal() }));
      };
      repaintRef.current = still;
      still();

      const watch = watchStage(canvas, () => tileElement(refs), still);
      const themeObs = new MutationObserver(still);
      themeObs.observe(document.documentElement, { attributes: true, attributeFilter: ["data-theme"] });
      const media = window.matchMedia("(prefers-color-scheme: dark)");
      media.addEventListener("change", still);
      // A hush box, the tile or a control group can change with no resize, so the still repaints on it.
      const layoutPoll = window.setInterval(() => {
        watch.retarget();
        if (layoutSignature(layoutNow()) !== layoutSeen) still();
      }, 500);

      return () => {
        repaintRef.current = null;
        window.clearInterval(layoutPoll);
        watch.disconnect();
        themeObs.disconnect();
        media.removeEventListener("change", still);
        teardown();
      };
    }

    const follower = createSignalFollower();
    const follow = createTileFollow();
    measure();
    // A resize of the stage or of the tile can move the tile, so it is followed like a layout change.
    const watch = watchStage(canvas, () => tileElement(refs), () => {
      if (lost) return;
      measure();
      follow.start(performance.now());
    });
    let keySeen = live.current.frameKey;
    let fine: number[] | null = null;
    let tick = 0;
    let last = 0;
    let raf = 0;
    const frame = (now: number) => {
      if (lost) return;
      raf = requestAnimationFrame(frame);
      const dt = last ? Math.min(0.05, (now - last) / 1000) : 1 / 60;
      last = now;
      // The cover can move without the stage resizing, and the theme can flip, so both are polled. A new
      // kind or scene light is measured at once, so a dark-only scene never draws against the old ground.
      const shown = live.current.kind;
      watch.retarget();
      if (live.current.frameKey !== keySeen) {
        keySeen = live.current.frameKey;
        follow.start(now);
      }
      const following = follow.due(now);
      const periodic = tick++ % REMEASURE_EVERY === 0;
      if (following || periodic || sceneChanged(measuredKind, light, shown, rootLight)) {
        measuredKind = shown;
        rootLight = !isDarkTheme();
        light = sceneLight(shown, rootLight);
        const layout = measure();
        if (following) follow.settle(now, layout.tile, tileMoving(tileElement(refs)));
      }
      const playing = usePlayerStore.getState().status.playing;
      const sig = follower.step(dt, {
        bands: getLatestSpectrum(),
        level: getLatestLevel(),
        playing,
        reactivity: live.current.reactivity,
      });
      const rawFine = needsFineSpectrum(live.current.kind) ? getLatestFineSpectrum() : null;
      fine = rawFine ? smoothBands(fine ?? [], rawFine, FINE_ATTACK, FINE_DECAY) : null;
      applyBlend();
      draw(() => r.render(live.current.kind, { ...frameOf(now / 1000, dt, false, playing, fine), sig }));
      if (failed) cancelAnimationFrame(raf);
    };
    raf = requestAnimationFrame(frame);

    return () => {
      cancelAnimationFrame(raf);
      watch.disconnect();
      teardown();
    };
  }, [ambient, coverRef, tileRef, maskRef, floorRef, hushRefs, hushBoxRefs, controlRefs, restores]);

  // Reduced motion repaints its still frame when the kind, palette, cover, words or layout changes; a no-op
  // while animating.
  useEffect(() => {
    repaintRef.current?.();
  }, [kind, place, frameKey, palette, pixels, mirrored, words]);

  return <div ref={slotRef} className={styles.slot} aria-hidden="true" />;
}
