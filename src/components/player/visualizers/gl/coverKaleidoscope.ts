/*
 * Cover Kaleidoscope (Classic): Mandala's sibling with the cover itself as the glass, drawn with Canvas 2D through
 * the canvas layer. The scene paints the cover in the tile's place and folds it the way a two-mirror kaleidoscope
 * does: with the music up a mirror swings in over every other wedge, then over the rest, and the view closes in on
 * one wedge of the art, so the cover becomes a rosette of itself; quiet, the mirrors swing out and it is the cover
 * again. Round the tile, leaded rings lay the same wedge again, each one reflection dimmer.
 *
 * A small tile in a corner is the eyepiece instead, and the stage is what it looks into: a three-mirror scope whose
 * reflections of the cover fill the free stage (scope.ts, scopeShader.ts).
 *
 * The wedge is picked once per cover where the art has colour and no lettering the tile or the rings can reach.
 * Brightness follows the eased level alone; the beat only moves the mirrors and the rings, and the
 * tile is dimmed by as much as the beat's share of the fold would brighten it. The rest under the words
 * is built once per layout and theme; a new layout dissolves in over the last frame of the old one.
 */

// -- Local Imports --
import { CANVAS_LAYER_PROGRAM, createCanvasLayer } from "./canvasLayer";
import { GLASS, LUMA_FOLDS, LUMA_GLASS, drawRings, drawTile, lumaEntry } from "./coverKaleidoscope/draw";
import { beatShade, createKaleidoMotion, stepKaleido } from "./coverKaleidoscope/motion";
import { createScope, fieldFor, isEyepiece, slideField, stepScope } from "./coverKaleidoscope/scope";
import { SCOPE_PROGRAM, createScopeView } from "./coverKaleidoscope/scopeShader";
import { pickSpots } from "./coverKaleidoscope/spots";
import { pickWindow } from "./coverKaleidoscope/window";
import { coverSource, grid, letters } from "./shared/coverPlay";
import { DISSOLVE_SECS, createDissolve } from "./shared/dissolve";
import { begin, lineKey } from "./shared/lines";
import { mockStage } from "./shared/mockStage";
import { readCover } from "./shared/paint";
import { restVeil } from "./shared/rings";

// -- Type Imports --
import type { KaleidoGlass } from "./coverKaleidoscope/draw";
import type { ScopeField } from "./coverKaleidoscope/scope";
import type { Spots } from "./coverKaleidoscope/spots";
import type { CoverSource } from "./shared/coverPlay";
import type { Candidate, Frame, Kit, ProgramSource } from "./kit";
import type { Scratch } from "./shared/paint";

/** The programs Cover Kaleidoscope compiles, for warming the shader cache ahead of the stage. */
export const COVER_KALEIDOSCOPE_PROGRAMS: readonly ProgramSource[] = [CANVAS_LAYER_PROGRAM, SCOPE_PROGRAM];

// Frames a new stage geometry must hold before the rest is built on it.
const SETTLE = 3;

/** The art laid 3 x 3 on a sheet, every copy mirrored at its edges, so a view past the art keeps going seamlessly. */
function mirrorSheet(scratch: Scratch, up: OffscreenCanvas): OffscreenCanvas {
  const U = up.width;
  const cv = scratch(U * 3, U * 3);
  const x = cv.getContext("2d");
  if (!x) throw new Error("2d context unavailable");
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
  return cv;
}

/** A cover laid into glass, with a small copy for reading its luma and the spots the scope looks at. */
interface Laid {
  glass: KaleidoGlass;
  small: KaleidoGlass;
  spots: Spots;
}

/**
 * Lays a cover into glass: the art upright, the 3 x 3 mirrored sheet, its window and its spots. One stage of the work
 * per step, so a new cover never holds a frame for all of it.
 */
function* layGlass(scratch: Scratch, src: CoverSource): Generator<undefined, Laid> {
  const U = GLASS;
  const up = scratch(U, U);
  const uc = up.getContext("2d");
  if (!uc) throw new Error("2d context unavailable");
  const img = uc.createImageData(U, U);
  img.data.set(src.read(U));
  uc.putImageData(img, 0, 0);
  const cv = mirrorSheet(scratch, up);
  yield;
  grid(src, 512, 512);
  grid(src, 256, 256);
  yield;
  const words = letters(src);
  yield;
  const win = pickWindow(grid(src, 96, 96), grid(src, 192, 192), words);
  const glass: KaleidoGlass = { up, cv, win, lum: [0, 0] };
  yield;
  return { glass, small: lumaGlass(scratch, glass), spots: pickSpots(grid(src, 96, 96), words) };
}

/** A small copy of the glass the tile luma is read from; a full-size sheet makes every sample a large readback. */
function lumaGlass(scratch: Scratch, g: KaleidoGlass): KaleidoGlass {
  const small = scratch(LUMA_GLASS, LUMA_GLASS);
  const sc = small.getContext("2d");
  if (!sc) throw new Error("2d context unavailable");
  sc.drawImage(g.up, 0, 0, LUMA_GLASS, LUMA_GLASS);
  return { up: small, cv: mirrorSheet(scratch, small), win: g.win, lum: [] };
}

export function createCoverKaleidoscope(kit: Kit): Candidate {
  const { gl } = kit;
  const layer = createCanvasLayer(kit);
  const ctx = layer.ctx;
  const fade = createDissolve(layer);
  const motion = createKaleidoMotion();
  const scope = createScope();
  const view = createScopeView(kit);
  // The cover key while the track has no art, so its stand-in colours are read once.
  const none = {};

  let glass: KaleidoGlass | null = null;
  // The next cover on its way into glass; the last one stays up until it is ready.
  let laying: Generator<undefined, Laid> | null = null;
  let spots: Spots | null = null;
  // The small glass the luma entries are read from, and the entries read so far.
  let lumaSrc: KaleidoGlass | null = null;
  let lumaRead: number[] = [];
  let coverKey: object | null = null;
  let coverTag = "";
  let shade: OffscreenCanvas | null = null;
  // The scope's place on the stage, and whether the tile is its eyepiece; the field outlives a move to the centre
  // while the scope fades out.
  let field: ScopeField | null = null;
  let aim: ScopeField | null = null;
  let scoped = false;
  let scopeA = 0;
  let viewed: KaleidoGlass | null = null;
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
      if (src.key !== coverKey || src.tag !== coverTag) {
        coverKey = src.key;
        coverTag = src.tag;
        laying = layGlass(layer.scratch, src);
      }
      if (laying) {
        let step = laying.next();
        while (f.still && !step.done) step = laying.next();
        if (step.done) {
          ({ glass, small: lumaSrc, spots } = step.value);
          lumaRead = [];
          laying = null;
        }
      }
      stepKaleido(motion, f.sig, f.dt);
      if (!glass) {
        begin(ctx, st);
        layer.present();
        return;
      }
      // The beat's dimming needs the luma at every fold; until it is read the tile is not dimmed.
      if (lumaSrc && lumaRead.length < LUMA_FOLDS) {
        lumaRead.push(lumaEntry(layer.scratch, lumaSrc, lumaRead.length));
        if (lumaRead.length === LUMA_FOLDS) glass.lum = lumaRead;
      }

      // The rest is built again when the stage, the theme or a working part moved and has held still for a few
      // frames.
      const want = lineKey(st);
      const aside = isEyepiece(st.geo, st.h);
      if (want !== key) {
        if (want === pending) age++;
        else {
          pending = want;
          age = 0;
        }
        // A cover leaving the centre or coming back to it changes the whole stage at once.
        if (!key || age >= SETTLE || aside !== scoped) key = want;
      }
      if (builtKey !== key) {
        const moved = builtKey !== "" && !f.still;
        // Within the scope only the field moves, and it slides.
        if (moved && !(scoped && aside)) fade.capture();
        builtKey = key;
        if (aside) {
          aim = fieldFor(st.geo, st.w, st.h);
          if (!scoped || !moved) field = { ...aim };
        } else shade = restVeil(st, layer.scratch);
        scoped = aside;
        if (!moved) scopeA = scoped ? 1 : 0;
      }

      scopeA = scoped ? 1 : Math.max(0, scopeA - f.dt / DISSOLVE_SECS);
      const under = scopeA > 0 && field !== null;
      if (under && field && spots) {
        if (viewed !== glass) {
          viewed = glass;
          view.load(glass.up, spots);
        }
        if (scoped && aim) slideField(field, aim, f.dt);
        stepScope(scope, f.sig, f.dt);
        view.draw(st, field, scope, f.sig.level);
      }

      if (scoped) ctx.clearRect(0, 0, st.w, st.h);
      else {
        begin(ctx, st);
        drawRings(ctx, st, motion, glass, f.sig.level);
        if (shade) ctx.drawImage(shade, 0, 0, st.w, st.h);
        // Back in the centre, the scope shows through until it has faded.
        if (under) {
          ctx.globalCompositeOperation = "destination-out";
          ctx.fillStyle = `rgba(0,0,0,${scopeA * scopeA * (3 - 2 * scopeA)})`;
          ctx.fillRect(0, 0, st.w, st.h);
          ctx.globalCompositeOperation = "source-over";
        }
      }
      drawTile(ctx, st, motion, glass, beatShade(motion, glass.lum));

      fade.draw(f.dt);
      if (under) {
        gl.enable(gl.BLEND);
        gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA);
        layer.present();
        gl.disable(gl.BLEND);
      } else layer.present();
    },
    dispose() {
      glass = null;
      laying = null;
      shade = null;
      viewed = null;
      view.dispose();
      fade.dispose();
      layer.dispose();
    },
  };
}
