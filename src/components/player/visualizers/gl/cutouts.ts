/*
 * Cutouts: sheets of paper brushed with gouache, cut with scissors and pinned to the wall, drawn with Canvas 2D
 * through the canvas layer. A shape lands on the beat and stays; the wall fills into a collage of leaves, fronds,
 * stars and offcuts ringed round the cover. Pinned paper is kept on one layer and never redrawn; only the sheet in
 * the air and the lifted edges of the newest ones are drawn live.
 *
 * The beat cuts one sheet, its weight the size, the bands the kind of shape, the loudness how far from the cover it
 * is pinned and the swell how far the loose edges lift. Under Calm a sheet is set down now and then and the kind of
 * shape walks on time, so the frames follow the loudness and the swell alone.
 */

// -- Local Imports --
import { CANVAS_LAYER_PROGRAM, createCanvasLayer } from "./canvasLayer";
import { createHand } from "./cutouts/hand";
import { drawPin, drawSheet } from "./cutouts/sheet";
import { createWall } from "./cutouts/wall";
import { mockStage } from "./shared/mockStage";
import { createPicture, createReserve, css, grain, keep, paintKey } from "./shared/paint";

// -- Type Imports --
import type { Candidate, Frame, Kit, ProgramSource } from "./kit";

/** The programs Cutouts compiles, for warming the shader cache ahead of the stage. */
export const CUTOUTS_PROGRAMS: readonly ProgramSource[] = [CANVAS_LAYER_PROGRAM];

// How many of the newest sheets lift a loose edge, and how far each lifts per step of the swell.
const LIFTED = 3;
const LIFT_STEP = 0.05;

export function createCutouts(kit: Kit): Candidate {
  const layer = createCanvasLayer(kit);
  const ctx = layer.ctx;
  const pic = createPicture(layer);
  const paper = grain(layer.scratch, "paper", 31);
  const reserve = createReserve(layer.scratch);
  const wall = createWall(layer.scratch);
  const hand = createHand();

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
      if (due || !wall.layer) {
        wall.restart(st, f, rects);
        hand.reset();
      }
      if (f.playing) hand.step(wall, rects, f.sig, f.dt);

      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      ctx.globalAlpha = 1;
      ctx.globalCompositeOperation = "source-over";
      ctx.fillStyle = css(st.ground);
      ctx.fillRect(0, 0, W, H);
      paper(ctx, W, H, 0.02);
      if (wall.layer) ctx.drawImage(wall.layer, 0, 0, W, H);
      // The newest sheets are pinned at one point only; their free edge lifts a little.
      wall.last.slice(-LIFTED).forEach((o, i) => {
        const up = hand.lift * LIFT_STEP * (i + 1);
        if (up < 0.004) return;
        ctx.save();
        ctx.translate(o.x, o.y);
        ctx.rotate(up * o.spin * 3);
        ctx.translate(-o.x, -o.y);
        drawSheet(ctx, { ...o, y: o.y + up * 40 }, up, wall.dark, dpr);
        drawPin(ctx, o, wall.dark);
        ctx.restore();
      });
      for (const a of hand.air) {
        const u = Math.max(0, a.fall);
        drawSheet(ctx, a, u * u, wall.dark, dpr);
      }
      reserve(ctx, rects, st.ground, W, H, dpr, 0, 0.5, 12);
      pic.over(f.dt);
      layer.present();
    },
    dispose() {
      wall.layer = null;
      pic.dispose();
      layer.dispose();
    },
  };
}
