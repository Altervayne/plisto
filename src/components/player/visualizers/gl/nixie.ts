/*
 * Nixie: a bench instrument of neon tubes behind a hammer-tone front panel, drawn with Canvas 2D through the canvas
 * layer. Bargraph tubes stand in banks of four across the stage, one per share of the bands, the neon climbing each
 * to its band's height. Two digit modules in the largest free spots count the track's time and its beats; a surge
 * runs every digit through all ten numbers, as a real clock does to keep its cathodes clean.
 *
 * Large-area light is the glow round the neon, on eased loudness; the beat lights only a digit. Under Calm the
 * columns stand on a fixed arch and the heads hold still, so the frames follow the loudness alone. The layout is
 * found once per stage geometry.
 */

// -- Local Imports --
import { CANVAS_LAYER_PROGRAM, createCanvasLayer } from "./canvasLayer";
import { drawModule } from "./nixie/digits";
import { drawPanel, hammerTile } from "./nixie/glass";
import { layNixie } from "./nixie/layout";
import { createNixieMotion, nixieDigits, stepNixie } from "./nixie/motion";
import { drawBargraph, drawTubeScale } from "./nixie/tubes";
import { analogBands, analogFinish, analogFrame } from "./shared/analog";
import { begin, lineKey, mix } from "./shared/lines";
import { mockStage } from "./shared/mockStage";
import { ringInks } from "./shared/rings";

// -- Type Imports --
import type { Candidate, Frame, Kit, ProgramSource } from "./kit";
import type { NixieLayout } from "./nixie/layout";
import type { TubeLook } from "./nixie/tubes";

/** The programs Nixie compiles, for warming the shader cache ahead of the stage. */
export const NIXIE_PROGRAMS: readonly ProgramSource[] = [CANVAS_LAYER_PROGRAM];

export function createNixie(kit: Kit): Candidate {
  const layer = createCanvasLayer(kit);
  const ctx = layer.ctx;
  const motion = createNixieMotion();
  const hammer = ctx.createPattern(hammerTile(layer.scratch), "repeat");

  let L: NixieLayout | null = null;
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
      if (!L || want !== key) {
        key = want;
        L = layNixie(st);
      }

      stepNixie(motion, f, analogBands(f.sig), L.n);
      const F = analogFrame(st);
      const ink = ringInks(st.palette, st.light);
      const print = mix([196, 200, 190], [40, 44, 40], st.light);

      begin(ctx, st);
      drawPanel(ctx, st, F.x0, F.w, hammer);
      const { time, beats } = nixieDigits(motion, f.position);
      for (const md of L.mods) {
        const digits = md.role === "time" ? time : md.role === "beats" ? beats : time.concat([-1], beats);
        drawModule(ctx, st.light, md, digits, print);
      }
      const look: TubeLook = { c: ctx, light: st.light, glow: motion.glow, sig: f.sig, t: f.t, print };
      for (const tube of L.tubes) {
        drawBargraph(look, tube, motion.col[tube.i], ink[tube.i % 3 === 0 ? 0 : tube.bank % 3]);
        drawTubeScale(look, tube, L.n);
      }
      analogFinish(ctx, st, 0.76);

      layer.present();
    },
    dispose() {
      L = null;
      layer.dispose();
    },
  };
}
