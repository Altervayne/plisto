/*
 * Spring: an open spring reverb tank across the stage, drawn with Canvas 2D through the canvas layer. Close-wound
 * springs are strung through the clear bands of a zinc pan between copper-coil transducers, never behind the cover or
 * the words; on a narrow stage the tank stands on end. Each beat sends a wave packet down the springs that disperses,
 * reflects off the far end and leaves them ringing; a surge shakes the tank; the mids make the coils hum; the loudness
 * lights the glint and the drive coil. The tank's paper label carries the cover.
 *
 * Every beat, surge and band term is gated on a nonzero drive, so under Calm the frames follow the loudness alone.
 * The layout, the pan with its mounts, and the label with the closing rest are built once per layout, theme and cover.
 */

// -- Local Imports --
import { CANVAS_LAYER_PROGRAM, createCanvasLayer } from "./canvasLayer";
import { analogFinish } from "./shared/analog";
import { begin, lineKey } from "./shared/lines";
import { mockStage } from "./shared/mockStage";
import { coilBuffers, drawCoil } from "./springReverb/coil";
import { laySpring } from "./springReverb/lanes";
import { createSpringMotion, stepSpring } from "./springReverb/motion";
import { bakeTank, drawLabel, drawPickup, eachEnd } from "./springReverb/tank";

// -- Type Imports --
import type { Candidate, Frame, Kit, ProgramSource } from "./kit";
import type { SpringLayout } from "./springReverb/lanes";

/** The programs Spring compiles, for warming the shader cache ahead of the stage. */
export const SPRING_REVERB_PROGRAMS: readonly ProgramSource[] = [CANVAS_LAYER_PROGRAM];

export function createSpringReverb(kit: Kit): Candidate {
  const layer = createCanvasLayer(kit);
  const ctx = layer.ctx;
  const motion = createSpringMotion();
  const buf = coilBuffers();
  const ends: [number, number, number, number][] = [];

  let L: SpringLayout | null = null;
  let tank: OffscreenCanvas | null = null;
  let over: OffscreenCanvas | null = null;
  let key = "";
  let overCover: ImageBitmap | null = null;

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
      const want = lineKey(st);
      if (!L || !tank || want !== key) {
        key = want;
        L = laySpring(st);
        tank = bakeTank(st, L, layer.scratch);
        over = null;
      }
      // The label and the closing rest sit over the springs and never move, so they share one canvas.
      if (!over || overCover !== f.cover) {
        overCover = f.cover;
        over = layer.scratch(Math.max(2, Math.round(st.w * st.dpr)), Math.max(2, Math.round(st.h * st.dpr)));
        const oc = over.getContext("2d");
        if (!oc) throw new Error("2d context unavailable");
        oc.setTransform(st.dpr, 0, 0, st.dpr, 0, 0);
        drawLabel(oc, st, L, f.cover);
        analogFinish(oc, st, 0.74);
      }

      stepSpring(motion, f);
      const shakeX = motion.crash * Math.sin(f.t * 31) * 6;
      const shakeY = motion.crash * Math.sin(f.t * 23) * 4;
      const lamp = 0.08 + 0.3 * motion.light;
      const lay = L;

      begin(ctx, st);
      ctx.save();
      ctx.translate(shakeX, shakeY);
      ctx.drawImage(tank, 0, 0, st.w, st.h);
      ends.length = 0;
      lay.lanes.forEach((ln, si) => {
        // Upright springs are drawn in a frame turned a quarter: its x runs down the stage, its y is minus x.
        ctx.save();
        if (lay.up) ctx.rotate(Math.PI / 2);
        ends.push(drawCoil(ctx, st, motion, f.t, si, lay.a0, lay.len, lay.up ? -ln.y : ln.y, ln.D, buf));
        ctx.restore();
      });
      eachEnd(ctx, lay, (x, y, D, side, si) => {
        const e = ends[si];
        drawPickup(ctx, st, x, y, D, side, side < 0 ? lamp : 0, side < 0 ? e[0] : e[2], side < 0 ? e[1] : e[3]);
      });
      ctx.restore();
      ctx.drawImage(over, 0, 0, st.w, st.h);

      layer.present();
    },
    dispose() {
      L = null;
      tank = null;
      over = null;
      overCover = null;
      layer.dispose();
    },
  };
}
