/*
 * Phyllotaxis: a seed head that is still growing, drawn with Canvas 2D through the canvas layer. Seeds are born at the
 * centre, each a golden angle round from the last, and pushed outward by the ones that follow, so the rim is the oldest
 * part of the song. The head is cut into twenty-four rings, bass innermost, and each ring is as wide as its band is
 * loud. The seed born on a beat is born large and keeps its size to the rim, so the rhythm draws arms through the head.
 * With the cover centered the seeds come out from behind the tile; with a lyric box mid-stage they come out from behind
 * the box, and a seed shrinks to nothing behind the words and the corner tile.
 *
 * Brightness follows the level alone; the beat and the bands only move and size the seeds. The head is laid out once
 * per layout and theme; a new layout dissolves in over the last frame of the old one.
 */

// -- Local Imports --
import { CANVAS_LAYER_PROGRAM, createCanvasLayer } from "./canvasLayer";
import { layHead } from "./phyllotaxis/head";
import { createGrowth, stepGrowth } from "./phyllotaxis/motion";
import { createSeeds, paintSeeds, placeSeeds } from "./phyllotaxis/seeds";
import { createDissolve } from "./shared/dissolve";
import { begin, inks, levelLight, lineKey, room } from "./shared/lines";
import { mockStage } from "./shared/mockStage";

// -- Type Imports --
import type { Candidate, Frame, Kit, ProgramSource } from "./kit";
import type { Head } from "./phyllotaxis/head";
import type { Seeds } from "./phyllotaxis/seeds";

/** The programs Phyllotaxis compiles, for warming the shader cache ahead of the stage. */
export const PHYLLOTAXIS_PROGRAMS: readonly ProgramSource[] = [CANVAS_LAYER_PROGRAM];

// Frames a new stage geometry must hold before the head is laid out on it.
const SETTLE = 3;

export function createPhyllotaxis(kit: Kit): Candidate {
  const layer = createCanvasLayer(kit);
  const ctx = layer.ctx;
  const fade = createDissolve(layer);
  const G = createGrowth();

  let H: Head | null = null;
  let S: Seeds | null = null;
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

      // The head is laid out again when the stage, the theme or a working part moved and has held still for a few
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
      if (!H || !S || builtKey !== key) {
        if (H !== null && !f.still) fade.capture();
        builtKey = key;
        H = layHead(room(st));
        S = createSeeds(H.total);
      }

      const s = f.sig;
      stepGrowth(G, s, f.playing && s.drive > 0, f.playing, f.dt);
      placeSeeds(S, H, G, s);

      begin(ctx, st);
      paintSeeds(ctx, S, inks(st.palette, light), levelLight(s.level, 0.5), light);

      fade.draw(f.dt);
      layer.present();
    },
    dispose() {
      H = null;
      S = null;
      fade.dispose();
      layer.dispose();
    },
  };
}
