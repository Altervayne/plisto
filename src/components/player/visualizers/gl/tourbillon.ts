/*
 * Tourbillon: a watch movement seen through a sapphire caseback, drawn with Canvas 2D through the canvas layer. The
 * cage is deadbeat: each beat jumps it one division of the minute track while the balance locks one swing to the
 * beat; between beats and under Calm it crawls at a rate the level sets. A high hit throws a spark off a jewel or
 * screw, the studio light band follows the loudness, and a surge runs a second cage that counter-rotates for a few
 * seconds. The caseback mirrors the cover faintly where the band crosses it.
 *
 * Every beat, hit and surge reaction is gated on a nonzero drive, so under Calm only time, the level and the
 * loudness move it. The plate and the bridges are drawn once per layout and theme; the wheels, the cage and the
 * light are drawn each frame. A new layout dissolves in over the last frame of the old one: the cage and the train
 * move to new spots, so there is nothing to glide.
 */

// -- Local Imports --
import { CANVAS_LAYER_PROGRAM, createCanvasLayer } from "./canvasLayer";
import { stageRects } from "./stageRects";
import { buildCage, drawCage, drawTrain } from "./tourbillon/cage";
import { layoutTourbillon, tourbillonRoom } from "./tourbillon/layout";
import { buildReflection, drawLights, drawReflection, drawRests } from "./tourbillon/light";
import { createTourbillonMotion, stepTourbillon } from "./tourbillon/motion";
import { buildPlate } from "./tourbillon/plate";
import { seeded } from "./tourbillon/shapes";

// -- Type Imports --
import type { Candidate, Frame, Kit, ProgramSource } from "./kit";
import type { CageParts } from "./tourbillon/cage";
import type { TourbillonLayout } from "./tourbillon/layout";
import type { Sparks } from "./tourbillon/light";
import type { GlintPoint, PlateLayers } from "./tourbillon/plate";
import type { VisRect } from "../../../../visRuntime/protocol";

/** The programs Tourbillon compiles, for warming the shader cache ahead of the stage. */
export const TOURBILLON_PROGRAMS: readonly ProgramSource[] = [CANVAS_LAYER_PROGRAM];

// Seconds a new stage geometry must hold before the movement is laid out on it.
const SETTLE_SECS = 0.25;
// Seconds a new layout takes to dissolve in.
const DISSOLVE = 0.35;
// The jewels and screws a high hit lights are picked from this stream.
const SPARK_SEED = 6131;

export function createTourbillon(kit: Kit): Candidate {
  const layer = createCanvasLayer(kit);
  const ctx = layer.ctx;
  const S = createTourbillonMotion();
  const rand = seeded(SPARK_SEED);
  const sparks: Sparks = { list: [], cd: 0 };
  // The five glint points that ride on the cage, placed each frame.
  const dyn: GlintPoint[] = [0, 1, 2, 3, 4].map(() => ({ x: 0, y: 0, jewel: false }));

  let L: TourbillonLayout | null = null;
  let parts: CageParts | null = null;
  let plate: PlateLayers | null = null;
  let plateLight = false;
  let reflection: OffscreenCanvas | null = null;
  let reflectionOf: ImageBitmap | null = null;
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
      const dt = f.dt;
      const gm = kit.geo.mask;
      const mask: VisRect | null = gm ? [gm[0] / dpr, H - (gm[1] + gm[3]) / dpr, gm[2] / dpr, gm[3] / dpr] : null;

      // The movement is laid out again when the stage or a working part moved and has held still for a moment.
      // A faded control stays a working part, so a control fade never re-lays it.
      const want = [kit.size.w, kit.size.h, dpr, rects.place, ...rects.cover, ...(rects.tile ?? []), ...(mask ?? [])]
        .concat(rects.hush.flat(), rects.controls.flatMap((c) => c.rect), f.ambient ? 1 : 0)
        .map((v) => (typeof v === "number" ? Math.round(v) : v))
        .join("|");
      if (want !== key) {
        if (want === pending) age += dt;
        else {
          pending = want;
          age = 0;
        }
        if (!key || age >= SETTLE_SECS) key = want;
      }
      if (!L || !parts || builtKey !== key) {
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
        L = layoutTourbillon(tourbillonRoom(rects, mask, f.ambient));
        parts = buildCage(ctx, L);
        plate = null;
        sparks.list.length = 0;
        vignette = null;
      }
      if (!plate || plateLight !== light) {
        plate = buildPlate(layer.scratch, L, light, W, H, dpr);
        plateLight = light;
      }
      if (!vignette || vignetteLight !== light) {
        vignette = ctx.createRadialGradient(W / 2, H / 2, Math.min(W, H) * 0.35, W / 2, H / 2, Math.hypot(W, H) * 0.62);
        vignette.addColorStop(0, "rgba(0,0,0,0)");
        vignette.addColorStop(1, light ? "rgba(40,44,52,0.28)" : "rgba(0,0,0,0.62)");
        vignetteLight = light;
      }
      if (f.cover !== reflectionOf) {
        reflectionOf = f.cover;
        reflection = f.cover ? buildReflection(layer.scratch, f.cover) : null;
      }
      const lay = L;
      const m = stepTourbillon(S, f, dt);

      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      ctx.globalAlpha = 1;
      ctx.globalCompositeOperation = "source-over";
      ctx.drawImage(plate.under, 0, 0, W, H);
      drawTrain(ctx, lay, parts, S, m.la);
      ctx.drawImage(plate.over, 0, 0, W, H);
      drawCage(ctx, lay, parts, S, m, light, dyn);
      if (reflection) drawReflection(ctx, lay, reflection, S.sweep, light);

      const p = f.palette;
      const tint = [0.72 * 255 + 0.28 * 255 * p[0], 0.72 * 244 + 0.28 * 255 * p[1], 0.72 * 225 + 0.28 * 255 * p[2]].map(Math.round).join(",");
      drawLights(ctx, lay, plate.pts, dyn, sparks, f.sig, m, S.sweep, tint, rand, dt, W, H);

      ctx.fillStyle = vignette;
      ctx.fillRect(0, 0, W, H);
      drawRests(ctx, lay, f.ground.map((v) => Math.round(v * 255)).join(","));

      if (ghost && ghostA > 0) {
        const e = ghostA * ghostA * (3 - 2 * ghostA);
        ctx.setTransform(1, 0, 0, 1, 0, 0);
        ctx.globalAlpha = e;
        ctx.drawImage(ghost, 0, 0);
        ctx.globalAlpha = 1;
        ghostA = Math.max(0, ghostA - dt / DISSOLVE);
        if (ghostA === 0) ghost = null;
      }

      layer.present();
    },
    dispose() {
      ghost = null;
      L = null;
      parts = null;
      plate = null;
      reflection = null;
      reflectionOf = null;
      sparks.list.length = 0;
      layer.dispose();
    },
  };
}
