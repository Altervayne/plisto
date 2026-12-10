/*
 * Gear Train: a wall of meshing gears in three trains of depth, drawn with Canvas 2D through the canvas layer. The
 * far steel wheels turn with the bass, the fine copper train with the highs, and the brass main train, rooted on a
 * ring gear round the cover, advances one notch a beat while a click lifts over each tooth and drops into the next
 * gap. A surge slides the outer gears into mesh and spins the wall up; a cut pulls the clutch back out. In the corner
 * place the root is a whole great wheel set where the stage has the most room, and the tile is screwed into the
 * bridge plate with the title.
 *
 * Every beat, band, hit and surge reaction is gated on a nonzero drive, so under Calm the trains turn at their base
 * rates and only the loudness moves the light. The gear sprites are drawn once and turned each frame. A new layout
 * dissolves in over the last frame of the old one: the trains grow anew, so there is nothing to glide.
 */

// -- Local Imports --
import { CANVAS_LAYER_PROGRAM, createCanvasLayer } from "./canvasLayer";
import { stageRects } from "./stageRects";
import { clickShape, drawClick } from "./gearTrain/click";
import { drawBeatLight, drawCap, drawDial, drawPlate, drawRests, drawSparkles } from "./gearTrain/furniture";
import { advanceMotion, createMotion } from "./gearTrain/motion";
import { layoutTrain, trainRoom } from "./gearTrain/placement";
import { rgba, seeded } from "./gearTrain/shapes";
import { createSpriteCache, drawGears, shadowSprite } from "./gearTrain/sprites";

// -- Type Imports --
import type { Candidate, Frame, Kit, ProgramSource } from "./kit";
import type { ClickShape } from "./gearTrain/click";
import type { TrainLayout } from "./gearTrain/placement";
import type { Rgb } from "./gearTrain/shapes";
import type { VisRect } from "../../../../visRuntime/protocol";

/** The programs Gear Train compiles, for warming the shader cache ahead of the stage. */
export const GEAR_TRAIN_PROGRAMS: readonly ProgramSource[] = [CANVAS_LAYER_PROGRAM];

// Frames a new stage geometry must hold before the trains are laid out on it.
const SETTLE = 3;
// Seconds a new layout takes to dissolve in.
const GLIDE = 0.35;
// The pinions a high hit lights are picked from this stream.
const GLINT_SEED = 4417;

/** Geneva stripes across the stage, one gradient along the diagonal. */
function stripesOf(ctx: OffscreenCanvasRenderingContext2D, W: number, H: number) {
  const sg = ctx.createLinearGradient(0, 0, W * 0.8, H * 0.8 + W * 0.35);
  const n = Math.max(6, Math.round(Math.hypot(W, H) / 46));
  for (let i = 0; i < n; i++) {
    sg.addColorStop(i / n, "rgba(255, 255, 255, 0.045)");
    sg.addColorStop((i + 0.55) / n, "rgba(0, 0, 0, 0)");
    sg.addColorStop((i + 0.98) / n, "rgba(0, 0, 0, 0.11)");
  }
  return sg;
}

export function createGearTrain(kit: Kit): Candidate {
  const layer = createCanvasLayer(kit);
  const ctx = layer.ctx;
  const m = createMotion();
  const rand = seeded(GLINT_SEED);
  const cache = createSpriteCache(layer.scratch);
  const shadow = shadowSprite(layer.scratch);

  let L: TrainLayout | null = null;
  let click: ClickShape | null = null;
  let stripes: CanvasGradient | null = null;
  let vignette: CanvasGradient | null = null;
  let vignetteLight = false;
  let key = "";
  let builtKey = "";
  let pending = "";
  let age = 0;
  // The last frame of the old layout, fading out over the new one.
  let ghost: OffscreenCanvas | null = null;
  let ghostA = 0;

  return {
    mode: "image",
    bloom: 0,
    exposure: 1,
    inkGain: 1,
    trail: null,
    // The scene paints its own vignette.
    vignette: 0,
    draw(f: Frame) {
      layer.begin();
      const { dpr } = kit.size;
      const rects = stageRects(kit.geo, kit.size);
      const W = rects.width;
      const H = rects.height;
      if (W < 2 || H < 2) return;
      const light = f.light;
      const lk = light ? 1 : 0;
      const dt = f.dt;
      const floor = kit.geo.floor == null ? null : H - kit.geo.floor / dpr;
      const gm = kit.geo.mask;
      const mask: VisRect | null = gm ? [gm[0] / dpr, H - (gm[1] + gm[3]) / dpr, gm[2] / dpr, gm[3] / dpr] : null;

      // The trains are laid out again when the stage or a working part moved and has held still for a few frames.
      // A faded control stays a working part, so a control fade never re-lays them.
      const want = [kit.size.w, kit.size.h, dpr, rects.place, ...rects.cover, ...(rects.tile ?? []), floor ?? -1, ...(mask ?? [])]
        .concat(rects.hush.flat(), rects.controls.flatMap((c) => c.rect), f.ambient ? 1 : 0)
        .map((v) => (typeof v === "number" ? Math.round(v) : v))
        .join("|");
      if (want !== key) {
        if (want === pending) age++;
        else {
          pending = want;
          age = 0;
        }
        if (!key || age >= SETTLE) key = want;
      }
      if (!L || !click || !stripes || builtKey !== key) {
        if (L !== null && !f.still) {
          ghost ??= layer.scratch(layer.canvas.width, layer.canvas.height);
          if (ghost.width !== layer.canvas.width || ghost.height !== layer.canvas.height) {
            ghost.width = layer.canvas.width;
            ghost.height = layer.canvas.height;
          }
          const gx = ghost.getContext("2d");
          if (gx) {
            gx.globalCompositeOperation = "copy";
            gx.drawImage(layer.canvas, 0, 0);
            ghostA = 1;
          }
        }
        builtKey = key;
        L = layoutTrain(trainRoom(rects, mask, floor, f.ambient));
        click = clickShape(L.hx, L.hy, L.N0, L.mu, L.pawl);
        stripes = stripesOf(ctx, W, H);
        vignette = null;
      }
      if (!vignette || vignetteLight !== light) {
        vignette = ctx.createRadialGradient(W / 2, H / 2, Math.min(W, H) * 0.35, W / 2, H / 2, Math.hypot(W, H) * 0.6);
        vignette.addColorStop(0, "rgba(0, 0, 0, 0)");
        vignette.addColorStop(1, `rgba(0, 0, 0, ${0.5 - 0.4 * lk})`);
        vignetteLight = light;
      }
      const lay = L;
      advanceMotion(m, lay, f, dt, rand);
      const rim = m.rim;

      // Plate.
      const ground: Rgb = [f.ground[0] * 255, f.ground[1] * 255, f.ground[2] * 255];
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      ctx.globalAlpha = 1;
      ctx.globalCompositeOperation = "source-over";
      ctx.fillStyle = rgba(ground);
      ctx.fillRect(0, 0, W, H);
      ctx.fillStyle = stripes;
      ctx.fillRect(0, 0, W, H);
      // The warm glow round the hub, filled only over the box its gradient reaches.
      const p = f.palette;
      const warm: Rgb = [(p[0] * 255 + 240) / 2, (p[1] * 255 + 180) / 2, (p[2] * 255 + 100) / 2];
      const gR = lay.R0 * 2.6;
      const glow = ctx.createRadialGradient(lay.hx, lay.hy, lay.R0 * 0.6, lay.hx, lay.hy, gR);
      glow.addColorStop(0, rgba(warm, (0.1 + 0.26 * rim) * (1 - 0.45 * lk)));
      glow.addColorStop(1, rgba(warm, 0));
      ctx.fillStyle = glow;
      ctx.fillRect(lay.hx - gR, lay.hy - gR, 2 * gR, 2 * gR);

      const shA = 0.75 - 0.4 * lk;
      const sheen = 0.2 + 0.75 * rim;
      // Deep layers: out of focus and in the shadow of the plate above them.
      const haze = (k: number) => {
        ctx.fillStyle = light ? `rgba(52, 54, 62, ${k * 0.75})` : rgba(ground, k);
        ctx.fillRect(0, 0, W, H);
      };
      drawGears(ctx, cache, shadow, lay.far, { mu: lay.farMu, res: dpr * 0.5, shadowA: 0, sheenA: sheen * 0.3, bore: 0, blur: 3.2 }, W, H, dpr);
      haze(0.62 - 0.08 * rim);
      drawGears(ctx, cache, shadow, lay.mid, { mu: lay.midMu, res: dpr, shadowA: shA * 0.8, sheenA: sheen * 0.45, bore: 0, blur: 1.1 }, W, H, dpr);
      haze(0.3);

      if (!lay.corner) drawDial(ctx, lay, light, rim);
      drawGears(ctx, cache, shadow, lay.front, { mu: lay.mu, res: dpr, shadowA: shA, sheenA: sheen, bore: lay.bore, blur: 0 }, W, H, dpr);
      drawClick(ctx, click, lay.front[0].th, shA);
      if (lay.corner) drawCap(ctx, lay, shadow, lay.front[0].th, shA, rim);

      // Small lights: the beat on the bezel or the ruby, jewel glints, clutch sparks.
      ctx.globalCompositeOperation = "lighter";
      const beat = m.bEnv * (0.45 + 0.55 * m.bw);
      if (beat > 0.01) drawBeatLight(ctx, lay, beat);
      drawSparkles(ctx, lay, dt);
      ctx.globalCompositeOperation = "source-over";

      ctx.fillStyle = vignette;
      ctx.fillRect(0, 0, W, H);
      drawRests(ctx, lay, ground);
      drawPlate(ctx, lay, shadow, stripes, ground, light, rim);

      if (ghost && ghostA > 0) {
        const e = ghostA * ghostA * (3 - 2 * ghostA);
        ctx.setTransform(1, 0, 0, 1, 0, 0);
        ctx.globalAlpha = e;
        ctx.drawImage(ghost, 0, 0);
        ctx.globalAlpha = 1;
        ghostA = Math.max(0, ghostA - dt / GLIDE);
        if (ghostA === 0) ghost = null;
      }

      layer.present();
    },
    dispose() {
      ghost = null;
      L = null;
      cache.clear();
      layer.dispose();
    },
  };
}
