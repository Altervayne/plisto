/*
 * Desk: a mixing console seen from straight above under one desk lamp, drawn with Canvas 2D through the canvas layer.
 * Each channel strip is one band: its motorised fader rides the band like automation and its LED ladder shows the
 * band's peaks. The strips sit in banks either side of the cover over an enamel centre section, so no channel hides
 * behind it; the master strip at the right end kicks its ladders on the beat.
 *
 * Large-area light is the desk lamp's alone, on eased loudness; hits light only the small signal lamp. The fixed
 * hardware is laid once per layout and palette on two cached canvases, under and over the moving parts.
 */

// -- Local Imports --
import { CANVAS_LAYER_PROGRAM, createCanvasLayer } from "./canvasLayer";
import { layDesk } from "./desk/layout";
import { createDeskMotion, stepDesk } from "./desk/motion";
import { drawOver, drawUnder } from "./desk/panel";
import { drawFader, drawLadder, drawLampLight, drawSignalLamp } from "./desk/strip";
import { analogBands, analogFinish, deviceBody } from "./shared/analog";
import { begin, lineKey, mix } from "./shared/lines";
import { mockStage } from "./shared/mockStage";
import { ringInks } from "./shared/rings";

// -- Type Imports --
import type { Candidate, Frame, Kit, ProgramSource } from "./kit";
import type { DeskLayout } from "./desk/layout";
import type { DeskMotion } from "./desk/motion";
import type { LineCtx } from "./shared/lines";
import type { MockRgb, MockStage } from "./shared/mockStage";

/** The programs Desk compiles, for warming the shader cache ahead of the stage. */
export const DESK_PROGRAMS: readonly ProgramSource[] = [CANVAS_LAYER_PROGRAM];

interface DeskPlates {
  under: OffscreenCanvas;
  over: OffscreenCanvas;
  rest: OffscreenCanvas;
}

export function createDesk(kit: Kit): Candidate {
  const layer = createCanvasLayer(kit);
  const ctx = layer.ctx;

  let L: DeskLayout | null = null;
  let plates: DeskPlates | null = null;
  let motion: DeskMotion | null = null;
  let bis: number[] = [];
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

      // The hardware carries the cover inks, so the palette joins the layout key.
      const want = `${lineKey(st)}|${st.palette.map((c) => c.map(Math.round).join(",")).join(";")}`;
      if (!L || !plates || want !== key) {
        key = want;
        L = layDesk(st);
        const lay = L;
        plates = {
          under: sheet(st, plates?.under, (c) => {
            begin(c, st);
            drawUnder(c, layer.scratch, st, lay, ink);
          }),
          over: sheet(st, plates?.over, (c) => drawOver(c, layer.scratch, st, lay)),
          rest: sheet(st, plates?.rest, (c) => analogFinish(c, st, 0.74)),
        };
        bis = L.cols.map((s) => s.bi);
      }
      // The faders keep their seats across a layout that keeps the strip count.
      if (!motion || motion.fad.length !== bis.length + 1) motion = createDeskMotion(bis.length);
      const m = motion;
      stepDesk(m, f, analogBands(f.sig), bis);

      const { F, rows, cols, master } = L;
      const print = deviceBody(st).print;
      begin(ctx, st);
      ctx.drawImage(plates.under, 0, 0, st.w, st.h);
      cols.forEach((s, i) => {
        const mx = s.x + s.w / 2;
        // A strip's parts stop at the next strip, whose plate lies over them.
        const next = cols[i + 1];
        ctx.save();
        if (next) {
          ctx.beginPath();
          ctx.rect(0, 0, next.x, st.h);
          ctx.clip();
        }
        drawLadder(ctx, st, rows, mx - 2.5, m.lev[i], m.pk[i]);
        if (i === 0) drawSignalLamp(ctx, rows, mx, m.kick);
        drawFader(ctx, st, rows, print, mx, m.fad[i], m.avg[i], ink[s.bank % 3], s.w);
        ctx.restore();
      });
      ctx.drawImage(plates.over, 0, 0, st.w, st.h);
      const n = cols.length;
      const mx = master.x + master.w / 2;
      drawLadder(ctx, st, rows, mx - 7, m.lev[n], m.pk[n]);
      drawLadder(ctx, st, rows, mx + 2, Math.min(1, m.lev[n] * 0.96), m.pk[n]);
      const cap: MockRgb = mix(ink[0], [232, 232, 236], 0.55);
      drawFader(ctx, st, rows, print, mx, m.fad[n], m.avg[n], cap, master.w);
      drawLampLight(ctx, st, F, L.lamp, m.lamp);
      ctx.drawImage(plates.rest, 0, 0, st.w, st.h);

      layer.present();
    },
    dispose() {
      L = null;
      plates = null;
      motion = null;
      layer.dispose();
    },
  };
}
