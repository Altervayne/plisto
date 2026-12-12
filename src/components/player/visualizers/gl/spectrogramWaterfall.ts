/*
 * Spectrogram Waterfall: the last twelve seconds of the spectrum as one ribbon of 48 strands, drawn with Canvas 2D
 * through the canvas layer. It leaves the cover both ways along a slow S, toward the viewer on one side and into the
 * distance on the other; rows scroll away at a steady rate, so every kick is a swelling that travels along the
 * strands, and a beat flicks the cloth. Bass runs down the spine, highs along both edges.
 *
 * Brightness follows the eased level alone. The rest under the words is built once per layout and theme; a new
 * layout dissolves in over the last frame of the old one.
 */

// -- Local Imports --
import { CANVAS_LAYER_PROGRAM, createCanvasLayer } from "./canvasLayer";
import { createCloth, stepCloth } from "./spectrogramWaterfall/cloth";
import { createSpans, drawRibbon } from "./spectrogramWaterfall/ribbon";
import { createDissolve } from "./shared/dissolve";
import { begin, lineKey } from "./shared/lines";
import { mockStage } from "./shared/mockStage";
import { restVeil, ringInks } from "./shared/rings";

// -- Type Imports --
import type { Candidate, Frame, Kit, ProgramSource } from "./kit";

/** The programs Spectrogram Waterfall compiles, for warming the shader cache ahead of the stage. */
export const SPECTROGRAM_WATERFALL_PROGRAMS: readonly ProgramSource[] = [CANVAS_LAYER_PROGRAM];

// Frames a new stage geometry must hold before the rest is built on it.
const SETTLE = 3;

export function createSpectrogramWaterfall(kit: Kit): Candidate {
  const layer = createCanvasLayer(kit);
  const ctx = layer.ctx;
  const fade = createDissolve(layer);
  const cloth = createCloth();
  const spans = createSpans();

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
      const env = stepCloth(cloth, s, f.t, f.dt, f.still);

      begin(ctx, st);
      drawRibbon(ctx, st, cloth, spans, ringInks(st.palette, st.light), s.level, env, f.t);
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
