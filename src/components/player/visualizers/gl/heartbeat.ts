/*
 * Heartbeat: one sharp line across the stage, through the cover, drawn with Canvas 2D through the canvas layer. The
 * cover is the heart: every beat leaves both of its edges as a spike and runs outward to the ends of the line, and
 * between beats the line carries the spectrum as fine teeth, bass beside the cover and highs at the far ends. The line
 * keeps its height off the words: it rests where the room is clearest and never climbs past the room above or below
 * it, so in ambient it passes under the title beside the cover.
 *
 * Brightness follows the level alone; spikes and teeth only move the line. The line is laid out once per layout and
 * theme; a new layout dissolves in over the last frame of the old one.
 */

// -- Local Imports --
import { CANVAS_LAYER_PROGRAM, createCanvasLayer } from "./canvasLayer";
import { drawBeam } from "./heartbeat/beam";
import { layTrace, lineHeights, seedPulses, stepPulses } from "./heartbeat/trace";
import { createDissolve } from "./shared/dissolve";
import { begin, inks, lineKey, room, veil } from "./shared/lines";
import { mockStage } from "./shared/mockStage";

// -- Type Imports --
import type { Candidate, Frame, Kit, ProgramSource } from "./kit";
import type { Pulse, Trace } from "./heartbeat/trace";
import type { Room } from "./shared/lines";

/** The programs Heartbeat compiles, for warming the shader cache ahead of the stage. */
export const HEARTBEAT_PROGRAMS: readonly ProgramSource[] = [CANVAS_LAYER_PROGRAM];

// Frames a new stage geometry must hold before the line is laid out on it.
const SETTLE = 3;

export function createHeartbeat(kit: Kit): Candidate {
  const layer = createCanvasLayer(kit);
  const ctx = layer.ctx;
  const fade = createDissolve(layer);

  let L: Room | null = null;
  let T: Trace | null = null;
  let shade: OffscreenCanvas | null = null;
  let hts = new Float32Array(0);
  let key = "";
  let builtKey = "";
  let pending = "";
  let age = 0;
  const pulses: Pulse[] = seedPulses();
  let idle = 0;
  let flow = 0;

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

      // The line is laid out again when the stage, the theme or a working part moved and has held still for a few
      // frames. A faded control stays a working part, so a control fade never re-lays it.
      const want = lineKey(st);
      if (want !== key) {
        if (want === pending) age++;
        else {
          pending = want;
          age = 0;
        }
        if (!key || age >= SETTLE) key = want;
      }
      if (!L || !T || !shade || builtKey !== key) {
        if (L !== null && !f.still) fade.capture();
        builtKey = key;
        L = room(st);
        T = layTrace(L);
        shade = veil(st, L, layer.scratch);
        hts = new Float32Array(T.up.length);
      }

      const s = f.sig;
      const live = f.playing && s.drive > 0;
      idle = stepPulses(pulses, s, live, idle, f.dt);
      flow += f.dt * (0.25 + s.level) * (f.playing ? 1 : 0.3);
      lineHeights(T, s, pulses, flow, hts);

      begin(ctx, st);
      drawBeam(ctx, T, L, hts, inks(st.palette, light), s.level, light);
      ctx.drawImage(shade, 0, 0, st.w, st.h);

      fade.draw(f.dt);
      layer.present();
    },
    dispose() {
      L = null;
      T = null;
      shade = null;
      fade.dispose();
      layer.dispose();
    },
  };
}
