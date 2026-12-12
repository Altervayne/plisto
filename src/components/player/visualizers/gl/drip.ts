/*
 * Drip: a canvas flat on the floor, seen from straight above, with enamel poured and flung onto it, drawn with
 * Canvas 2D through the canvas layer. Four pourers cross the canvas on long looping paths; the heavy pour follows the
 * bass, two colour skeins the mids, the fine fast line the highs. A beat flings a splat where the heavy pourer is and
 * whips the arm on, and a high hit scatters spatter. About every sixteen seconds the layers so far sink back a step,
 * in small veils. Under Calm the pours keep an even width from the loudness and nothing is flung. The words and the
 * cover lie on the canvas like sheets of paper: paint stops at their edges.
 */

// -- Local Imports --
import { CANVAS_LAYER_PROGRAM, createCanvasLayer } from "./canvasLayer";
import { createDripper, pourFor } from "./drip/pour";
import { mockStage } from "./shared/mockStage";
import { createPicture, createReserve, css, grain, keep, paintKey } from "./shared/paint";

// -- Type Imports --
import type { Candidate, Frame, Kit, ProgramSource } from "./kit";

/** The programs Drip compiles, for warming the shader cache ahead of the stage. */
export const DRIP_PROGRAMS: readonly ProgramSource[] = [CANVAS_LAYER_PROGRAM];

export function createDrip(kit: Kit): Candidate {
  const layer = createCanvasLayer(kit);
  const ctx = layer.ctx;
  const pic = createPicture(layer);
  const weave = grain(layer.scratch, "weave", 9);
  const reserve = createReserve(layer.scratch);
  const D = createDripper(layer.scratch);

  return {
    mode: "image",
    bloom: 0,
    exposure: 1,
    inkGain: 1,
    trail: null,
    vignette: 0,
    draw(f: Frame) {
      const st = mockStage(kit, f);
      const { w: W, h: H, dpr } = st;
      if (W < 2 || H < 2) return;
      const rects = keep(st);
      const due = pic.due(paintKey(st, f, rects), f.still);
      layer.begin();
      if (due || !D.paint) D.restart(st, f, rects);
      if (f.playing) D.step(f.dt, pourFor(f.sig), rects);

      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      ctx.globalAlpha = 1;
      ctx.globalCompositeOperation = "source-over";
      ctx.fillStyle = css(st.ground);
      ctx.fillRect(0, 0, W, H);
      weave(ctx, W, H, st.light ? 0.08 : 0.1);
      if (D.paint) ctx.drawImage(D.paint, 0, 0, W, H);
      weave(ctx, W, H, 0.03);
      reserve(ctx, rects, st.ground, W, H, dpr, 0.5, 0.4, 8);
      pic.over(f.dt);
      layer.present();
    },
    dispose() {
      D.paint = null;
      pic.dispose();
      layer.dispose();
    },
  };
}
