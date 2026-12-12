/*
 * Cymatics: the stage is a plate driven at its centre, where the cover is mounted, and the sand on it is the cover
 * ground to coloured dust, drawn grain by grain with Canvas 2D through the canvas layer. The sand gathers on the still
 * lines of the figure for the band that leads the song; when another band takes the lead the plate changes figure and
 * the sand walks to the new lines. A beat knocks every grain off its line at once. Sand that lands on the cover or the
 * words is swept back onto the plate, so those stay bare.
 *
 * Brightness follows the eased level; the beat only moves sand. The sand steps at a fixed rate whatever the frame
 * rate, so the same frames give the same sand. A new layout or cover lays a new plate, dissolved in over the old one.
 */

// -- Local Imports --
import { CANVAS_LAYER_PROGRAM, createCanvasLayer } from "./canvasLayer";
import { createFigure, stepFigure } from "./cymatics/figure";
import { DUST, layPlate, stepPlate } from "./cymatics/plate";
import { drawSand, fitSand } from "./cymatics/sand";
import { createDissolve } from "./shared/dissolve";
import { lineKey, rgba, room } from "./shared/lines";
import { mockStage } from "./shared/mockStage";

// -- Type Imports --
import type { Candidate, Frame, Kit, ProgramSource } from "./kit";
import type { Plate } from "./cymatics/plate";
import type { SandBuffer } from "./cymatics/sand";
import type { Room } from "./shared/lines";

/** The programs Cymatics compiles, for warming the shader cache ahead of the stage. */
export const CYMATICS_PROGRAMS: readonly ProgramSource[] = [CANVAS_LAYER_PROGRAM];

// Frames a new stage geometry must hold before a plate is laid on it.
const SETTLE = 3;

// The sand's step, and the most steps one frame may take after a stall.
const SAND_STEP = 1 / 60;
const MAX_STEPS = 4;

/** The cover as DUST x DUST RGBA bytes with the GL flip undone, top row first, or null with no cover. */
function readDust(scratch: (w: number, h: number) => OffscreenCanvas, cover: ImageBitmap | null): Uint8ClampedArray | null {
  if (!cover) return null;
  const c = scratch(DUST, DUST).getContext("2d", { willReadFrequently: true });
  if (!c) return null;
  c.translate(0, DUST);
  c.scale(1, -1);
  c.drawImage(cover, 0, 0, DUST, DUST);
  return c.getImageData(0, 0, DUST, DUST).data;
}

export function createCymatics(kit: Kit): Candidate {
  const layer = createCanvasLayer(kit);
  const ctx = layer.ctx;
  const fade = createDissolve(layer);
  const fg = createFigure();

  let L: Room | null = null;
  let P: Plate | null = null;
  let sb: SandBuffer | null = null;
  let cover: ImageBitmap | null = null;
  let key = "";
  let builtKey = "";
  let pending = "";
  let age = 0;
  // Sand steps owed, and a knock waiting for the next step.
  let owed = 0;
  let kick = 0;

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

      // A plate is laid again when the stage, the theme or a working part moved and has held still for a few frames,
      // or when the cover changes. A faded control stays a working part, so a control fade never re-lays it.
      const want = lineKey(st);
      if (want !== key) {
        if (want === pending) age++;
        else {
          pending = want;
          age = 0;
        }
        if (!key || age >= SETTLE) key = want;
      }
      if (!L || !P || !sb || builtKey !== key || cover !== f.cover) {
        if (P !== null && !f.still) fade.capture();
        builtKey = key;
        cover = f.cover;
        L = room(st);
        P = layPlate(L, readDust(layer.scratch, f.cover), st.palette, fg);
        sb = fitSand(P, st.dpr, light, layer.canvas.width, layer.canvas.height, layer.scratch);
        owed = 0;
        kick = 0;
      }

      const s = f.sig;
      const drive = stepFigure(fg, s, f.dt, f.playing);
      kick = Math.max(kick, drive.knock);
      owed = Math.min(MAX_STEPS, owed + f.dt / SAND_STEP);
      // A hair under one, so a frame of exactly one step's length never rounds down to none.
      while (owed > 0.999) {
        owed--;
        stepPlate(P, fg, SAND_STEP, fg.shake, kick, drive.pull);
        kick = 0;
      }

      ctx.setTransform(1, 0, 0, 1, 0, 0);
      ctx.globalAlpha = 1;
      ctx.globalCompositeOperation = "source-over";
      ctx.filter = "none";
      ctx.fillStyle = rgba(st.ground);
      ctx.fillRect(0, 0, layer.canvas.width, layer.canvas.height);
      drawSand(ctx, sb, P, L, st.dpr, light, s.level, fg.loose);

      fade.draw(f.dt);
      layer.present();
    },
    dispose() {
      L = null;
      P = null;
      sb = null;
      cover = null;
      fade.dispose();
      layer.dispose();
    },
  };
}
