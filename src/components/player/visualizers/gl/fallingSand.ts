/*
 * Falling Sand: grains fall from the top of the stage, most where the song is loudest, the bass over the middle and
 * the highs toward the edges, drawn with Canvas 2D through the canvas layer. The cover and every block of words are
 * solid and smooth, so the grains that land on them run off their ends and pour down as sandfalls. The bed on the seek
 * bar keeps the song as strata: the ink changes every few seconds, and the gush each beat lets go is pale and lands as
 * a seam. A beat also settles the whole bed and loosens its surface for a moment, so the slopes slide.
 *
 * The sand is a process, not a picture of one song: a track change and a seek change nothing. A new layout starts a
 * new bed, already laid and already pouring, and the old picture dissolves out over it. A new title only moves the
 * solid things: the sand on the old words falls, and the bed carries on. Brightness follows the level alone; the
 * beat only moves sand.
 */

// -- Local Imports --
import { CANVAS_LAYER_PROGRAM, createCanvasLayer } from "./canvasLayer";
import { drawSand } from "./fallingSand/grains";
import { advance, laySand } from "./fallingSand/sim";
import { createSand, fitSolids } from "./fallingSand/solids";
import { createDissolve } from "./shared/dissolve";
import { GHOST_SECS, layoutKey, solidsKey } from "./shared/dots";
import { begin, lineKey, room, veil } from "./shared/lines";
import { mockStage } from "./shared/mockStage";

// -- Type Imports --
import type { Candidate, Frame, Kit, ProgramSource } from "./kit";
import type { Sand } from "./fallingSand/solids";

/** The programs Falling Sand compiles, for warming the shader cache ahead of the stage. */
export const FALLING_SAND_PROGRAMS: readonly ProgramSource[] = [CANVAS_LAYER_PROGRAM];

// Frames a new layout must hold before a new bed is laid on it.
const SAND_SETTLE = 3;

export function createFallingSand(kit: Kit): Candidate {
  const layer = createCanvasLayer(kit);
  const ctx = layer.ctx;
  const fade = createDissolve(layer, GHOST_SECS);

  let S: Sand | null = null;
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
        if (!key || age >= SAND_SETTLE) key = want;
      }
      if (!S || builtKey !== key) {
        if (S !== null && !f.still) fade.capture();
        builtKey = key;
        const last: Sand | null = S;
        S = createSand(room(st), st.layout === "ambient");
        // The strata's clock and the side the slopes slide to run on across a new bed.
        if (last) {
          S.clock = last.clock;
          S.dir = last.dir;
        }
        laySand(S, f.sig);
        solKey = solidsKey(st);
      } else if (want === key) {
        const sk = solidsKey(st);
        if (sk !== solKey) {
          solKey = sk;
          fitSolids(S, room(st));
        }
      }
      const vk = `${lineKey(st)}#${builtKey}`;
      if (!shade || vk !== veilKey) {
        veilKey = vk;
        shade = veil(st, S.L, layer.scratch, { words: false });
      }

      advance(S, f.sig, f.dt, f.playing);
      begin(ctx, st);
      drawSand(ctx, S, st, f.sig.level);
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
