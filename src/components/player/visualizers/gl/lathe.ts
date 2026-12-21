/*
 * Lathe: close over the cutting point of a mastering lathe, from straight above, drawn with Canvas 2D through the
 * canvas layer. The view rides with the carriage, so the cutter head stays put in the freest spot while the disc
 * slides under it; the disc's centre is far off the stage and comes nearer across the track, so the grooves curve
 * tighter as the cut walks in. Loud passages are cut at a wider pitch and stay as greyer bands; the uncut lacquer
 * ahead is a black mirror.
 *
 * Large-area light is the microscope lamp's alone, on eased loudness. The beat kicks the pitch screw and whips the
 * swarf thread; under Calm only the lamp and the pitch follow the loudness. The pose is found once per stage
 * geometry.
 */

// -- Local Imports --
import { CANVAS_LAYER_PROGRAM, createCanvasLayer } from "./canvasLayer";
import { drawCarriage } from "./lathe/carriage";
import { drawDisc } from "./lathe/disc";
import { CUT_BUCKETS, createLatheMotion, cutPitch, cutRing, readWake, seedCut, stepLathe } from "./lathe/motion";
import { bucketAt, discAt, findPose } from "./lathe/pose";
import { analogFinish, analogFrame, trackProgress, unmasked, wideFrame } from "./shared/analog";
import { begin, lineKey } from "./shared/lines";
import { mockStage } from "./shared/mockStage";
import { ringInks } from "./shared/rings";

// -- Type Imports --
import type { Candidate, Frame, Kit, ProgramSource } from "./kit";
import type { LathePose } from "./lathe/pose";
import type { MockStage } from "./shared/mockStage";

/** The programs Lathe compiles, for warming the shader cache ahead of the stage. */
export const LATHE_PROGRAMS: readonly ProgramSource[] = [CANVAS_LAYER_PROGRAM];

// With no known position, as in a thumbnail, the cut is drawn half way in.
const UNKNOWN_PROGRESS = 0.5;

export function createLathe(kit: Kit): Candidate {
  const layer = createCanvasLayer(kit);
  const ctx = layer.ctx;
  const motion = createLatheMotion();

  let P: LathePose | null = null;
  let rest: OffscreenCanvas | null = null;
  let key = "";

  /** The closing rest, ground colour only, laid once per layout on a stage-sized canvas. */
  const restSheet = (st: MockStage) => {
    const w = Math.max(2, Math.round(st.w * st.dpr));
    const h = Math.max(2, Math.round(st.h * st.dpr));
    const cv = rest && rest.width === w && rest.height === h ? rest : layer.scratch(w, h);
    const c = cv.getContext("2d");
    if (!c) throw new Error("2d context unavailable");
    c.setTransform(1, 0, 0, 1, 0, 0);
    c.clearRect(0, 0, w, h);
    c.setTransform(st.dpr, 0, 0, st.dpr, 0, 0);
    analogFinish(c, unmasked(st), 0.74);
    return cv;
  };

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
      // The pose is found on the hero column; the disc and the room's lights run across the whole stage.
      const H = analogFrame(st);
      const F = wideFrame(st);
      const want = lineKey(st);
      if (!P || !rest || want !== key) {
        key = want;
        P = findPose(st, H, F);
        rest = restSheet(st);
      }

      stepLathe(motion, f);
      readWake(motion, P.s, f.sig.drive > 0 && !f.still);
      const p = f.progress == null ? UNKNOWN_PROGRESS : trackProgress(f);
      const D = discAt(F, P, p, motion.kick);
      const k = bucketAt(D.R, D.rc, CUT_BUCKETS);
      if (f.still) seedCut(motion, k);
      cutRing(motion, k, cutPitch(f.sig.loudness, motion.be));

      const ink = ringInks(st.palette, st.light);
      begin(ctx, st);
      drawDisc(ctx, layer.scratch, st, F, P, D, motion, ink);
      drawCarriage(ctx, layer.scratch, st, P, D, motion, ink);
      ctx.drawImage(rest, 0, 0, st.w, st.h);

      layer.present();
    },
    dispose() {
      P = null;
      rest = null;
      layer.dispose();
    },
  };
}
