/*
 * Alla Prima: the cover painted large across the whole stage in oil, in one sitting, while the song plays, drawn
 * with Canvas 2D through the canvas layer. The cover tile is the reference pinned to the canvas; the picture around
 * it is its loose, over-coloured copy. Broad underpainting first, then smaller strokes as the song goes on.
 *
 * A beat lands a flurry of strokes at one spot beside the cover, the next beat further round it, and its weight sets
 * how many. The loudness and the mids set the pace between beats, the swell the brush, and a high hit lays a dab of
 * pure colour. Strokes are kept on one paint layer and never redrawn, so the painting only gains paint. Nothing reads
 * the bands, so under Calm the frames follow the loudness and the swell alone.
 */

// -- Local Imports --
import { createPainter } from "./allaPrima/painter";
import { drawShine } from "./allaPrima/shine";
import { CANVAS_LAYER_PROGRAM, createCanvasLayer } from "./canvasLayer";
import { mockStage } from "./shared/mockStage";
import { clamp, createPicture, createReserve, css, grain, keep, noise, paintKey } from "./shared/paint";

// -- Type Imports --
import type { Candidate, Frame, Kit, ProgramSource } from "./kit";

/** The programs Alla Prima compiles, for warming the shader cache ahead of the stage. */
export const ALLA_PRIMA_PROGRAMS: readonly ProgramSource[] = [CANVAS_LAYER_PROGRAM];

export function createAllaPrima(kit: Kit): Candidate {
  const layer = createCanvasLayer(kit);
  const ctx = layer.ctx;
  const pic = createPicture(layer);
  const weave = grain(layer.scratch, "weave", 5);
  const reserve = createReserve(layer.scratch);
  const P = createPainter(layer.scratch);
  // How far round the cover the beats have worked, and the strokes owed between beats.
  let turn = 0;
  let carry = 0;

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
      if (due || !P.paint) {
        P.restart(st, f, rects);
        turn = 0;
        carry = 0;
      }

      const s = f.sig;
      if (f.playing) {
        const size = clamp(1.05 - (P.laid - P.base) / (P.base * 2.2), 0.22, 1) * (0.8 + 0.5 * s.swell);
        const tile = st.geo.tile;
        const reach = Math.max(tile[2], tile[3]) * 0.5;
        const tx = tile[0] + tile[2] / 2;
        const ty = tile[1] + tile[3] / 2;
        const live = s.drive > 0;
        if (live && s.beat > 0) {
          turn += 1.05;
          const d = reach * (1.25 + 0.9 * noise(turn * 0.7, 3));
          const n = Math.round(4 + 11 * Math.min(1.4, s.beatWeight + s.beat * 0.3));
          for (let i = 0; i < n; i++) P.mark(rects, [tx + Math.cos(turn) * d * 1.25, ty + Math.sin(turn) * d, 52], Math.min(1, size * 1.2), i % 4 === 0 ? 1 : 0);
        }
        carry += f.dt * (1.5 + 7 * s.loudness + (live ? 5 * s.midMotion : 0));
        while (carry >= 1) {
          carry--;
          P.mark(rects, null, size, P.rand() < 0.1 ? 1 : 0);
        }
        if (live && s.highHit > 0.5) P.mark(rects, null, 0.05, 2);
      }

      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      ctx.globalAlpha = 1;
      ctx.globalCompositeOperation = "source-over";
      ctx.fillStyle = css(st.ground);
      ctx.fillRect(0, 0, W, H);
      weave(ctx, W, H, 0.04);
      if (P.paint) ctx.drawImage(P.paint, 0, 0, W, H);
      weave(ctx, W, H, 0.09);
      drawShine(ctx, P.wet, f.dt);
      reserve(ctx, rects, st.ground, W, H, dpr, 0.86, 0.7);
      pic.over(f.dt);
      layer.present();
    },
    dispose() {
      P.paint = null;
      pic.dispose();
      layer.dispose();
    },
  };
}
