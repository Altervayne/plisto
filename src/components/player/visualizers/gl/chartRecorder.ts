/*
 * Chart: a pen chart recorder, drawn with Canvas 2D through the canvas layer. A band of gridded chart paper comes
 * out of the recorder, runs under four galvanometer pens and across the stage onto a take-up roller. The pens write
 * the bass, mids, highs and loudness in ink cartridges of the cover's colours, each an under-damped motor that
 * overshoots and rings, and an event pen in the top margin ticks each beat. In the Player the paper takes the whole
 * panel, behind the cover and the queue.
 *
 * Large-area light is the night lamp's alone, on eased loudness; the beat lights only the event pen's tip. The case
 * and the closing rest are laid once per layout and palette on cached canvases.
 */

// -- Local Imports --
import { CANVAS_LAYER_PROGRAM, createCanvasLayer } from "./canvasLayer";
import { layChart } from "./chartRecorder/layout";
import { drawNight, drawPaper, drawRoller, drawTraces, penInks } from "./chartRecorder/paper";
import { createChartPens, stepPens } from "./chartRecorder/pens";
import { drawCase, drawPens } from "./chartRecorder/recorder";
import { analogBands, analogFinish } from "./shared/analog";
import { begin, lineKey } from "./shared/lines";
import { mockStage } from "./shared/mockStage";
import { ringInks } from "./shared/rings";

// -- Type Imports --
import type { Candidate, Frame, Kit, ProgramSource } from "./kit";
import type { ChartLayout } from "./chartRecorder/layout";
import type { LineCtx } from "./shared/lines";
import type { MockStage } from "./shared/mockStage";

/** The programs Chart compiles, for warming the shader cache ahead of the stage. */
export const CHART_RECORDER_PROGRAMS: readonly ProgramSource[] = [CANVAS_LAYER_PROGRAM];

interface ChartPlates {
  body: OffscreenCanvas;
  rest: OffscreenCanvas;
}

export function createChartRecorder(kit: Kit): Candidate {
  const layer = createCanvasLayer(kit);
  const ctx = layer.ctx;
  const pens = createChartPens();

  let L: ChartLayout | null = null;
  let plates: ChartPlates | null = null;
  let key = "";

  /** A stage-sized canvas in CSS pixels, reusing `held` when the size matches. */
  const sheet = (st: MockStage, held: OffscreenCanvas | undefined, draw: (c: LineCtx) => void) => {
    const w = Math.max(2, Math.round(st.w * st.dpr));
    const h = Math.max(2, Math.round(st.h * st.dpr));
    const cv = held && held.width === w && held.height === h ? held : layer.scratch(w, h);
    const c = cv.getContext("2d");
    if (!c) throw new Error("2d context unavailable");
    c.setTransform(1, 0, 0, 1, 0, 0);
    c.clearRect(0, 0, w, h);
    c.setTransform(st.dpr, 0, 0, st.dpr, 0, 0);
    draw(c);
    return cv;
  };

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
      const ink = ringInks(st.palette, st.light);
      const cols = penInks(st, ink);

      // The cartridges carry the cover inks, so the palette joins the layout key.
      const want = `${lineKey(st)}|${st.palette.map((c) => c.map(Math.round).join(",")).join(";")}`;
      if (!L || !plates || want !== key) {
        key = want;
        L = layChart(st);
        const lay = L;
        // Wide, the paper is not feathered to the hero column: only the seek bar's edge and the rests under the words.
        const rested: MockStage = { ...st, geo: { ...lay.geo, mask: lay.wide ? null : lay.geo.mask } };
        plates = {
          body: sheet(st, plates?.body, (c) => drawCase(c, st, lay, cols)),
          rest: sheet(st, plates?.rest, (c) => analogFinish(c, rested, 0.76)),
        };
      }

      stepPens(pens, f, analogBands(f.sig), L.stops);
      begin(ctx, st);
      drawPaper(ctx, st, L, pens.off, ink);
      drawTraces(ctx, st, L, pens, cols);
      drawRoller(ctx, st, L);
      drawNight(ctx, st, L, pens.lamp);
      ctx.drawImage(plates.body, 0, 0, st.w, st.h);
      drawPens(ctx, st, L, pens, cols);
      ctx.drawImage(plates.rest, 0, 0, st.w, st.h);

      layer.present();
    },
    dispose() {
      L = null;
      plates = null;
      layer.dispose();
    },
  };
}
