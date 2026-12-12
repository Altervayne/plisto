/*
 * Stencil: the cover cut into two stencils (mid tones and shadows) and sprayed over and over along a brick wall, each
 * print in its own colourway, drawn with Canvas 2D through the canvas layer. A print is three passes: a colour block,
 * the mid stencil, the key stencil. The mural grows outward from the cover, one pass per beat, with overspray,
 * misregistered layers and runs where the can lingered. Prints stay on one paint layer; the wall's joints are drawn
 * under and over it so paint sinks into them.
 *
 * A beat sprays one pass, a strong beat lets the paint run, a high hit flecks spatter round the print, the swell sets
 * the mist under the can. Nothing reads the bands, so under Calm the passes come at an even pace with no runs.
 */

// -- Local Imports --
import { CANVAS_LAYER_PROGRAM, createCanvasLayer } from "./canvasLayer";
import { mockStage } from "./shared/mockStage";
import { clamp, createPicture, createReserve, css, keep, paintKey } from "./shared/paint";
import { createPrinter } from "./stencil/printer";

// -- Type Imports --
import type { Candidate, Frame, Kit, ProgramSource } from "./kit";

/** The programs Stencil compiles, for warming the shader cache ahead of the stage. */
export const STENCIL_PROGRAMS: readonly ProgramSource[] = [CANVAS_LAYER_PROGRAM];

export function createStencil(kit: Kit): Candidate {
  const layer = createCanvasLayer(kit);
  const ctx = layer.ctx;
  const pic = createPicture(layer);
  const reserve = createReserve(layer.scratch);
  const P = createPrinter(layer.scratch);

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
      if (due || !P.paint) P.restart(st, f, rects);

      const s = f.sig;
      if (f.playing) {
        const live = s.drive > 0;
        if (live && s.beat > 0) P.next(clamp(s.beatWeight + s.beat * 0.2));
        if (!live && P.idle(f.dt)) P.next(0);
        P.step(rects, f.dt, live && s.highHit > 0.4, s.swell);
      }

      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      ctx.globalAlpha = 1;
      ctx.globalCompositeOperation = "source-over";
      ctx.fillStyle = css(st.ground);
      ctx.fillRect(0, 0, W, H);
      if (P.joints) ctx.drawImage(P.joints, 0, 0, W, H);
      if (P.paint) ctx.drawImage(P.paint, 0, 0, W, H);
      if (P.joints) {
        ctx.globalAlpha = st.light ? 1 : 0.45;
        ctx.drawImage(P.joints, 0, 0, W, H);
        ctx.globalAlpha = 1;
      }
      if (f.playing) P.mist(ctx, f.t);
      reserve(ctx, rects, st.ground, W, H, dpr, 0.86, 0.6, 9);
      pic.over(f.dt);
      layer.present();
    },
    dispose() {
      P.paint = null;
      P.joints = null;
      pic.dispose();
      layer.dispose();
    },
  };
}
