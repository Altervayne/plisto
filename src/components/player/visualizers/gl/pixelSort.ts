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
 *
 * Round the tile the stage is the machine: a real sorting network whose lanes run into the tile and out of it like
 * the pins of a chip, carrying the cover's pixels in shuffled and out in order of brightness. Loudness says how many
 * lanes carry colour and how fast, each band widens its own lanes, and every beat fires the comparators in step with
 * the write head and shoves the stream on. A surge floods the lanes; a cut empties them.
 */

// -- Local Imports --
import { CANVAS_LAYER_PROGRAM, createCanvasLayer } from "./canvasLayer";
import { createFlow, stepFlow } from "./pixelSort/flow";
import { layoutNet } from "./pixelSort/layout";
import { drawFires, drawHoles, drawPlate, drawWaves, laneWidths } from "./pixelSort/plate";
import { rasterize } from "./pixelSort/raster";
import { SORT_SIZE, createSortState, keySort, stepSort } from "./pixelSort/sort";
import { FINE, WAVES, routeWaves, sample, tones } from "./pixelSort/waves";
import { coverSource, grid, home, letters, shadow } from "./shared/coverPlay";
import { begin, clamp, lineKey } from "./shared/lines";
import { mockStage } from "./shared/mockStage";
import { readCover } from "./shared/paint";

// -- Type Imports --
import type { Candidate, Frame, Kit, ProgramSource } from "./kit";
import type { NetLayout } from "./pixelSort/layout";
import type { Route, Tones } from "./pixelSort/waves";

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
  // The cover key while the track has no art, so its stand-in colours are read once.
  const none = {};
  let coverKey: object | null = null;
  let coverTag = "";

  // The network round the tile, laid out once per layout and routed once per cover on it.
  const flow = createFlow();
  let netKey = "";
  let net: NetLayout | null = null;
  let tone: Tones | null = null;
  let waves: Route[][] = [];
  let plate: OffscreenCanvas | null = null;
  let holes: OffscreenCanvas | null = null;
  const widths = new Float32Array(32);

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
      const fresh = src.key !== coverKey || src.tag !== coverTag;
      if (fresh) {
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
      const key = lineKey(st);
      if (fresh || key !== netKey || !net || !tone || !plate || !holes) {
        netKey = key;
        net = layoutNet(st.w, st.h, st.geo);
        tone = tones(sample(grid(src, WAVES * FINE, net.n * FINE)), light);
        waves = routeWaves(net, tone, light);
        plate = layer.scratch(st.w * st.dpr, st.h * st.dpr);
        holes = layer.scratch(st.w * st.dpr, st.h * st.dpr);
        const pc = plate.getContext("2d");
        const hc = holes.getContext("2d");
        if (!pc || !hc) throw new Error("2d context unavailable");
        drawPlate(pc, st, net, tone.ink);
        drawHoles(hc, st, net);
      }
      stepFlow(flow, sort, f.sig, f.playing, level, f.dt);

      // The network, on the stage ground. Its lanes are routed clear of the words and end above the controls.
      begin(ctx, st);
      ctx.drawImage(plate, 0, 0, st.w, st.h);
      ctx.globalAlpha = (0.72 + 0.28 * level) * sort.wake;
      drawWaves(ctx, st, net, waves, flow, laneWidths(net.n, sort.bands, level, widths));
      ctx.globalAlpha = 1;
      ctx.drawImage(holes, 0, 0, st.w, st.h);
      drawFires(ctx, st, net, flow, tone);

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
