/*
 * Woven (Canvas): the cover re-woven as a tapestry in the tile's place, on a small frame loom, drawn with Canvas 2D
 * through the canvas layer. The warp carries the cover inked faintly, so even the unwoven part reads as the cover. As
 * the song plays the weft goes in pick by pick from the bottom, a whole cloth in about a minute and a half of loud
 * music. The cloth is weft-faced, in a basket of yarns cut from the cover, a tone between two yarns hatched in
 * interlocked teeth and lettering woven in two yarns in half-height passes.
 *
 * The same loom carries a great kilim across the whole stage (woven/kilim.ts), in yarns dyed from the cover: beside the
 * centred tile it leaves a dark plain stripe for the words, and with the small tile sewn on as a patch it is the picture.
 *
 * A beat is the reed: it packs the newest picks and lays one silk float on each cloth, which stays. Nothing flashes.
 * The cloth follows the paint picture rule: a new one on a track, layout or theme change, never on a seek. Under Calm
 * the weft keeps an even hand on the loudness alone and no silk is laid.
 */

// -- Local Imports --
import { CANVAS_LAYER_PROGRAM, createCanvasLayer } from "./canvasLayer";
import { coverSource, grid, home, letters, shadow } from "./shared/coverPlay";
import { mockStage } from "./shared/mockStage";
import { createPicture, keep, paintKey, readCover, rng, seedOf, surface } from "./shared/paint";
import { cutYarns, readCartoon } from "./woven/cartoon";
import { cell, clipTile, silk, weaveRow, yarnStyles } from "./woven/cloth";
import { createKilim } from "./woven/kilim";
import { isPatch } from "./woven/plan";
import { drawPatch, drawShuttle, drawUprights, drawWarp, woodOf } from "./woven/loom";

// -- Type Imports --
import type { Cartoon } from "./woven/cartoon";
import type { Loom } from "./woven/cloth";
import type { Candidate, Frame, Kit, ProgramSource } from "./kit";
import type { Ctx2D, Rgb } from "./shared/paint";

/** The programs Woven compiles, for warming the shader cache ahead of the stage. */
export const WOVEN_PROGRAMS: readonly ProgramSource[] = [CANVAS_LAYER_PROGRAM];

// The scene's own seed.
const WOVEN_SEED = 5;
// The cover is read upright once at this size for the inked warp.
const ART = 512;
// A picture never starts bare: this share of the cloth is woven when it begins.
const START_WOVEN = 0.34;
// Picks laid in one frame while that share is first woven.
const PICKS = 4;

export function createWoven(kit: Kit): Candidate {
  const layer = createCanvasLayer(kit);
  const ctx = layer.ctx;
  const pic = createPicture(layer);
  const kilim = createKilim(layer.scratch);

  // The cover key while the track has no art, so its stand-in colours are read once.
  const none = {};
  let coverKey: object | null = null;
  let coverTag = "";
  let art: OffscreenCanvas | null = null;
  const cartoons = new Map<string, { cl: Cartoon; styles: ReturnType<typeof yarnStyles> }>();

  let cloth: OffscreenCanvas | null = null;
  let lx: Ctx2D | null = null;
  // The cover's bytes, read once and shared by every reading of it while a picture is built.
  let bytes: Uint8ClampedArray | null = null;
  // What is left to prepare for the tile's loom, one part a frame, and whether the kilim is laid.
  let jobs: (() => void)[] = [];
  let stringUp: (() => void) | null = null;
  let laid = false;
  let turn = 0;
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
      const wood = woodOf(dark);

      const hm = home(s.geo);
      const corner = isPatch(s.geo);
      // A coarser warp on the small corner tile, so it still reads as cloth.
      const N = hm.w < 200 ? 46 : 104;
      const P = hm.w / N;
      // Picks are packed tighter than the warp is spaced, as in a weft-faced cloth.
      const R = Math.max(8, Math.round(hm.h / (P * 1.3)));
      const lm: Loom = { hm, P, ph: hm.h / R };

      const src = coverSource(f.cover, none, s.palette, (n) => (n === ART && bytes ? bytes : readCover(layer.scratch, f.cover, n, s.palette)));
      const fresh = due || !cloth || !lx;
      if (fresh && (!art || src.key !== coverKey || src.tag !== coverTag)) {
        coverKey = src.key;
        coverTag = src.tag;
        cartoons.clear();
        art = layer.scratch(ART, ART);
        bytes = readCover(layer.scratch, f.cover, ART, s.palette);
        const px = new ImageData(ART, ART);
        px.data.set(bytes);
        art.getContext("2d")?.putImageData(px, 0, 0);
      }
      if (!art) return;
      const ck = `${N}x${R}`;
      if (fresh) {
        [cloth, lx] = surface(layer.scratch, W, H, dpr, cloth);
        st.rnd = rng(seedOf(f.trackSeq, WOVEN_SEED));
        st.rows = R * START_WOVEN;
        st.drawn = 0;
        st.pack = 0;
        const seed = st.rnd() * 1e9;
        kilim.clear();
        stringUp = () => kilim.start(s, grid(src, 96, 96), wood, seed, f.still);
        laid = false;
        turn = 0;
        let yarn: Rgb[] | undefined;
        jobs = cartoons.has(ck)
          ? []
          : [
              () => grid(src, ART, ART),
              () => {
                grid(src, 256, 256);
                grid(src, N, R);
              },
              () => letters(src),
              () => {
                yarn = cutYarns(grid(src, N, R));
              },
              () => {
                const cl = readCartoon(grid(src, N, R), letters(src), grid(src, 256, 256), yarn);
                cartoons.set(ck, { cl, styles: yarnStyles(cl) });
                bytes = null;
              },
            ];
      }
      // A new picture reads the cover in its first frame, strings the warp in the next and is filled in over the ones
      // after, the stage and the tile by turns, so no frame waits for the whole of it. A still is built at once.
      if (f.still) {
        stringUp?.();
        stringUp = null;
        for (const job of jobs) job();
        jobs = [];
        laid = kilim.lay(true, !dark);
      } else if (!fresh) {
        if (stringUp) {
          stringUp();
          stringUp = null;
        } else if (jobs.length && (laid || turn++ % 2)) jobs.shift()?.();
        else if (!laid) laid = kilim.lay(false, !dark);
      }
      const loom = cartoons.get(ck);
      const ready = loom !== undefined && lx !== null && st.drawn >= Math.floor(st.rows);

      const on = f.playing && sig.drive > 0;
      if (ready && f.playing && !f.still && st.rows < R) {
        st.rows = Math.min(R, st.rows + f.dt * (R / 100) * (0.35 + 0.9 * sig.loudness + (on ? 0.3 * sig.mid : 0)));
      }
      if (loom && lx) {
        const last = f.still ? R : st.drawn + PICKS;
        while (st.drawn < Math.min(last, Math.floor(st.rows))) weaveRow(lx, loom.cl, loom.styles, lm, st.drawn++);
      }
      if (ready && loom && lx && on && sig.beat > 0 && st.drawn < R) {
        silk(lx, loom.cl, lm, st.drawn - 1, s.palette, st.rnd);
        st.pack = 1;
      }
      st.pack *= Math.exp(-f.dt / 0.12);

      if (laid) kilim.step(f);
      ctx.setTransform(1, 0, 0, 1, 0, 0);
      ctx.globalCompositeOperation = "source-over";
      ctx.globalAlpha = 1;
      kilim.draw(ctx, s);
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);

      shadow(ctx, hm, !dark, 0.6);
      if (corner) drawPatch(ctx, hm, dark);
      else drawUprights(ctx, lm, wood);
      const fell = hm.y + hm.h - (ready ? st.rows : st.drawn) * lm.ph;
      drawWarp(ctx, lm, N, art, fell, dark);
      // The cloth, the newest pick pressed down a touch while the reed packs it.
      ctx.translate(0, st.pack * lm.ph * 0.4);
      if (cloth) ctx.drawImage(cloth, 0, 0, W, H);
      ctx.restore();

      // The weft going in: the open pick partly across, the shuttle at its head.
      if (ready && st.drawn < R) {
        const { cl, styles } = loom;
        const r = st.drawn;
        const upto = Math.floor((st.rows - Math.floor(st.rows)) * N);
        ctx.save();
        clipTile(ctx, hm);
        for (let n = 0; n < upto; n++) cell(ctx, cl, styles, lm, r, r % 2 === 0 ? n : N - 1 - n);
        ctx.restore();
        drawShuttle(ctx, lm, N, r, upto, fell, wood);
      }
      pic.over(f.dt);
      layer.present();
    },
    dispose() {
      cloth = null;
      lx = null;
      art = null;
      bytes = null;
      jobs = [];
      stringUp = null;
      cartoons.clear();
      pic.dispose();
      kilim.dispose();
      layer.dispose();
    },
  };
}
