/*
 * Marquee: a lamp board that runs the song's title, drawn with Canvas 2D through the canvas layer. Around a centered
 * cover in the Player it is a zipper wrapped on three sides, the side runs ending above the app's own title; where
 * the stage has a free band it is one straight board. The title is rastered with the system font and read back as
 * lamps, once per title, so any script and any length runs. Each letter rides the band under it, a beat lifts the
 * letters in a wave from the middle of the board, and the rail nearest the cover shows the spectrum. A new title
 * follows the old one in from the end of the board.
 *
 * Brightness follows the eased level; the lamps share one supply, so the beat only moves letters. The board and the
 * veil are laid out once per layout and theme; a new layout dissolves in over the last frame of the old one.
 */

// -- Local Imports --
import { CANVAS_LAYER_PROGRAM, createCanvasLayer } from "./canvasLayer";
import { layBoard } from "./marquee/board";
import { createMarqueeRun, drawMarquee, setTitle, stepMarquee } from "./marquee/lamps";
import { createDissolve } from "./shared/dissolve";
import { lineKey, room, veil } from "./shared/lines";
import { mockStage } from "./shared/mockStage";

// -- Type Imports --
import type { Candidate, Frame, Kit, ProgramSource } from "./kit";
import type { Board } from "./marquee/board";

/** The programs Marquee compiles, for warming the shader cache ahead of the stage. */
export const MARQUEE_PROGRAMS: readonly ProgramSource[] = [CANVAS_LAYER_PROGRAM];

// Frames a new stage geometry must hold before the board is laid out on it.
const SETTLE = 3;

export function createMarquee(kit: Kit): Candidate {
  const layer = createCanvasLayer(kit);
  const ctx = layer.ctx;
  const fade = createDissolve(layer);
  const run = createMarqueeRun();

  let board: Board | null = null;
  let shade: OffscreenCanvas | null = null;
  let glowCv: OffscreenCanvas | null = null;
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

      // The board is laid out again when the stage, the theme or a working part moved and has held still for a few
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
      if (!board || !shade || !glowCv || builtKey !== key) {
        if (board !== null && !f.still) fade.capture();
        builtKey = key;
        const L = room(st);
        board = layBoard(L);
        shade = veil(st, L, layer.scratch, { grow: [14, 9], blur: 11 });
        glowCv = layer.scratch(Math.max(2, Math.round(st.w / 3)), Math.max(2, Math.round(st.h / 3)));
      }

      setTitle(run, board, f.words?.title ?? "", layer.scratch);
      stepMarquee(run, f.sig, f.dt, f.playing);
      drawMarquee(ctx, board, run, st, f.sig, f.dt, glowCv);
      ctx.drawImage(shade, 0, 0, st.w, st.h);

      fade.draw(f.dt);
      layer.present();
    },
    dispose() {
      board = null;
      shade = null;
      glowCv = null;
      fade.dispose();
      layer.dispose();
    },
  };
}
