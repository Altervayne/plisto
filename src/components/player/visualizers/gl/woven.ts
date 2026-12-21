/*
 * Woven (Canvas): the cover re-woven as a tapestry in the tile's place, on a small frame loom, drawn with Canvas 2D
 * through the canvas layer. The warp carries the cover inked faintly, so even the unwoven part reads as the cover. As
 * the song plays the weft goes in pick by pick from the bottom, a whole cloth in about a minute and a half of loud
 * music. The cloth is weft-faced, in a basket of yarns cut from the cover, a tone between two yarns hatched in
 * interlocked teeth and lettering woven in two yarns in half-height passes.
 *
 * A beat is the reed: it packs the newest pick and lays one silk float on its brightest stretch, which stays. Nothing
 * flashes. The cloth follows the paint picture rule: a new one on a track, layout or theme change, never on a seek.
 * Under Calm the weft keeps an even hand on the loudness alone and no silk is laid.
 */

// -- Local Imports --
import { CANVAS_LAYER_PROGRAM, createCanvasLayer } from "./canvasLayer";
import { coverSource, createEcho, echoGrab, echoPaint, echoStep, grid, home, letters, shadow } from "./shared/coverPlay";
import { mockStage } from "./shared/mockStage";
import { createPicture, createReserve, css, grain, keep, paintKey, readCover, rng, seedOf, surface } from "./shared/paint";
import { readCartoon } from "./woven/cartoon";
import { cell, clipTile, silk, weaveRow, yarnStyles } from "./woven/cloth";
import { drawShuttle, drawUprights, drawWarp, woodOf } from "./woven/loom";

// -- Type Imports --
import type { Cartoon } from "./woven/cartoon";
import type { Loom } from "./woven/cloth";
import type { Candidate, Frame, Kit, ProgramSource } from "./kit";
import type { Ctx2D } from "./shared/paint";

/** The programs Woven compiles, for warming the shader cache ahead of the stage. */
export const WOVEN_PROGRAMS: readonly ProgramSource[] = [CANVAS_LAYER_PROGRAM];

// The scene's own seed.
const WOVEN_SEED = 5;
// The cover is read upright once at this size for the inked warp.
const ART = 512;
// A picture never starts bare: this share of the cloth is woven when it begins.
const START_WOVEN = 0.34;

export function createWoven(kit: Kit): Candidate {
  const layer = createCanvasLayer(kit);
  const ctx = layer.ctx;
  const pic = createPicture(layer);
  const weave = grain(layer.scratch, "weave", 9);
  const reserve = createReserve(layer.scratch);
  const echo = createEcho(layer.scratch);

  // The cover key while the track has no art, so its stand-in colours are read once.
  const none = {};
  let coverKey: object | null = null;
  let coverTag = "";
  let art: OffscreenCanvas | null = null;
  const cartoons = new Map<string, { cl: Cartoon; styles: ReturnType<typeof yarnStyles> }>();

  let cloth: OffscreenCanvas | null = null;
  let lx: Ctx2D | null = null;
  let wovenFrom: Cartoon | null = null;
  const st = { rows: 0, drawn: 0, pack: 0, rnd: rng(WOVEN_SEED) };

  return {
    mode: "image",
    bloom: 0,
    exposure: 1,
    inkGain: 1,
    trail: null,
    vignette: 0,
    draw(f: Frame) {
      const s = mockStage(kit, f);
      const { w: W, h: H, dpr } = s;
      if (W < 2 || H < 2) return;
      const sig = f.sig;
      const dark = s.light === 0;
      const rects = keep(s);
      const due = pic.due(paintKey(s, f, rects), f.still);
      layer.begin();

      const hm = home(s.geo);
      // A coarser warp on the small corner tile, so it still reads as cloth.
      const N = hm.w < 200 ? 46 : 104;
      const P = hm.w / N;
      // Picks are packed tighter than the warp is spaced, as in a weft-faced cloth.
      const R = Math.max(8, Math.round(hm.h / (P * 1.3)));
      const lm: Loom = { hm, P, ph: hm.h / R };

      const src = coverSource(f.cover, none, s.palette, (n) => readCover(layer.scratch, f.cover, n, s.palette));
      if (!art || src.key !== coverKey || src.tag !== coverTag) {
        coverKey = src.key;
        coverTag = src.tag;
        cartoons.clear();
        art = layer.scratch(ART, ART);
        art.getContext("2d")?.putImageData(new ImageData(readCover(layer.scratch, f.cover, ART, s.palette), ART, ART), 0, 0);
      }
      const ck = `${N}x${R}`;
      let loom = cartoons.get(ck);
      if (!loom) {
        const cl = readCartoon(grid(src, N, R), letters(src), grid(src, 256, 256));
        loom = { cl, styles: yarnStyles(cl) };
        cartoons.set(ck, loom);
      }
      const { cl, styles } = loom;

      if (due || !cloth || !lx || wovenFrom !== cl) {
        [cloth, lx] = surface(layer.scratch, W, H, dpr, cloth);
        st.rnd = rng(seedOf(f.trackSeq, WOVEN_SEED));
        st.rows = R * START_WOVEN;
        st.drawn = 0;
        st.pack = 0;
        wovenFrom = cl;
      }

      const on = f.playing && sig.drive > 0;
      if (f.playing && !f.still && st.rows < R) {
        st.rows = Math.min(R, st.rows + f.dt * (R / 100) * (0.35 + 0.9 * sig.loudness + (on ? 0.3 * sig.mid : 0)));
      }
      while (st.drawn < Math.floor(st.rows)) weaveRow(lx, cl, styles, lm, st.drawn++);
      if (on && sig.beat > 0 && st.drawn > 0 && st.drawn < R) {
        silk(lx, cl, lm, st.drawn - 1, s.palette, st.rnd);
        st.pack = 1;
      }
      st.pack *= Math.exp(-f.dt / 0.12);

      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      ctx.globalCompositeOperation = "source-over";
      ctx.globalAlpha = 1;
      ctx.fillStyle = css(s.ground);
      ctx.fillRect(0, 0, W, H);
      weave(ctx, W, H, dark ? 0.05 : 0.08);
      // The cloth at the size of the stage: the weave the music has laid so far, a great hanging behind the loom.
      echoStep(echo, sig, f.playing, f.dt);
      echoPaint(ctx, s, echo, 0.3 + 0.35 * sig.level);

      const wood = woodOf(dark);
      shadow(ctx, hm, !dark, 0.6);
      drawUprights(ctx, lm, wood, s.geo.place === "corner");
      const fell = hm.y + hm.h - st.rows * lm.ph;
      drawWarp(ctx, lm, N, art, fell, dark);
      // The cloth, the newest pick pressed down a touch while the reed packs it.
      ctx.translate(0, st.pack * lm.ph * 0.4);
      ctx.drawImage(cloth, 0, 0, W, H);
      ctx.restore();

      // The weft going in: the open pick partly across, the shuttle at its head.
      if (st.drawn < R) {
        const r = st.drawn;
        const upto = Math.floor((st.rows - Math.floor(st.rows)) * N);
        ctx.save();
        clipTile(ctx, hm);
        for (let n = 0; n < upto; n++) cell(ctx, cl, styles, lm, r, r % 2 === 0 ? n : N - 1 - n);
        ctx.restore();
        drawShuttle(ctx, lm, N, r, upto, fell, wood);
      }
      echoGrab(echo, layer.canvas, dpr, hm);
      reserve(ctx, rects.filter((q) => q.kind === "text" || q.kind === "control"), s.ground, W, H, dpr, 0.75, 0.5);
      pic.over(f.dt);
      layer.present();
    },
    dispose() {
      cloth = null;
      lx = null;
      art = null;
      cartoons.clear();
      pic.dispose();
      layer.dispose();
    },
  };
}
