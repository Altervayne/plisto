/*
 * Life: Conway's rules on a lattice of dots around the cover, drawn with Canvas 2D through the canvas layer. A cell
 * swells in when born and shrinks out when it dies, and it grows with age: a newborn is a small pale spark, what has
 * stood for many generations a full dot of the cover's second colour. A death leaves a pinpoint that fades over some
 * seconds. A beat launches gliders from the cover's corners, a mid hit drops a five-cell seed and a high hit a single
 * spark. Loudness sets the pace of the generations and whether births take, so a quiet passage starves the moving
 * shapes and leaves the still lifes.
 *
 * The field is a process, not a picture of one song: a track change and a seek change nothing. A new layout starts
 * a new field, already lived in, and the old picture dissolves out over it. A new title only moves the dead ground:
 * the cells under the new words die and the rest carry on. Brightness follows the level alone; the beat only
 * moves dots.
 */

// -- Local Imports --
import { CANVAS_LAYER_PROGRAM, createCanvasLayer } from "./canvasLayer";
import { drawLife } from "./life/draw";
import { ground, layField } from "./life/field";
import { advance } from "./life/step";
import { createDissolve } from "./shared/dissolve";
import { GHOST_SECS, layoutKey, solidsKey } from "./shared/dots";
import { begin, lineKey, room, veil } from "./shared/lines";
import { mockStage } from "./shared/mockStage";

// -- Type Imports --
import type { Candidate, Frame, Kit, ProgramSource } from "./kit";
import type { Life } from "./life/field";

/** The programs Life compiles, for warming the shader cache ahead of the stage. */
export const LIFE_PROGRAMS: readonly ProgramSource[] = [CANVAS_LAYER_PROGRAM];

// Frames a new layout must hold before a new field is laid on it.
const LIFE_SETTLE = 3;

export function createLife(kit: Kit): Candidate {
  const layer = createCanvasLayer(kit);
  const ctx = layer.ctx;
  const fade = createDissolve(layer, GHOST_SECS);

  let S: Life | null = null;
  let shade: OffscreenCanvas | null = null;
  let key = "";
  let builtKey = "";
  let pending = "";
  let age = 0;
  let solKey = "";
  let veilKey = "";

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

      const want = layoutKey(st);
      if (want !== key) {
        if (want === pending) age++;
        else {
          pending = want;
          age = 0;
        }
        if (!key || age >= LIFE_SETTLE) key = want;
      }
      if (!S || builtKey !== key) {
        if (S !== null && !f.still) fade.capture();
        builtKey = key;
        const last: Life | null = S;
        S = layField(room(st), st.layout === "ambient");
        // The clock the swell and the gaps run on carries across a new field.
        if (last) S.clock = last.clock;
        solKey = solidsKey(st);
      } else if (want === key) {
        const sk = solidsKey(st);
        if (sk !== solKey) {
          solKey = sk;
          ground(S, room(st));
        }
      }
      const vk = `${lineKey(st)}#${builtKey}`;
      if (!shade || vk !== veilKey) {
        veilKey = vk;
        shade = veil(st, S.L, layer.scratch, { words: false });
      }

      advance(S, f.sig, f.dt, f.playing);
      begin(ctx, st);
      drawLife(ctx, S, st, f.sig.level);
      ctx.drawImage(shade, 0, 0, st.w, st.h);

      fade.draw(f.dt);
      layer.present();
    },
    dispose() {
      S = null;
      shade = null;
      fade.dispose();
      layer.dispose();
    },
  };
}
