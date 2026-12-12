/*
 * Monoliths: tall pills stand in ranks on one floor with the cover among them, drawn with Canvas 2D through the
 * canvas layer. The front rank is the spectrum, bass beside the cover. Every beat that rank is left standing as it was
 * and the formation steps one rank back into the haze, so the floor holds the shape of the last few beats; the front
 * rank also lifts off the floor on the beat, nearest pills first, and lands.
 *
 * Brightness follows the eased level alone. The rest under the words is built once per layout and theme; a new layout
 * dissolves in over the last frame of the old one.
 */

// -- Local Imports --
import { CANVAS_LAYER_PROGRAM, createCanvasLayer } from "./canvasLayer";
import { drawMonoliths } from "./monoliths/draw";
import { layMonoliths } from "./monoliths/layout";
import { createMonolithsMotion, stepMonoliths } from "./monoliths/motion";
import { createDissolve } from "./shared/dissolve";
import { begin, lineKey } from "./shared/lines";
import { mockStage } from "./shared/mockStage";
import { restVeil, ringInks } from "./shared/rings";

// -- Type Imports --
import type { Candidate, Frame, Kit, ProgramSource } from "./kit";

/** The programs Monoliths compiles, for warming the shader cache ahead of the stage. */
export const MONOLITHS_PROGRAMS: readonly ProgramSource[] = [CANVAS_LAYER_PROGRAM];

// Frames a new stage geometry must hold before the rest is built on it.
const SETTLE = 3;

export function createMonoliths(kit: Kit): Candidate {
  const layer = createCanvasLayer(kit);
  const ctx = layer.ctx;
  const fade = createDissolve(layer);
  const motion = createMonolithsMotion();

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

      // The rest is built again when the stage, the theme or a working part moved and has held still for a few
      // frames. A faded control stays a working part, so a control fade never rebuilds it.
      const want = lineKey(st);
      if (want !== key) {
        if (want === pending) age++;
        else {
          pending = want;
          age = 0;
        }
        if (!key || age >= SETTLE) key = want;
      }
      if (!shade || builtKey !== key) {
        if (shade !== null && !f.still) fade.capture();
        builtKey = key;
        shade = restVeil(st, layer.scratch);
      }

      const s = f.sig;
      const lay = layMonoliths(st);
      stepMonoliths(motion, s, f.dt, f.t, lay.n);

      begin(ctx, st);
      drawMonoliths(ctx, st, lay, motion, ringInks(st.palette, st.light), s.level, f.t);
      ctx.drawImage(shade, 0, 0, st.w, st.h);

      fade.draw(f.dt);
      layer.present();
    },
    dispose() {
      shade = null;
      fade.dispose();
      layer.dispose();
    },
  };
}
