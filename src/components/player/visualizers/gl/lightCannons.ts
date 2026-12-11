/*
 * Light Cannons: a hall in section, drawn with Canvas 2D through the canvas layer. A roof slab as thick as a room is
 * tall is bored through by slanted shafts whose throats are painted in the cover's colours. Each shaft throws one beam
 * down through the dust, and the bands play the beams, low to high. The roof is the weight: a beat drops it a hand's
 * width and shakes dust loose, which shows only where it crosses a beam. A surge sets every beam at full and a cut
 * thins them to a thread; the highs set the motes glittering and the loudness sets how much light reaches the wall.
 * A beam stops short of the words, the controls, the cover tile and the queue.
 *
 * Every input goes through the shared follower, so under Calm the frames follow the loudness alone. The hall is laid
 * out once per layout and theme; a new layout dissolves in over the last frame of the old one.
 */

// -- Local Imports --
import { CANVAS_LAYER_PROGRAM, createCanvasLayer } from "./canvasLayer";
import { drawBeams, drawDust, stepShafts } from "./lightCannons/beams";
import { buildHall } from "./lightCannons/hall";
import { createFollower, dust, mend, recess, rgb, rng, stageKey, stepFollower } from "./shared/concrete";
import { createDissolve } from "./shared/dissolve";
import { mockStage } from "./shared/mockStage";

// -- Type Imports --
import type { Candidate, Frame, Kit, ProgramSource } from "./kit";
import type { Hall } from "./lightCannons/hall";

/** The programs Light Cannons compiles, for warming the shader cache ahead of the stage. */
export const LIGHT_CANNONS_PROGRAMS: readonly ProgramSource[] = [CANVAS_LAYER_PROGRAM];

// Frames a new stage geometry must hold before the hall is laid out on it.
const SETTLE = 3;

export function createLightCannons(kit: Kit): Candidate {
  const layer = createCanvasLayer(kit);
  const ctx = layer.ctx;
  const fade = createDissolve(layer);
  const S = createFollower();
  const D = dust(layer.scratch, 900);
  const rr = rng(8);

  let hall: Hall | null = null;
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
      const { w: W, h: H, dpr } = st;
      if (W < 2 || H < 2) return;

      // The hall is laid out again when the stage, the theme or a working part moved and has held still for a few
      // frames. A faded control stays a working part, so a control fade never re-lays it.
      const want = `${stageKey(st)};${dpr}`;
      if (want !== key) {
        if (want === pending) age++;
        else {
          pending = want;
          age = 0;
        }
        if (!key || age >= SETTLE) key = want;
      }
      if (!hall || builtKey !== key) {
        if (hall !== null && !f.still) fade.capture();
        builtKey = key;
        hall = buildHall(st, layer.scratch);
      }
      const { G, light, y0, slab, yS } = hall;

      const snap = f.still || !S.seeded;
      stepFollower(S, f, 3);
      const dt = f.dt;
      const drop = 9 * Math.min(1, S.hit);
      if (S.fired) {
        for (let i = 0, n = 150 * Math.min(1.2, S.fired); i < n; i++) D.add(rr() * W, yS + rr() * 6, (rr() - 0.5) * 16, 20 + rr() * 90, 1.4 + rr() * 1.6, 0.7 + rr() * 1.6, 0.9);
      }
      D.step(dt, 110);
      D.shun(G.text, 12);
      stepShafts(hall.shafts, S.lev, S.surge, S.cut, dt, snap);

      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      ctx.globalAlpha = 1;
      ctx.globalCompositeOperation = "source-over";
      ctx.fillStyle = rgb(st.ground);
      ctx.fillRect(0, 0, W, H);
      ctx.save();
      ctx.translate(S.sx, S.sy * 0.5);
      ctx.drawImage(hall.back, 0, 0, W, H + 16);
      drawBeams(ctx, hall, drop, S.loud);
      drawDust(ctx, hall, D, W, f.t, S.high);
      ctx.drawImage(hall.veil, 0, 0, W, H);
      // The roof, dropped by the beat.
      ctx.drawImage(hall.roof, 0, y0 + drop, W, slab + 16);
      ctx.restore();
      mend(ctx, W, S.sx, S.sy * 0.5);
      recess(ctx, G.art, st.geo.tileRadius || 16, light, G.center ? 7 : 4);

      fade.draw(dt);
      layer.present();
    },
    dispose() {
      hall = null;
      fade.dispose();
      layer.dispose();
    },
  };
}
