/*
 * VU: the stage is the face of one giant VU meter, drawn with Canvas 2D through the canvas layer. The pivot sits
 * under the seek bar and the scale sweeps up to a quarter turn across the stage, so the two needles (low half and
 * high half of the bands) swing mostly beside the cover rather than behind it. The cover is printed on a small badge
 * below one end of the sweep.
 *
 * Large-area light is the bezel lamps' alone, on eased loudness; hits light only the small peak lamp. Under Calm the
 * needles ride the loudness and nothing moves from the bands. The layout is found once per stage geometry.
 */

// -- Local Imports --
import { CANVAS_LAYER_PROGRAM, createCanvasLayer } from "./canvasLayer";
import { analogBands, analogFinish, analogFrame, glassSheen } from "./shared/analog";
import { begin, lineKey, mix } from "./shared/lines";
import { mockStage } from "./shared/mockStage";
import { ringInks } from "./shared/rings";
import { createVuMotion, stepVu } from "./vuMeter/ballistics";
import { drawBadge, drawFace, drawScale } from "./vuMeter/face";
import { layVu } from "./vuMeter/geometry";
import { drawNeedles, drawPeakLamp } from "./vuMeter/needles";

// -- Type Imports --
import type { Candidate, Frame, Kit, ProgramSource } from "./kit";
import type { VuFace } from "./vuMeter/face";
import type { VuGeometry } from "./vuMeter/geometry";

/** The programs VU compiles, for warming the shader cache ahead of the stage. */
export const VU_METER_PROGRAMS: readonly ProgramSource[] = [CANVAS_LAYER_PROGRAM];

export function createVuMeter(kit: Kit): Candidate {
  const layer = createCanvasLayer(kit);
  const ctx = layer.ctx;
  const motion = createVuMotion();

  let geo: VuGeometry | null = null;
  let key = "";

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
      if (!geo || want !== key) {
        key = want;
        geo = layVu(st);
      }

      const sig = f.sig;
      stepVu(motion, sig, analogBands(sig), f.dt, f.playing, f.still);

      const F = analogFrame(st);
      const ink = ringInks(st.palette, st.light);
      const day = st.light === 1;
      const { glow } = motion;
      const a0 = -Math.PI / 2 - geo.sw;
      const a1 = -Math.PI / 2 + geo.sw;
      const face: VuFace = {
        c: ctx,
        st,
        F,
        g: geo,
        ink,
        glow,
        print: day ? [30, 26, 22] : mix(ink[0], [255, 230, 190], 0.4),
        pa: day ? 0.9 : 0.4 + 0.5 * glow,
        ang: (u) => a0 + (a1 - a0) * u,
        lamps: [
          [F.x0 + F.w * 0.22, -30],
          [F.x0 + F.w * 0.78, -30],
        ],
      };

      begin(ctx, st);
      drawFace(face);
      drawBadge(face, f.cover, layer.scratch);
      drawScale(face);
      drawNeedles(face, motion);
      drawPeakLamp(face, motion.peak);
      glassSheen(ctx, F.x0, 0, F.w, st.h, day ? 0.18 : 0.06);
      analogFinish(ctx, st, 0.72);

      layer.present();
    },
    dispose() {
      geo = null;
      layer.dispose();
    },
  };
}
