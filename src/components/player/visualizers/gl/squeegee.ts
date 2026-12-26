/*
 * Squeegee: oil dragged across the canvas with a long straight blade, drawn with Canvas 2D through the canvas layer.
 * A beat is one pull, across or now and then down; its weight sets the blade's length and the share of the canvas it
 * covers, and the loudness how loaded the blade is, so loud pulls cover and quiet ones skip and show what is under
 * them. The bass, mids and highs pick the two colours on the blade; a high hit is a short narrow scrape. Pulls are
 * kept on one paint layer, so the picture is the stack of them. The words and the controls are taped off and stay
 * bare. Under Calm the pulls come at an even pace and the colours walk on their own.
 */

// -- Local Imports --
import { CANVAS_LAYER_PROGRAM, createCanvasLayer } from "./canvasLayer";
import { mockStage } from "./shared/mockStage";
import { createPicture, css, grain, keep, paintKey } from "./shared/paint";
import { createBlade } from "./squeegee/blade";
import { createHand } from "./squeegee/hand";
import { drawSteel } from "./squeegee/steel";

// -- Type Imports --
import type { BuildingCandidate, Frame, Kit, ProgramSource } from "./kit";

// The time a frame may spend laying the resting canvas, in ms. The pull that crosses it is finished.
const LAY_BUDGET = 16;

/** The programs Squeegee compiles, for warming the shader cache ahead of the stage. */
export const SQUEEGEE_PROGRAMS: readonly ProgramSource[] = [CANVAS_LAYER_PROGRAM];

export function createSqueegee(kit: Kit): BuildingCandidate {
  // Whether the first canvas has been laid; a later one is laid under the old picture.
  let stands = false;
  const layer = createCanvasLayer(kit);
  const ctx = layer.ctx;
  const pic = createPicture(layer);
  const weave = grain(layer.scratch, "weave", 12);
  const blade = createBlade(layer.scratch);
  const hand = createHand();

  return {
    mode: "image",
    bloom: 0,
    exposure: 1,
    inkGain: 1,
    trail: null,
    vignette: 0,
    building: () => !stands,
    draw(f: Frame) {
      const st = mockStage(kit, f);
      const { w: W, h: H, dpr } = st;
      if (W < 2 || H < 2) return;
      const rects = keep(st);
      const due = pic.due(paintKey(st, f, rects), f.still);
      layer.begin();
      if (due || !blade.paint) {
        blade.restart(st, f);
        hand.reset();
      }
      // A new canvas is laid over several frames; a still is laid in one.
      const laid = blade.lay(rects, f.still ? Infinity : LAY_BUDGET);
      stands ||= laid;

      if (laid && f.playing) {
        for (const o of hand.step(f.sig, f.dt, blade.pulls.length)) blade.start(o.w, o.loud, o.lean, o.kind);
        blade.drag(f.dt);
        blade.tape(rects);
      }

      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      ctx.globalAlpha = 1;
      ctx.globalCompositeOperation = "source-over";
      ctx.fillStyle = css(st.ground);
      ctx.fillRect(0, 0, W, H);
      weave(ctx, W, H, 0.05);
      if (blade.paint) ctx.drawImage(blade.paint, 0, 0, W, H);
      weave(ctx, W, H, 0.06);
      drawSteel(ctx, blade.pulls, W, H);
      pic.over(f.dt, !laid);
      layer.present();
    },
    dispose() {
      blade.paint = null;
      pic.dispose();
      layer.dispose();
    },
  };
}
