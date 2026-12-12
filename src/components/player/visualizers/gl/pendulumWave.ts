/*
 * Pendulum Wave: two rows of pendulums hang from a rail, one each side of the cover and the words, longest beside
 * them and shorter toward the edges, drawn with Canvas 2D through the canvas layer. Each length is cut so the row
 * drifts out of step into a travelling wave, into disorder, and back into line. Each bob is a band. A beat pushes
 * every pendulum outward at the same instant, which pulls the row back toward step; without a beat it drifts apart
 * again. In the corner place the rows meet in the middle as one.
 *
 * Every swing is capped so its bob stays off the words and the controls at its height. Brightness follows the level
 * alone; beats and bands only move and size. The rig is laid out once per layout and theme; a new layout dissolves in
 * over the last frame of the old one.
 */

// -- Local Imports --
import { CANVAS_LAYER_PROGRAM, createCanvasLayer } from "./canvasLayer";
import { drawRig } from "./pendulumWave/draw";
import { beatPush, layRig, stepRig, swingTarget } from "./pendulumWave/rig";
import { createDissolve } from "./shared/dissolve";
import { begin, ease, inks, lineKey, room, veil } from "./shared/lines";
import { mockStage } from "./shared/mockStage";

// -- Type Imports --
import type { Candidate, Frame, Kit, ProgramSource } from "./kit";
import type { Rig } from "./pendulumWave/rig";
import type { Room } from "./shared/lines";

/** The programs Pendulum Wave compiles, for warming the shader cache ahead of the stage. */
export const PENDULUM_WAVE_PROGRAMS: readonly ProgramSource[] = [CANVAS_LAYER_PROGRAM];

// Frames a new stage geometry must hold before the rig is laid out on it.
const SETTLE = 3;

export function createPendulumWave(kit: Kit): Candidate {
  const layer = createCanvasLayer(kit);
  const ctx = layer.ctx;
  const fade = createDissolve(layer);

  let L: Room | null = null;
  let rig: Rig | null = null;
  let shade: OffscreenCanvas | null = null;
  let key = "";
  let builtKey = "";
  let pending = "";
  let age = 0;
  let swing = 0.14;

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

      // The rig is laid out again when the stage, the theme or a working part moved and has held still for a few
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
      if (!L || !rig || !shade || builtKey !== key) {
        if (L !== null && !f.still) fade.capture();
        builtKey = key;
        L = room(st);
        rig = layRig(L);
        shade = veil(st, L, layer.scratch);
      }

      const s = f.sig;
      const live = f.playing && s.drive > 0;
      swing += (swingTarget(s.loudness, f.playing) - swing) * ease(f.dt, 0.8);
      stepRig(rig, f.dt, swing, beatPush(s.beat, live));

      begin(ctx, st);
      drawRig(ctx, rig, inks(st.palette, light), s.bands, s.level, light);
      ctx.drawImage(shade, 0, 0, st.w, st.h);

      fade.draw(f.dt);
      layer.present();
    },
    dispose() {
      L = null;
      rig = null;
      shade = null;
      fade.dispose();
      layer.dispose();
    },
  };
}
