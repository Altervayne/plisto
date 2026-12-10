/*
 * Music Box: a disc music box seen from straight above, drawn with Canvas 2D through the canvas layer. A punched
 * steel disc turns on a wooden bed with the cover as its centre label; a steel bridge lies across it along one
 * radius, and under it a row of star wheels meets the projections and plucks the comb. The music writes the disc:
 * each bass, mid or high hit punches a projection on an outer, middle or inner track at the bridge, a beat punches a
 * long staple across the outer ones, and each rides one full turn before it is pressed flat, so the disc always
 * shows the last turn of the song. A sparse factory pattern stays on the disc and plays softly when calm or paused.
 * In the corner place the whole disc lies on the bed, its label shrunk to a lithographed boss on the spindle. In
 * ambient a fly governor stands on the open bed and spins with the level and a surge.
 *
 * Every hit, beat and surge reaction is gated on a nonzero drive, so under Calm only time, the level and the
 * loudness move it. The bed and the disc art are drawn once per layout, palette and theme; the disc is turned each
 * frame. A new layout dissolves in over the last frame of the old one: the disc and the bridge move to new spots,
 * so there is nothing to glide.
 */

// -- Local Imports --
import { CANVAS_LAYER_PROGRAM, createCanvasLayer } from "./canvasLayer";
import { stageRects } from "./stageRects";
import { buildComb, drawComb, drawCombLights, drawNotes, drawSheenAndCollar } from "./musicBox/comb";
import { makeDisc, makeWood } from "./musicBox/disc";
import { drawGovernor } from "./musicBox/governor";
import { layoutMusicBox, musicRoom } from "./musicBox/layout";
import { createMusicMotion, relayMotion, stepMusicBox } from "./musicBox/motion";
import { mix, rgb } from "./musicBox/shapes";

// -- Type Imports --
import type { Candidate, Frame, Kit, ProgramSource } from "./kit";
import type { CombParts } from "./musicBox/comb";
import type { DiscSprite } from "./musicBox/disc";
import type { MusicLayout } from "./musicBox/layout";
import type { Ctx2D, Rgb } from "./musicBox/shapes";
import type { VisRect } from "../../../../visRuntime/protocol";

/** The programs Music Box compiles, for warming the shader cache ahead of the stage. */
export const MUSIC_BOX_PROGRAMS: readonly ProgramSource[] = [CANVAS_LAYER_PROGRAM];

// Frames a new stage geometry must hold before the box is laid out on it.
const SETTLE = 3;
// Seconds a new layout takes to dissolve in.
const DISSOLVE = 0.35;

/** Calm ground-coloured rests under the title, the working parts and any text block lying over the disc. */
function drawRests(ctx: Ctx2D, L: MusicLayout, gr: Rgb) {
  const rests: [VisRect, number][] = [];
  if (L.title) rests.push([L.title, 0.7]);
  for (const r of L.rests) rests.push([r, 0.55]);
  for (const r of L.far) rests.push([r, 0.5]);
  for (const [q, k] of rests) {
    if (q[2] < 2) continue;
    ctx.save();
    ctx.translate(q[0] + q[2] / 2, q[1] + q[3] / 2);
    ctx.scale(q[2] * 0.62 + 30, q[3] * 0.75 + 26);
    const g = ctx.createRadialGradient(0, 0, 0, 0, 0, 1);
    g.addColorStop(0, rgb(gr, k));
    g.addColorStop(0.6, rgb(gr, k * 0.6));
    g.addColorStop(1, rgb(gr, 0));
    ctx.fillStyle = g;
    ctx.fillRect(-1, -1, 2, 2);
    ctx.restore();
  }
}

export function createMusicBox(kit: Kit): Candidate {
  const layer = createCanvasLayer(kit);
  const ctx = layer.ctx;
  const S = createMusicMotion();

  let L: MusicLayout | null = null;
  let comb: CombParts | null = null;
  let wood: OffscreenCanvas | null = null;
  let woodKey = "";
  let disc: DiscSprite | null = null;
  let discKey = "";
  let vignette: CanvasGradient | null = null;
  let vignetteKey = "";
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
      const lt = light ? 1 : 0;
      const dt = f.dt;
      const floor = kit.geo.floor == null ? null : H - kit.geo.floor / dpr;
      const gm = kit.geo.mask;
      const mask: VisRect | null = gm ? [gm[0] / dpr, H - (gm[1] + gm[3]) / dpr, gm[2] / dpr, gm[3] / dpr] : null;

      // The box is laid out again when the stage or a working part moved and has held still for a few frames.
      // A faded control stays a working part, so a control fade never re-lays it.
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
      if (!L || !comb || builtKey !== key) {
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
        L = layoutMusicBox(musicRoom(rects, mask, floor, f.ambient));
        comb = buildComb(L);
        relayMotion(S, L);
        disc = null;
      }
      const lay = L;
      const wk = `${W}|${H}|${lt}`;
      if (!wood || woodKey !== wk) {
        wood = makeWood(layer.scratch, W, H, light);
        woodKey = wk;
      }
      const p = f.palette;
      const pal: Rgb[] = [0, 1, 2].map((i): Rgb => [p[i * 3] * 255, p[i * 3 + 1] * 255, p[i * 3 + 2] * 255]);
      const dk = `${lt}|${pal.map((c) => c.map(Math.round).join()).join()}`;
      if (!disc || discKey !== dk) {
        disc = makeDisc(layer.scratch, lay, light, pal, dpr);
        discKey = dk;
      }
      if (!vignette || vignetteKey !== wk) {
        vignette = ctx.createRadialGradient(W / 2, H / 2, Math.min(W, H) * 0.4, W / 2, H / 2, Math.hypot(W, H) * 0.62);
        vignette.addColorStop(0, "rgba(0, 0, 0, 0)");
        vignette.addColorStop(1, `rgba(0, 0, 0, ${mix(0.55, 0.18, lt)})`);
        vignetteKey = wk;
      }
      stepMusicBox(S, lay, f, dt);

      const { cx, cy, R } = lay;
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      ctx.globalAlpha = 1;
      ctx.globalCompositeOperation = "source-over";
      ctx.drawImage(wood, 0, 0, W, H);
      // The disc's shadow on the bed, filled only over the box its gradient reaches, then the disc, turning.
      const sx = cx + 6;
      const sy = cy + 10;
      const sR = R * 1.06;
      const sh = ctx.createRadialGradient(sx, sy, R * 0.9, sx, sy, sR);
      sh.addColorStop(0, `rgba(0, 0, 0, ${mix(0.7, 0.4, lt)})`);
      sh.addColorStop(1, "rgba(0, 0, 0, 0)");
      ctx.fillStyle = sh;
      const x0 = Math.max(0, sx - sR);
      const y0 = Math.max(0, sy - sR);
      const x1 = Math.min(W, sx + sR);
      const y1 = Math.min(H, sy + sR);
      if (x1 > x0 && y1 > y0) ctx.fillRect(x0, y0, x1 - x0, y1 - y0);
      ctx.save();
      ctx.translate(cx, cy);
      ctx.rotate(S.rot);
      const D = disc.side / disc.s;
      ctx.drawImage(disc.img, -D / 2, -D / 2, D, D);
      ctx.restore();

      drawNotes(ctx, lay, S, lt);
      drawSheenAndCollar(ctx, lay, S, lt, W, H);
      drawComb(ctx, lay, comb, S, lt);
      if (lay.gov) drawGovernor(ctx, lay, lay.gov, S, lt);
      drawCombLights(ctx, lay, comb, S);

      // Lamp from the upper left: loudness warms and lifts it; quiet passages leave a cooler, dimmer box.
      ctx.fillStyle = `rgba(8, 10, 22, ${(1 - S.loud) * mix(0.4, 0.12, lt)})`;
      ctx.fillRect(0, 0, W, H);
      ctx.globalCompositeOperation = "soft-light";
      const lamp = ctx.createRadialGradient(W * 0.2, H * 0.05, 0, W * 0.2, H * 0.05, Math.hypot(W, H) * 0.9);
      lamp.addColorStop(0, `rgba(255, 190, 110, ${0.25 + S.loud * 0.55})`);
      lamp.addColorStop(1, "rgba(255, 190, 110, 0)");
      ctx.fillStyle = lamp;
      ctx.fillRect(0, 0, W, H);
      ctx.globalCompositeOperation = "source-over";
      ctx.fillStyle = vignette;
      ctx.fillRect(0, 0, W, H);
      drawRests(ctx, lay, [f.ground[0] * 255, f.ground[1] * 255, f.ground[2] * 255]);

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
      comb = null;
      wood = null;
      disc = null;
      S.notes.length = 0;
      layer.dispose();
    },
  };
}
