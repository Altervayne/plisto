/*
 * Palette: the painter's palette itself, seen from above. Twelve nuts of paint, squeezed out in hue order round the
 * cover, are worked with a palette knife: a drag pulled from a nut when its bands rise, and two colours stirred
 * together in a pool on every beat, each beat in a different pool. The knife's marks are kept on one paint layer, the
 * nuts on another above it, and neither is redrawn, so the palette only gains paint.
 *
 * Under Calm the bands are not read: every nut glistens with the loudness at its own fixed share, the slow drags go
 * round the nuts in turn and nothing is stirred.
 */

// -- Local Imports --
import { createPalettePainter } from "./palette/painter";
import { drawGlisten, drawKnife, drawWet } from "./palette/shine";
import { CANVAS_LAYER_PROGRAM, createCanvasLayer } from "./canvasLayer";
import { mockStage } from "./shared/mockStage";
import { createPicture, createReserve, css, keep, paintKey } from "./shared/paint";

// -- Type Imports --
import type { Candidate, Frame, Kit, ProgramSource } from "./kit";

/** The programs Palette compiles, for warming the shader cache ahead of the stage. */
export const PALETTE_PROGRAMS: readonly ProgramSource[] = [CANVAS_LAYER_PROGRAM];

export function createPalette(kit: Kit): Candidate {
  const layer = createCanvasLayer(kit);
  const ctx = layer.ctx;
  const pic = createPicture(layer);
  const reserve = createReserve(layer.scratch);
  const P = createPalettePainter(layer.scratch);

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
      P.tend(rects, f, s);

      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      ctx.globalAlpha = 1;
      ctx.globalCompositeOperation = "source-over";
      ctx.fillStyle = css(st.ground);
      ctx.fillRect(0, 0, W, H);
      if (P.paint) ctx.drawImage(P.paint, 0, 0, W, H);
      if (P.top) ctx.drawImage(P.top, 0, 0, W, H);
      drawGlisten(ctx, P.nuts, P.lvl, s.loudness);
      drawWet(ctx, P.wet, f.dt);
      P.knife = drawKnife(ctx, P.knife, f.dt);
      reserve(ctx, rects, st.ground, W, H, dpr, 0.8, 0.5);
      pic.over(f.dt);
      layer.present();
    },
    dispose() {
      P.paint = null;
      P.top = null;
      pic.dispose();
      layer.dispose();
    },
  };
}
