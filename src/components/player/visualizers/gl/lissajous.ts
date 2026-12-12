/*
 * Lissajous: not one curve but twenty-four, one strand per band, each the same figure a little further on in phase, so
 * together they lie as a folded ribbon round the cover. A strand is as bright and as thick as its band against the
 * others; the light the whole ribbon carries follows the level alone. A beat rolls the ribbon a step on and swells it,
 * and how loud the song runs picks the figure, from 1:2 when quiet to 3:4 at full level, crossfading between them.
 * Drawn with Canvas 2D through the canvas layer, laid out once per layout and theme; a new layout dissolves in over
 * the last frame of the old one.
 */

// -- Local Imports --
import { CANVAS_LAYER_PROGRAM, createCanvasLayer } from "./canvasLayer";
import { fitFigure } from "./lissajous/fit";
import { newMotion, stepMotion } from "./lissajous/motion";
import { drawRibbon } from "./lissajous/ribbon";
import { createDissolve } from "./shared/dissolve";
import { begin, inks, lineKey, room, veil } from "./shared/lines";
import { mockStage } from "./shared/mockStage";

// -- Type Imports --
import type { Candidate, Frame, Kit, ProgramSource } from "./kit";
import type { Placement } from "./lissajous/fit";

/** The programs Lissajous compiles, for warming the shader cache ahead of the stage. */
export const LISSAJOUS_PROGRAMS: readonly ProgramSource[] = [CANVAS_LAYER_PROGRAM];

// Frames a new stage geometry must hold before the figure is laid out on it.
const SETTLE = 3;

export function createLissajous(kit: Kit): Candidate {
  const layer = createCanvasLayer(kit);
  const ctx = layer.ctx;
  const fade = createDissolve(layer);
  const motion = newMotion();

  let P: Placement | null = null;
  let shade: OffscreenCanvas | null = null;
  let key = "";
  let builtKey = "";
  let pending = "";
  let age = 0;

  return {
    mode: "image",
    bloom: 0,
    exposure: 1,
    inkGain: 1,
    trail: null,
    vignette: 0,
    draw(f: Frame) {
      layer.begin();
      const st = mockStage(kit, f);
      if (st.w < 2 || st.h < 2) return;
      const light = st.light === 1;

      // The figure is laid out again when the stage, the theme or a working part moved and has held still for a few
      // frames. A faded control stays a working part, so a control fade never re-lays it.
      const want = lineKey(st);
      if (want !== key) {
        if (want === pending) age++;
        else {
          pending = want;
          age = 0;
        }
        if (!key || age >= SETTLE) key = want;
      }
      if (!P || !shade || builtKey !== key) {
        if (P !== null && !f.still) fade.capture();
        builtKey = key;
        const L = room(st);
        P = fitFigure(L);
        shade = veil(st, L, layer.scratch);
      }

      const s = f.sig;
      stepMotion(motion, s, f.playing && s.drive > 0, f.playing, f.dt);

      begin(ctx, st);
      const cols = inks(st.palette, light);
      const e = motion.fade * motion.fade * (3 - 2 * motion.fade);
      if (motion.fade < 1) drawRibbon(ctx, P, motion, s, motion.prev, 1 - e, cols, light);
      drawRibbon(ctx, P, motion, s, motion.cur, e, cols, light);
      ctx.drawImage(shade, 0, 0, st.w, st.h);

      fade.draw(f.dt);
      layer.present();
    },
    dispose() {
      P = null;
      shade = null;
      fade.dispose();
      layer.dispose();
    },
  };
}
