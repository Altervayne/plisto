/*
 * Cover Kaleidoscope (Classic): Mandala's sibling with the cover itself as the glass, drawn with Canvas 2D through
 * the canvas layer. The scene paints the cover in the tile's place and folds it the way a two-mirror kaleidoscope
 * does: with the music up a mirror swings in over every other wedge, then over the rest, and the view closes in on
 * one wedge of the art, so the cover becomes a rosette of itself; quiet, the mirrors swing out and it is the cover
 * again. Round the tile, leaded rings lay the same wedge again, each one reflection dimmer.
 *
 * The wedge is picked once per cover where the art has colour and no lettering the tile or the rings can reach.
 * Brightness follows the eased level alone; the beat only moves the mirrors and the rings, and the
 * tile is dimmed by as much as the beat's share of the fold would brighten it. The rest under the words
 * is built once per layout and theme; a new layout dissolves in over the last frame of the old one.
 */

// -- Local Imports --
import { CANVAS_LAYER_PROGRAM, createCanvasLayer } from "./canvasLayer";
import { GLASS, drawRings, drawTile, glassLuma } from "./coverKaleidoscope/draw";
import { beatShade, createKaleidoMotion, stepKaleido } from "./coverKaleidoscope/motion";
import { pickWindow } from "./coverKaleidoscope/window";
import { coverSource, grid, letters } from "./shared/coverPlay";
import { createDissolve } from "./shared/dissolve";
import { begin, lineKey } from "./shared/lines";
import { mockStage } from "./shared/mockStage";
import { readCover } from "./shared/paint";
import { restVeil } from "./shared/rings";

// -- Type Imports --
import type { KaleidoGlass } from "./coverKaleidoscope/draw";
import type { CoverSource } from "./shared/coverPlay";
import type { Candidate, Frame, Kit, ProgramSource } from "./kit";
import type { Scratch } from "./shared/paint";

/** The programs Cover Kaleidoscope compiles, for warming the shader cache ahead of the stage. */
export const COVER_KALEIDOSCOPE_PROGRAMS: readonly ProgramSource[] = [CANVAS_LAYER_PROGRAM];

// Frames a new stage geometry must hold before the rest is built on it.
const SETTLE = 3;

/** Lays a cover into glass: the art upright, the 3 x 3 mirrored sheet, and its window. */
function makeGlass(scratch: Scratch, src: CoverSource): KaleidoGlass {
  const U = GLASS;
  const up = scratch(U, U);
  const uc = up.getContext("2d");
  const cv = scratch(U * 3, U * 3);
  const x = cv.getContext("2d");
  if (!uc || !x) throw new Error("2d context unavailable");
  const img = uc.createImageData(U, U);
  img.data.set(src.read(U));
  uc.putImageData(img, 0, 0);
  x.imageSmoothingQuality = "high";
  for (let j = 0; j < 3; j++) {
    for (let i = 0; i < 3; i++) {
      x.save();
      x.translate(i * U + (i === 1 ? 0 : U), j * U + (j === 1 ? 0 : U));
      x.scale(i === 1 ? 1 : -1, j === 1 ? 1 : -1);
      x.drawImage(up, 0, 0, U, U);
      x.restore();
    }
  }
  const glass: KaleidoGlass = { up, cv, win: pickWindow(grid(src, 96, 96), grid(src, 192, 192), letters(src)), lum: [0, 0] };
  glass.lum = glassLuma(scratch, glass);
  return glass;
}

export function createCoverKaleidoscope(kit: Kit): Candidate {
  const layer = createCanvasLayer(kit);
  const ctx = layer.ctx;
  const fade = createDissolve(layer);
  const motion = createKaleidoMotion();
  // The cover key while the track has no art, so its stand-in colours are read once.
  const none = {};

  let glass: KaleidoGlass | null = null;
  let coverKey: object | null = null;
  let coverTag = "";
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

      const src = coverSource(f.cover, none, st.palette, (n) => readCover(layer.scratch, f.cover, n, st.palette));
      if (!glass || src.key !== coverKey || src.tag !== coverTag) {
        coverKey = src.key;
        coverTag = src.tag;
        glass = makeGlass(layer.scratch, src);
      }

      // The rest is built again when the stage, the theme or a working part moved and has held still for a few
      // frames.
      const want = lineKey(st);
      if (want !== key) {
        if (want === pending) age++;
        else {
          pending = want;
          age = 0;
        }
        if (!key || age >= SETTLE) key = want;
      }
      if (!shade || builtKey !== key) {
        if (shade !== null && !f.still) fade.capture();
        builtKey = key;
        shade = restVeil(st, layer.scratch);
      }

      stepKaleido(motion, f.sig, f.dt);

      begin(ctx, st);
      drawRings(ctx, st, motion, glass, f.sig.level);
      ctx.drawImage(shade, 0, 0, st.w, st.h);
      drawTile(ctx, st, motion, glass, beatShade(motion, glass.lum));

      fade.draw(f.dt);
      layer.present();
    },
    dispose() {
      glass = null;
      shade = null;
      fade.dispose();
      layer.dispose();
    },
  };
}
