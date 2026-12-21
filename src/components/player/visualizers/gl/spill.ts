/*
 * Spill: a cassette that has thrown its tape, drawn with Canvas 2D through the canvas layer. The ribbon leaves the
 * shell's tape window and lies across the stage in loose loops, twisting between the matte oxide side and the glossy
 * back. In the Player with the cover centered, the cover lies on the tape like a dropped sleeve. The label is printed
 * with the cover, and a pencil stands in the right hub. Each beat sends a ripple down the ribbon and turns the pencil
 * one face, which turns the hubs and rocks the pencil in its hole; the highs travel the twist, the swell opens the
 * loops, and the loudness lights the glossy side.
 *
 * Every beat, band and swell reaction is gated on a nonzero drive, so under Calm the frames follow the loudness alone.
 * The ribbon and the closing rest are built once per layout and theme; a new layout dissolves in over the last frame
 * of the old one.
 */

// -- Local Imports --
import { CANVAS_LAYER_PROGRAM, createCanvasLayer } from "./canvasLayer";
import { analogFinish } from "./shared/analog";
import { createDissolve } from "./shared/dissolve";
import { begin, lineKey } from "./shared/lines";
import { mockStage } from "./shared/mockStage";
import { ringInks } from "./shared/rings";
import { drawCassette, hubsOf, shellOf } from "./spill/cassette";
import { createSpillMotion, stepSpill } from "./spill/motion";
import { drawPencil } from "./spill/pencil";
import { laySpill } from "./spill/ribbon";
import { drawTape, tapeBuffers } from "./spill/tape";

// -- Type Imports --
import type { Candidate, Frame, Kit, ProgramSource } from "./kit";
import type { SpillLayout } from "./spill/ribbon";
import type { TapeBuffers } from "./spill/tape";

/** The programs Spill compiles, for warming the shader cache ahead of the stage. */
export const SPILL_PROGRAMS: readonly ProgramSource[] = [CANVAS_LAYER_PROGRAM];

// Frames a new stage geometry must hold before the ribbon is grown on it.
const SETTLE = 3;

export function createSpill(kit: Kit): Candidate {
  const layer = createCanvasLayer(kit);
  const ctx = layer.ctx;
  const fade = createDissolve(layer);
  const motion = createSpillMotion();

  let L: SpillLayout | null = null;
  let rest: OffscreenCanvas | null = null;
  let buffers: TapeBuffers | null = null;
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

      // The ribbon is grown again when the stage, the theme or a working part moved and has held still for a few
      // frames. A faded control stays a working part, so a control fade never re-grows it.
      const want = lineKey(st);
      if (want !== key) {
        if (want === pending) age++;
        else {
          pending = want;
          age = 0;
        }
        if (!key || age >= SETTLE) key = want;
      }
      if (!L || !rest || builtKey !== key) {
        if (L !== null && !f.still) fade.capture();
        builtKey = key;
        L = laySpill(st);
        buffers = tapeBuffers(L.pts.length, buffers);
        // The closing rest is ground colour only, so it is laid once on a scratch canvas and drawn last.
        rest = layer.scratch(Math.max(2, Math.round(st.w * st.dpr)), Math.max(2, Math.round(st.h * st.dpr)));
        const rc = rest.getContext("2d");
        if (!rc) throw new Error("2d context unavailable");
        rc.setTransform(st.dpr, 0, 0, st.dpr, 0, 0);
        analogFinish(rc, st, 0.75);
      }

      stepSpill(motion, f);
      const { cas, hw, pts, lean } = L;
      begin(ctx, st);
      drawTape(ctx, st, pts, hw, motion, f.t, buffers ?? tapeBuffers(pts.length, null));
      drawCassette(ctx, st, cas, ringInks(st.palette, st.light), f.cover, motion.wind);
      const { hy, hubs } = hubsOf(cas);
      drawPencil(ctx, st, hubs[1][0], hy, cas[3], lean + motion.rock * 0.12, motion.wind, shellOf(st));
      ctx.drawImage(rest, 0, 0, st.w, st.h);

      fade.draw(f.dt);
      layer.present();
    },
    dispose() {
      L = null;
      rest = null;
      buffers = null;
      fade.dispose();
      layer.dispose();
    },
  };
}
