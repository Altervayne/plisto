/*
 * Orbital: the bars are satellites, not spokes. Each ring is an eccentric orbit with the cover at its focus, drawn
 * with Canvas 2D through the canvas layer. The bars keep Kepler's time, quick and spread out where the orbit passes
 * the cover and slow and bunched at the far end, and the inner orbits carry the bass and go round faster. A beat
 * kicks every bar outward, the kick running round each orbit and out from one orbit to the next.
 *
 * Brightness follows the eased level alone; the kick only moves bars. The rest under the words is built once per
 * layout and theme; a new layout dissolves in over the last frame of the old one.
 */

// -- Local Imports --
import { CANVAS_LAYER_PROGRAM, createCanvasLayer } from "./canvasLayer";
import { drawOrbital } from "./orbital/draw";
import { createOrbitalMotion, resetOrbitalLayout, stepOrbital } from "./orbital/motion";
import { createDissolve } from "./shared/dissolve";
import { begin, lineKey } from "./shared/lines";
import { mockStage } from "./shared/mockStage";
import { restVeil, ringInks } from "./shared/rings";

// -- Type Imports --
import type { Candidate, Frame, Kit, ProgramSource } from "./kit";

/** The programs Orbital compiles, for warming the shader cache ahead of the stage. */
export const ORBITAL_PROGRAMS: readonly ProgramSource[] = [CANVAS_LAYER_PROGRAM];

// Frames a new stage geometry must hold before the rest is built on it.
const SETTLE = 3;

export function createOrbital(kit: Kit): Candidate {
  const layer = createCanvasLayer(kit);
  const ctx = layer.ctx;
  const fade = createDissolve(layer);
  const motion = createOrbitalMotion();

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

      // The rest is built again, and the far end laid out again, when the stage, the theme or a working part moved
      // and has held still for a few frames. A faded control stays a working part, so a control fade never does.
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
        resetOrbitalLayout(motion);
      }

      stepOrbital(motion, f.sig, st, f.dt, f.t);

      begin(ctx, st);
      drawOrbital(ctx, st, motion, ringInks(st.palette, st.light), f.sig, f.t);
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
