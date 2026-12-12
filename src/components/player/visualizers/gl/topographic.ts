/*
 * Topographic: a contour map of the song, seen from straight above, drawn with Canvas 2D through the canvas layer.
 * Every band owns a summit somewhere on the stage, bass broad and treble sharp, over a quiet resting land; the cover
 * tile sits on its own plateau. A band that rises grows new rings at its summit, and a beat slides every contour one
 * step downhill and lets it settle back, without raising the land. Words lie on level ground, so the lines run round
 * them as round a map label.
 *
 * Line brightness follows the eased level alone. The land and the rest under the words are built once per layout and
 * theme; a new layout dissolves in over the last frame of the old one.
 */

// -- Local Imports --
import { CANVAS_LAYER_PROGRAM, createCanvasLayer } from "./canvasLayer";
import { drawContours, drawSummits, drawTint, heightInk, topoLight, traceContours } from "./topographic/contours";
import { STEP, buildLand, composeField, landUnit, makePeaks } from "./topographic/land";
import { createTopoMotion, stepTopo } from "./topographic/motion";
import { createDissolve } from "./shared/dissolve";
import { begin, lineKey } from "./shared/lines";
import { mockStage } from "./shared/mockStage";
import { restVeil, ringInks, stageBox } from "./shared/rings";

// -- Type Imports --
import type { Candidate, Frame, Kit, ProgramSource } from "./kit";
import type { Land } from "./topographic/land";

/** The programs Topographic compiles, for warming the shader cache ahead of the stage. */
export const TOPOGRAPHIC_PROGRAMS: readonly ProgramSource[] = [CANVAS_LAYER_PROGRAM];

// Frames a new stage geometry must hold before the land is built on it.
const SETTLE = 3;

// The closing rest is light: the level ground already keeps the lines off the words.
const REST = 0.55;

export function createTopographic(kit: Kit): Candidate {
  const layer = createCanvasLayer(kit);
  const ctx = layer.ctx;
  const fade = createDissolve(layer);
  const motion = createTopoMotion();
  const peaks = makePeaks();
  const buckets: number[][] = [];

  let land: Land | null = null;
  let shade: OffscreenCanvas | null = null;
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

      // The land is built again when the stage, the theme or a working part moved and has held still for a few
      // frames. A faded control stays a working part, so a control fade never rebuilds it.
      const want = lineKey(st);
      if (want !== key) {
        if (want === pending) age++;
        else {
          pending = want;
          age = 0;
        }
        if (!key || age >= SETTLE) key = want;
      }
      if (!land || !shade || builtKey !== key) {
        if (land !== null && !f.still) fade.capture();
        builtKey = key;
        land = buildLand(st, layer.scratch);
        shade = restVeil(st, layer.scratch, REST);
      }

      const s = f.sig;
      stepTopo(motion, peaks, s, f.dt, f.t, stageBox(st), landUnit(st));
      composeField(land, peaks);

      const colAt = heightInk(ringInks(st.palette, st.light));
      // The heave: every contour slides one step downhill and settles back, so a beat moves the lines and adds none.
      const shift = 0.9 * STEP * Math.min(1.2, motion.env);
      traceContours(land, motion.land, shift, buckets);
      const light = st.light === 1;
      const bright = topoLight(s.level);

      begin(ctx, st);
      drawTint(ctx, land, motion.land, colAt, bright, light);
      drawContours(ctx, buckets, colAt, bright);
      drawSummits(ctx, land, peaks, colAt, bright);
      ctx.drawImage(shade, 0, 0, st.w, st.h);

      fade.draw(f.dt);
      layer.present();
    },
    dispose() {
      land = null;
      shade = null;
      fade.dispose();
      layer.dispose();
    },
  };
}
