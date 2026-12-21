/*
 * Pixel Sort (Cyber): the cover in the tile's place, sorted while you watch, drawn with Canvas 2D through the canvas
 * layer. Every column runs a real odd-even sort at 256 px, bright pixels sinking so the light pours down the picture
 * in gradients round the dark shapes; lettering is keyed low, so titles hold. Loudness lowers the threshold and
 * speeds the passes, each column's band adds its own once the passage is loud, and when the music falls the cover
 * sorts itself back to its home rows, so a quiet passage reads as the cover.
 *
 * Moving pixels carry the light: a pixel that swapped glows and blooms past the tile by night, and spills as a
 * coloured haze by day. A beat is a write head crossing the tile, alternating direction, bursting the columns it
 * passes; the head is a pale line, never the cover's colour, so a red cover cannot flash red. A surge sorts
 * everything; a cut and a pause heal it, the pause dimmed. Under Calm only the loudness moves.
 */

// -- Local Imports --
import { CANVAS_LAYER_PROGRAM, createCanvasLayer } from "./canvasLayer";
import { rasterize } from "./pixelSort/raster";
import { SORT_SIZE, createSortState, keySort, stepSort } from "./pixelSort/sort";
import { controlRects, coverSource, createEcho, echoGrab, echoPaint, echoStep, grid, home, letters, shadow } from "./shared/coverPlay";
import { begin, clamp, rgba } from "./shared/lines";
import { mockStage } from "./shared/mockStage";
import { readCover } from "./shared/paint";
import { restRect } from "./shared/rings";

// -- Type Imports --
import type { Candidate, Frame, Kit, ProgramSource } from "./kit";

/** The programs Pixel Sort compiles, for warming the shader cache ahead of the stage. */
export const PIXEL_SORT_PROGRAMS: readonly ProgramSource[] = [CANVAS_LAYER_PROGRAM];

export function createPixelSort(kit: Kit): Candidate {
  const layer = createCanvasLayer(kit);
  const ctx = layer.ctx;
  const N = SORT_SIZE;

  /** A 256 px canvas and the pixel buffer written into it. */
  const plane = () => {
    const cv = layer.scratch(N, N);
    const c = cv.getContext("2d");
    if (!c) throw new Error("2d context unavailable");
    return { cv, c, img: c.createImageData(N, N) };
  };
  const pic = plane();
  const glow = plane();
  const spill = plane();

  const sort = createSortState();
  const echo = createEcho(layer.scratch);
  // The cover key while the track has no art, so its stand-in colours are read once.
  const none = {};
  let coverKey: object | null = null;
  let coverTag = "";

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

      const src = coverSource(f.cover, none, st.palette, (n) => readCover(layer.scratch, f.cover, n, st.palette));
      const cover = grid(src, N, N);
      if (src.key !== coverKey || src.tag !== coverTag) {
        coverKey = src.key;
        coverTag = src.tag;
        keySort(sort, cover.norm, letters(src).zone);
      }

      const { headX, level } = stepSort(sort, f.sig, f.playing, f.t, f.dt);
      rasterize(sort, cover.rgb, light, pic.img.data, glow.img.data, spill.img.data);
      pic.c.putImageData(pic.img, 0, 0);
      const bloom = light ? spill : glow;
      bloom.c.putImageData(bloom.img, 0, 0);

      const h = home(st.geo);
      begin(ctx, st);
      // The sorted picture again at the size of the stage: the streaks the tile pours, laid wide behind it.
      echoStep(echo, f.sig, f.playing, f.dt);
      echoPaint(ctx, st, echo, (0.22 + 0.4 * sort.lv) * sort.wake);

      // The words and the controls rest on the stage ground, under the tile so a rest never fogs its edge; the
      // queue keeps its own card.
      const gr = st.ground;
      for (const r of st.geo.hush) restRect(ctx, r, gr, 0.9, 12, 46);
      for (const r of controlRects(st.geo)) restRect(ctx, r, gr, 0.85, 8, 30);
      const fl = st.geo.floor;
      if (fl != null) {
        const gd = ctx.createLinearGradient(0, fl - 30, 0, fl);
        gd.addColorStop(0, rgba(gr, 0));
        gd.addColorStop(1, rgba(gr, 0.9));
        ctx.fillStyle = gd;
        ctx.fillRect(0, fl - 30, st.w, st.h - fl + 30);
      }

      // The tile on its own shadow. By night the moving pixels bloom out from under it; by day the panel's spill
      // is a coloured haze on the ground, not added light.
      shadow(ctx, h, light);
      ctx.save();
      if (light) {
        ctx.globalCompositeOperation = "multiply";
        ctx.globalAlpha = 0.5 * sort.wake;
        ctx.filter = `blur(${Math.round(h.w * 0.06)}px) saturate(1.8)`;
      } else {
        ctx.globalCompositeOperation = "lighter";
        ctx.globalAlpha = 0.9 * sort.wake;
        ctx.filter = `blur(${Math.round(h.w * 0.05)}px)`;
      }
      ctx.drawImage(bloom.cv, h.x - h.w * 0.05, h.y - h.h * 0.05, h.w * 1.1, h.h * 1.1);
      ctx.filter = "none";
      ctx.restore();
      ctx.save();
      ctx.beginPath();
      ctx.roundRect(h.x, h.y, h.w, h.h, h.rad);
      ctx.clip();
      ctx.imageSmoothingEnabled = false;
      ctx.drawImage(pic.cv, h.x, h.y, h.w, h.h);
      ctx.imageSmoothingEnabled = true;
      ctx.restore();
      echoGrab(echo, layer.canvas, st.dpr, h);

      // The write head: a pale line with a short wake, inside the tile only.
      if (headX >= 0 && headX <= 1) {
        const hx = h.x + headX * h.w;
        const a = clamp(0.35 + 0.45 * sort.headAmp, 0, 0.85) * sort.wake * (0.35 + 0.65 * level);
        ctx.save();
        ctx.beginPath();
        ctx.roundRect(h.x, h.y, h.w, h.h, h.rad);
        ctx.clip();
        const tail = h.w * 0.1 * -sort.dir;
        const wg = ctx.createLinearGradient(hx, 0, hx + tail, 0);
        wg.addColorStop(0, `rgba(225, 245, 255, ${a * 0.45})`);
        wg.addColorStop(1, "rgba(225, 245, 255, 0)");
        ctx.fillStyle = wg;
        ctx.fillRect(Math.min(hx, hx + tail), h.y, Math.abs(tail), h.h);
        ctx.fillStyle = `rgba(235, 250, 255, ${a})`;
        ctx.fillRect(hx - 1, h.y, 2, h.h);
        ctx.restore();
      }

      layer.present();
    },
    dispose() {
      layer.dispose();
    },
  };
}
