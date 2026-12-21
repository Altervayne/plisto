/*
 * Slit-scan (Fluid): the cover in the tile's place, cut into rows a backing pixel high, each showing the cover as it
 * was a moment ago, drawn with Canvas 2D through the canvas layer. The art sways on a slow current and takes one push
 * per beat, alternating sides; every row reads that motion through its own delay, set by its band (bass at the foot),
 * so a push travels down the picture as a wave. Each row drags fading, blurred copies of where it has been, like ink
 * drawn through water, and a faint refraction ripples the rows with the level.
 *
 * The wake fades out over the room the tile has on each side, short of the words, the queue and the stage edge.
 * Still, every row shows the same moment and the tile is the cover. Behind it a blurred copy of the cover drifts
 * across the stage, its light on the eased level; the motion never lights anything.
 */

// -- Local Imports --
import { CANVAS_LAYER_PROGRAM, createCanvasLayer } from "./canvasLayer";
import { backdrop, drawBackdrop } from "./slitScan/backdrop";
import { MAX_ROWS, createFlow, rowDelays, stepFlow, wakeRoom } from "./slitScan/flow";
import { drawRows } from "./slitScan/rows";
import { createEcho, echoGrab, echoPaint, echoStep, home } from "./shared/coverPlay";
import { begin, clamp, lineKey } from "./shared/lines";
import { mockStage } from "./shared/mockStage";
import { readCover } from "./shared/paint";
import { restVeil } from "./shared/rings";

// -- Type Imports --
import type { Backdrop } from "./slitScan/backdrop";
import type { Candidate, Frame, Kit, ProgramSource } from "./kit";

/** The programs Slit-scan compiles, for warming the shader cache ahead of the stage. */
export const SLIT_SCAN_PROGRAMS: readonly ProgramSource[] = [CANVAS_LAYER_PROGRAM];

// The cover is read at the most rows the tile can cut it into.
const COVER_SIZE = MAX_ROWS;

/** A backing-size canvas and its context. */
function plane(cv: OffscreenCanvas) {
  const c = cv.getContext("2d");
  if (!c) throw new Error("2d context unavailable");
  return c;
}

export function createSlitScan(kit: Kit): Candidate {
  const layer = createCanvasLayer(kit);
  const echo = createEcho(layer.scratch);
  const ctx = layer.ctx;
  const flow = createFlow();
  const delay = new Float32Array(MAX_ROWS);
  const tmp = new Float32Array(MAX_ROWS);

  // The cover key while the track has no art, so its stand-in colours are read once.
  const none = {};
  let cover: OffscreenCanvas | null = null;
  let coverKey: object | null = null;
  let coverTag = "";
  let coverId = 0;
  let back: Backdrop | null = null;

  let artCv: OffscreenCanvas | null = null;
  let wakeCv: OffscreenCanvas | null = null;

  let veil: OffscreenCanvas | null = null;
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
      const sig = f.sig;
      const dark = st.light === 0;
      const dpr = st.dpr;
      const W = st.w;
      const H = st.h;

      const tag = f.cover ? "" : st.palette.map((c) => c.join(",")).join("|");
      const ck = f.cover ?? none;
      if (!cover || ck !== coverKey || tag !== coverTag) {
        cover = layer.scratch(COVER_SIZE, COVER_SIZE);
        const data = readCover(layer.scratch, f.cover, COVER_SIZE, st.palette);
        plane(cover).putImageData(new ImageData(new Uint8ClampedArray(data), COVER_SIZE, COVER_SIZE), 0, 0);
        coverKey = ck;
        coverTag = tag;
        coverId++;
      }

      const hm = home(st.geo);
      const [roomL, roomR] = wakeRoom(st.geo, hm, W);
      stepFlow(flow, sig, f.playing, f.dt, hm.w, [roomL, roomR]);

      begin(ctx, st);
      // The backdrop across the whole stage; in the corner it is centred on the stage, and elsewhere it follows the
      // tile only as far as keeps it over every edge, so its own edge never shows.
      const big = Math.max(W, H) * 1.3;
      const bx = Math.sin(flow.phase * 0.3) * W * 0.04;
      const corner = st.geo.place === "corner";
      back = backdrop(layer.scratch, cover, String(coverId), big, dpr, back);
      ctx.save();
      ctx.globalAlpha = (dark ? 0.32 : 0.4) * (0.4 + 0.6 * sig.level);
      const reach = big / 2 - 100;
      const bcx = corner ? W / 2 : clamp(hm.cx, W - reach, reach);
      const bcy = corner ? H / 2 : clamp(hm.cy, H - reach, reach);
      drawBackdrop(ctx, back, bcx + bx, bcy, big);
      ctx.restore();
      // The smeared tile at the size of the stage, its rows streaming across it.
      echoStep(echo, sig, f.playing, f.dt);
      echoPaint(ctx, st, echo, 0.3 + 0.35 * sig.level);
      if (!dark) {
        ctx.fillStyle = "rgba(255, 255, 255, 0.25)";
        ctx.fillRect(0, 0, W, H);
      }
      const key = lineKey(st);
      if (!veil || key !== veilKey) {
        veil = restVeil(st, layer.scratch);
        veilKey = key;
      }
      ctx.drawImage(veil, 0, 0, W, H);

      const bw = layer.canvas.width;
      const bh = layer.canvas.height;
      if (!artCv || !wakeCv || artCv.width !== bw || artCv.height !== bh) {
        artCv = layer.scratch(bw, bh);
        wakeCv = layer.scratch(bw, bh);
      }
      const art = plane(artCv);
      const wake = plane(wakeCv);
      const rows = clamp(Math.round(hm.h * dpr), 120, MAX_ROWS);
      rowDelays(flow.bands, rows, delay, tmp);
      for (const g of [art, wake]) {
        g.setTransform(dpr, 0, 0, dpr, 0, 0);
        g.clearRect(0, 0, W, H);
        g.save();
        g.beginPath();
        g.roundRect(hm.x - roomL, hm.y, hm.w + roomL + roomR, hm.h, hm.rad);
        g.clip();
      }
      drawRows(art, wake, cover, flow, hm, { rows, delay, ripple: flow.ripple, phase: flow.phase });
      // Both layers fade out over the tile's room on each side, so nothing reaches the words.
      for (const g of [art, wake]) {
        g.restore();
        g.save();
        g.globalCompositeOperation = "destination-out";
        if (roomR > 0) {
          const x0 = hm.x + hm.w;
          const gr = g.createLinearGradient(x0 + roomR * 0.25, 0, x0 + roomR, 0);
          gr.addColorStop(0, "rgba(0,0,0,0)");
          gr.addColorStop(1, "rgba(0,0,0,1)");
          g.fillStyle = gr;
          g.fillRect(x0, hm.y - 2, roomR + 4, hm.h + 4);
        }
        if (roomL > 0) {
          const x0 = hm.x;
          const gr = g.createLinearGradient(x0 - roomL * 0.25, 0, x0 - roomL, 0);
          gr.addColorStop(0, "rgba(0,0,0,0)");
          gr.addColorStop(1, "rgba(0,0,0,1)");
          g.fillStyle = gr;
          g.fillRect(x0 - roomL - 4, hm.y - 2, roomL + 4, hm.h + 4);
        }
        g.restore();
      }

      // A thin wet sheen lit from above, on the art only, wherever it has moved.
      art.save();
      art.globalCompositeOperation = "source-atop";
      const sh = art.createLinearGradient(0, hm.y, 0, hm.y + hm.h);
      sh.addColorStop(0, `rgba(255, 255, 255, ${dark ? 0.1 : 0.16})`);
      sh.addColorStop(0.35, "rgba(255, 255, 255, 0)");
      art.fillStyle = sh;
      art.fillRect(hm.x - roomL, hm.y, hm.w + roomL + roomR, hm.h);
      art.restore();

      // The tile's drop shadow, cast by a shape drawn off the stage, so only the soft shadow lands and no hard
      // empty tile shows where the rows have moved off.
      ctx.save();
      ctx.shadowColor = dark ? "rgba(0, 0, 0, 0.6)" : "rgba(20, 20, 45, 0.28)";
      ctx.shadowBlur = 40 * dpr;
      ctx.shadowOffsetX = (W + 200) * dpr;
      ctx.shadowOffsetY = 18 * dpr;
      ctx.fillStyle = "#000";
      ctx.beginPath();
      ctx.roundRect(hm.x + 4 - W - 200, hm.y + 4, hm.w - 8, hm.h - 8, hm.rad);
      ctx.fill();
      ctx.restore();
      ctx.save();
      ctx.setTransform(1, 0, 0, 1, 0, 0);
      ctx.filter = `blur(${(3.5 * dpr).toFixed(1)}px)`;
      ctx.drawImage(wakeCv, 0, 0);
      ctx.filter = `blur(${(0.6 * dpr).toFixed(2)}px)`;
      ctx.drawImage(artCv, 0, 0);
      ctx.filter = "none";
      ctx.restore();
      echoGrab(echo, layer.canvas, dpr, hm);

      layer.present();
    },
    dispose() {
      layer.dispose();
    },
  };
}
