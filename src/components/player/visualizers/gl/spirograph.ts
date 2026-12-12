/*
 * Spirograph: the toy at work, drawn with Canvas 2D through the canvas layer. A toothed ring round the cover, a wheel
 * rolling inside it, and three pens in the wheel, one each for bass, mids and highs. The music slides each pen along
 * its spoke while the wheel rolls, so every petal is drawn at the depth its band had at that moment and the line is a
 * record of the last turns of the song, fading with age under the wheel. A beat turns the wheel a notch at once,
 * flares the pens and leaves a bead on each line. Where a block of words holds the middle, the ring gives way to a rack
 * bent round the block and the wheel runs round its outside.
 *
 * Brightness follows the level alone. The toy is laid out once per layout and theme; a new layout dissolves in over
 * the last frame of the old one.
 */

// -- Local Imports --
import { CANVAS_LAYER_PROGRAM, createCanvasLayer } from "./canvasLayer";
import { drawBeads, drawGear, drawLines } from "./spirograph/draw";
import { createRoll, reseed, stepRoll } from "./spirograph/roll";
import { layToy } from "./spirograph/toy";
import { createTrail } from "./spirograph/trail";
import { createDissolve } from "./shared/dissolve";
import { begin, inks, lineKey, room, veil } from "./shared/lines";
import { mockStage } from "./shared/mockStage";

// -- Type Imports --
import type { Candidate, Frame, Kit, ProgramSource } from "./kit";
import type { Room } from "./shared/lines";
import type { Toy } from "./spirograph/toy";

/** The programs Spirograph compiles, for warming the shader cache ahead of the stage. */
export const SPIROGRAPH_PROGRAMS: readonly ProgramSource[] = [CANVAS_LAYER_PROGRAM];

// Frames a new stage geometry must hold before the toy is laid out on it.
const SETTLE = 3;

export function createSpirograph(kit: Kit): Candidate {
  const layer = createCanvasLayer(kit);
  const ctx = layer.ctx;
  const fade = createDissolve(layer);
  const roll = createRoll();
  const trail = createTrail();

  let L: Room | null = null;
  let T: Toy | null = null;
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
      const light = st.light === 1;

      // The toy is laid out again when the stage, the theme or a working part moved and has held still for a few
      // frames. A faded control stays a working part, so a control fade never re-lays it.
      const want = lineKey(st);
      if (want !== key) {
        if (want === pending) age++;
        else {
          pending = want;
          age = 0;
        }
        if (!key || age >= SETTLE) key = want;
      }
      if (!L || !T || !shade || builtKey !== key) {
        if (L !== null && !f.still) fade.capture();
        builtKey = key;
        L = room(st);
        T = layToy(L);
        shade = veil(st, L, layer.scratch);
        reseed(roll, T, trail);
      }

      const s = f.sig;
      stepRoll(roll, T, trail, s, f.playing && s.drive > 0, f.playing, f.dt);

      begin(ctx, st);
      const cols = inks(st.palette, light);
      drawGear(ctx, T, roll, light);
      drawLines(ctx, trail, roll.clock, cols, s.level, light);
      drawBeads(ctx, T, roll, [s.bass, s.mid, s.high], cols, light);
      ctx.drawImage(shade, 0, 0, st.w, st.h);

      fade.draw(f.dt);
      layer.present();
    },
    dispose() {
      L = null;
      T = null;
      shade = null;
      fade.dispose();
      layer.dispose();
    },
  };
}
